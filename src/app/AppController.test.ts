import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultCharacter } from '../model/character';
import { NetworkSession, RoomJoinError, type SessionKind } from '../network/RoomManager';
import type { RoomClient } from '../network/RoomClient';
import type { PlayerState } from '../types/player';
import { Emitter, Store } from '../utils/emitter';
import { AppController, type Screen } from './AppController';

/** Just what the controller touches of a room client. */
function fakeSession(kind: SessionKind = 'server', handle = 'cafe') {
  const events = new Emitter<{ closed: undefined; kicked: string }>();
  const client = {
    events,
    selfId: 'u1',
    room: new Store({ id: 's_1', handle, name: 'Cafe' }),
    lower: new Store(null),
    closed: false,
    sent: [] as PlayerState[],
    close() {
      client.closed = true;
    },
    sendMove(s: PlayerState) {
      client.sent.push(s);
    },
  };
  const session = new NetworkSession(kind, client as unknown as RoomClient, 'http://server');
  return { session, client, drop: () => events.emit('closed', undefined) };
}

const state = (x: number, z: number): PlayerState => ({ position: { x, y: 0, z }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: null }) as unknown as PlayerState;

function setup() {
  const app = new AppController();
  const notify = vi.fn();
  app.notify = notify;
  const enter = vi.fn<(target: string, character: unknown, password: string | null) => Promise<NetworkSession>>();
  const backend = { kind: 'server', account: { id: 'u1', username: 'me', role: 'user' }, enter, listSubspaces: vi.fn(async () => ({ mine: [], popular: [] })), logout: vi.fn(async () => undefined) };
  app.backend.set(backend as never);
  app.persistence = { flush: vi.fn() } as never;
  const character = createDefaultCharacter('M');
  app.character.set(character);
  const inner = app as unknown as { enterGame(s: NetworkSession, c: unknown, a?: unknown): void; rememberPassword(s: NetworkSession, p: string | null): void };
  const start = (s: NetworkSession, password: string | null = null) => {
    inner.rememberPassword(s, password);
    inner.enterGame(s, character);
  };
  return { app, notify, enter, start };
}

const screen = (app: AppController): Screen => app.screen.get();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('location', { href: 'http://localhost/', search: '' });
  vi.stubGlobal('history', { replaceState: () => undefined });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AppController reconnect', () => {
  it('keeps the game and enters the same room again where you stood', async () => {
    const { app, notify, enter, start } = setup();
    const first = fakeSession();
    start(first.session, 'secret');
    first.client.sendMove(state(2, -3));
    const second = fakeSession();
    enter.mockRejectedValueOnce(new RoomJoinError('unreachable')).mockResolvedValueOnce(second.session);

    first.drop();
    expect(app.reconnecting.get()).toBe(true);
    expect(screen(app)).toMatchObject({ name: 'game', session: first.session });
    await vi.advanceTimersByTimeAsync(1000);
    expect(enter).toHaveBeenCalledTimes(1);
    expect(enter.mock.calls[0]?.[0]).toBe('cafe');
    expect(enter.mock.calls[0]?.[2]).toBe('secret');
    await vi.advanceTimersByTimeAsync(2000);
    expect(enter).toHaveBeenCalledTimes(2);

    expect(screen(app)).toMatchObject({ name: 'game', session: second.session, arrival: { x: 2, z: -3 } });
    expect(app.reconnecting.get()).toBe(false);
    expect(first.client.closed).toBe(true);
    expect(notify).toHaveBeenCalledWith('reconnected', undefined, 'done');
    expect(notify).not.toHaveBeenCalledWith('connectionLost', undefined, 'error');
  });

  it('stops at once when the room will not take you back', async () => {
    const { app, notify, enter, start } = setup();
    const first = fakeSession();
    start(first.session);
    enter.mockRejectedValue(new RoomJoinError('banned'));
    first.drop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(enter).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('join_banned', expect.anything(), 'error');
    expect(screen(app).name).toBe('worlds');
    expect(app.reconnecting.get()).toBe(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it('gives up after about a minute with backoff capped at 10 s', async () => {
    const { app, notify, enter, start } = setup();
    const first = fakeSession();
    start(first.session);
    enter.mockRejectedValue(new RoomJoinError('unreachable'));
    first.drop();
    await vi.advanceTimersByTimeAsync(50_000);
    expect(screen(app).name).toBe('game');
    await vi.advanceTimersByTimeAsync(20_000);
    // Tries at 1, 3, 7, 15, 25, 35, 45 and 55 s; the next would be past a minute.
    expect(enter).toHaveBeenCalledTimes(8);
    expect(notify).toHaveBeenCalledWith('connectionLost', expect.anything(), 'error');
    expect(screen(app).name).toBe('worlds');
  });

  it('leaving meanwhile cancels it, and a late answer is closed', async () => {
    const { app, enter, start } = setup();
    const first = fakeSession();
    start(first.session);
    const late = fakeSession();
    let answer: (s: NetworkSession) => void = () => undefined;
    enter.mockReturnValueOnce(new Promise((r) => (answer = r)));
    first.drop();
    await vi.advanceTimersByTimeAsync(1000);
    app.leaveGame();
    expect(app.reconnecting.get()).toBe(false);
    answer(late.session);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.client.closed).toBe(true);
    expect(screen(app).name).toBe('worlds');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it('a server gone silent counts as dropped; pings keep it alive', async () => {
    const { app, enter, start } = setup();
    const first = fakeSession();
    start(first.session);
    for (let i = 0; i < 10; i++) {
      await vi.advanceTimersByTimeAsync(3000);
      first.client.events.emit('ping' as never, 20 as never);
    }
    expect(app.reconnecting.get()).toBe(false);
    enter.mockReturnValue(new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(21_000);
    expect(first.client.closed).toBe(true);
    expect(app.reconnecting.get()).toBe(true);
    expect(screen(app).name).toBe('game');
    await vi.advanceTimersByTimeAsync(1000);
    expect(enter).toHaveBeenCalledTimes(1);
  });

  it('a peer-to-peer host leaving still ends the game', () => {
    const { app, notify, enter, start } = setup();
    const first = fakeSession('p2p');
    start(first.session);
    first.drop();
    expect(notify).toHaveBeenCalledWith('hostLeft', undefined, 'error');
    expect(screen(app).name).toBe('worlds');
    expect(enter).not.toHaveBeenCalled();
  });
});
