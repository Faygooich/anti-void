import { ICE_SERVERS, NET } from '../../config/net';
import type { Link } from '../link';
import { dataChannelLink, whenOpen } from '../webrtc/WebRTCTransport';

/**
 * Serverless fallback: the host's offer and the guest's answer are copied by hand (any
 * messenger). No broker at all — ICE candidates are gathered up front and embedded in the text.
 */
const OFFER_PREFIX = 'AVO1.';
const ANSWER_PREFIX = 'AVA1.';
const GATHER_TIMEOUT_MS = 5000;

function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, GATHER_TIMEOUT_MS);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const out = new Response(new Blob([copy]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** SDP compresses well; shorter text is friendlier to paste into a chat. */
async function encode(prefix: string, sdp: string): Promise<string> {
  const raw = new TextEncoder().encode(sdp);
  if (typeof CompressionStream === 'function') return `${prefix}z${toBase64Url(await pipe(raw, new CompressionStream('deflate-raw')))}`;
  return `${prefix}r${toBase64Url(raw)}`;
}

async function decode(prefix: string, text: string): Promise<string | null> {
  const t = text.trim().replace(/\s+/g, '');
  if (!t.startsWith(prefix)) return null;
  try {
    const body = t.slice(prefix.length + 1);
    let bytes = fromBase64Url(body);
    if (t[prefix.length] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    const sdp = new TextDecoder().decode(bytes);
    return sdp.startsWith('v=0') ? sdp : null;
  } catch {
    return null;
  }
}

export function looksLikeInvite(text: string): boolean {
  return text.trim().startsWith(OFFER_PREFIX);
}

/** Host side: one invitation per guest. */
export async function createManualInvite(): Promise<{ text: string; accept(answer: string): Promise<Link>; cancel(): void }> {
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const channel = pc.createDataChannel('anti-void', { ordered: true });
  await pc.setLocalDescription(await pc.createOffer());
  await waitForIce(pc);
  const text = await encode(OFFER_PREFIX, pc.localDescription?.sdp ?? '');
  return {
    text,
    async accept(answer: string) {
      const sdp = await decode(ANSWER_PREFIX, answer);
      if (!sdp) throw new Error('badAnswer');
      await pc.setRemoteDescription({ type: 'answer', sdp });
      await whenOpen(channel, NET.connectTimeoutMs * 2);
      return dataChannelLink(channel, pc);
    },
    cancel: () => pc.close(),
  };
}

/** Guest side: turn the host's invitation into an answer; the link opens once the host accepts it. */
export async function answerManualInvite(invite: string): Promise<{ text: string; link: Promise<Link> }> {
  const sdp = await decode(OFFER_PREFIX, invite);
  if (!sdp) throw new Error('badInvite');
  const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const channelReady = new Promise<RTCDataChannel>((resolve) => pc.addEventListener('datachannel', (e) => resolve(e.channel)));
  await pc.setRemoteDescription({ type: 'offer', sdp });
  await pc.setLocalDescription(await pc.createAnswer());
  await waitForIce(pc);
  const text = await encode(ANSWER_PREFIX, pc.localDescription?.sdp ?? '');
  const link = channelReady.then(async (channel) => {
    await whenOpen(channel, NET.connectTimeoutMs * 8);
    return dataChannelLink(channel, pc);
  });
  return { text, link };
}
