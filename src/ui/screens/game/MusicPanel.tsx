import { useEffect, useMemo, useState } from 'react';
import { MAX_ASSET_BYTES } from '../../../config/character';
import { shrinkMusic } from '../../../storage/shrinkMedia';
import { currentTrack } from '../../../core/music';
import type { GameSession } from '../../../game/GameSession';
import { useI18n, type MessageKey } from '../../../i18n';
import type { AssetStore } from '../../../storage/AssetStore';
import type { MusicMode, MusicTrack, SubspaceMusic } from '../../../types/subspace';
import { pickFile } from '../../../utils/download';
import { newId } from '../../../utils/random';
import { debounce } from '../../../utils/timing';
import { DropZone, useReorder } from '../../dnd';
import { useStore } from '../../hooks';
import { Button, Note, Segmented, Slider, Toggle } from '../../primitives/controls';
import { InfoTip } from '../../primitives/InfoTip';
import { Icon } from '../../icons';

function useMusic(game: GameSession): SubspaceMusic {
  const state = game.session.client.state;
  const [music, setMusic] = useState(state.subspace.music);
  useEffect(() => {
    const sync = () => setMusic(state.subspace.music);
    const a = state.events.on('op', ({ op }) => {
      if (op.op === 'musicSet') sync();
    });
    const b = state.events.on('reset', sync);
    return () => {
      a();
      b();
    };
  }, [state]);
  return music;
}

const fileName = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 80) || 'track';

/**
 * Uploads audio files and appends them to the room's playlist (the first track of an empty
 * playlist starts playing). Returns what went wrong, if anything did.
 */
export async function addAudioTracks(game: GameSession, assets: AssetStore, files: File[]): Promise<MessageKey | null> {
  const client = game.session.client;
  const fit = files.filter((f) => f.size <= MAX_ASSET_BYTES);
  const added: MusicTrack[] = [];
  for (const file of fit) {
    const small = await shrinkMusic(file);
    const meta = await assets.importFile(small ?? file, (small ?? file).name, 'audio');
    added.push({ id: newId('t_'), name: fileName(file.name), source: { kind: 'asset', assetId: meta.id } });
  }
  if (added.length) {
    // Read the playlist after the uploads: it may have changed meanwhile.
    const music = client.state.subspace.music;
    client.configureMusic(music.mode, music.volume, [...music.tracks, ...added]);
    // The first track starts playing straight away — that's what adding music means.
    if (!music.tracks.length) setTimeout(() => client.controlMusic({ kind: 'play', trackId: added[0]!.id }), 150);
  }
  return fit.length < files.length ? 'musicTooBig' : null;
}

/**
 * Background music. Everyone gets their own volume and mute; the owner and co-editors manage the
 * playlist (uploaded files or direct links), the mode and what plays — for the whole room at once.
 */
export function MusicPanel(props: { game: GameSession; assets: AssetStore; onClose(): void }) {
  const { t } = useI18n();
  const { game, assets } = props;
  const client = game.session.client;
  const role = useStore(client.role);
  const prefs = useStore(game.music.prefs);
  const status = useStore(game.music.status);
  const music = useMusic(game);
  const canEdit = role !== 'guest';
  const [url, setUrl] = useState('');
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const current = currentTrack(music);

  const configure = (patch: Partial<Pick<SubspaceMusic, 'mode' | 'volume' | 'tracks'>>) =>
    client.configureMusic(patch.mode ?? music.mode, patch.volume ?? music.volume, patch.tracks ?? music.tracks);
  const sendVolume = useMemo(() => debounce((v: number) => client.configureMusic(music.mode, v, music.tracks), 150), [client, music.mode, music.tracks]);

  const addTrack = (track: MusicTrack) => {
    configure({ tracks: [...music.tracks, track] });
    // The first track starts playing straight away — that's what adding music means.
    if (!music.tracks.length) setTimeout(() => client.controlMusic({ kind: 'play', trackId: track.id }), 150);
  };

  const addFiles = async (files: File[]) => setProblem(await addAudioTracks(game, assets, files));

  const addFile = async () => {
    const file = await pickFile('audio/*,.mp3,.ogg,.wav,.m4a,.webm,.opus');
    if (file) await addFiles([file]);
  };

  const addUrl = () => {
    const u = url.trim();
    if (!/^https?:\/\/\S+$/i.test(u)) return setProblem('musicBadUrl');
    setProblem(null);
    setUrl('');
    const last = decodeURIComponent(new URL(u).pathname.split('/').pop() ?? '') || new URL(u).host;
    addTrack({ id: newId('t_'), name: fileName(last), source: { kind: 'url', url: u } });
  };

  const move = (i: number, d: -1 | 1) => {
    const list = [...music.tracks];
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j]!, list[i]!];
    configure({ tracks: list });
  };

  const { rowProps } = useReorder((from, to) => {
    const list = [...music.tracks];
    const [tr] = list.splice(from, 1);
    list.splice(to, 0, tr!);
    configure({ tracks: list });
  });

  return (
    <aside className="object-panel music-panel card float-in">
      <div className="row">
        <h2 className="h2 grow field-label" style={{ fontSize: 17 }}>
          {t('music')}
          <InfoTip id={['musicHint']} title={t('music')} />
        </h2>
        <Button variant="primary" onClick={props.onClose}>
          {t('done')}
        </Button>
      </div>

      <div className="stack scroll" style={{ minHeight: 0, flex: 1 }}>
        <div className="stack-sm">
          <span className="small">
            {current ? (
              <>
                <Icon name={music.playing ? 'note' : 'pause'} className="icon-lead" />
                <strong style={{ fontWeight: 600 }}>{current.name}</strong>
              </>
            ) : (
              <span className="muted">{t('musicSilence')}</span>
            )}
          </span>
          {status.blocked && <Note tone="calm">{t('musicBlocked')}</Note>}
          <Toggle label={t('musicMute')} checked={prefs.muted} onChange={(muted) => game.music.prefs.set({ ...prefs, muted })} />
          <Slider label={t('musicMyVolume')} value={prefs.volume} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => game.music.prefs.set({ ...prefs, volume })} />
        </div>

        {canEdit ? (
          <>
            <hr className="divider" />
            <div className="row-wrap">
              <Button size="sm" disabled={!music.tracks.length} onClick={() => client.controlMusic({ kind: 'prev' })}>
                <Icon name="prev" />
              </Button>
              <Button size="sm" variant="primary" disabled={!music.tracks.length} onClick={() => client.controlMusic(music.playing ? { kind: 'pause' } : { kind: 'play', trackId: null })}>
                {music.playing ? t('musicPause') : t('musicPlay')}
              </Button>
              <Button size="sm" disabled={!music.tracks.length} onClick={() => client.controlMusic({ kind: 'next' })}>
                <Icon name="next" />
              </Button>
            </div>
            <Segmented<MusicMode>
              className="segmented-even"
              value={music.mode}
              onChange={(mode) => configure({ mode })}
              options={[
                { value: 'one', label: t('musicMode_one') },
                { value: 'list', label: t('musicMode_list') },
                { value: 'shuffle', label: t('musicMode_shuffle') },
              ]}
            />
            <Slider label={t('musicRoomVolume')} value={music.volume} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={sendVolume} />

            <DropZone className="stack-sm" kinds={['audio']} multiple hint={t('dropAudio')} onFiles={(files) => void addFiles(files)} onReject={() => setProblem('dropWrongKind')}>
            <span className="h3">{t('musicPlaylist')}</span>
            {!music.tracks.length && <span className="tiny muted">{t('musicEmpty')}</span>}
            <div className="stack-sm">
              {music.tracks.map((tr, i) => (
                <div key={tr.id} className="object-list-item" aria-pressed={tr.id === current?.id} {...rowProps(i)}>
                  <button type="button" className="link-btn" title={t('musicPlay')} aria-label={t('musicPlay')} onClick={() => client.controlMusic({ kind: 'play', trackId: tr.id })}>
                    <Icon name="play" />
                  </button>
                  <span className="grow ellipsis small">{tr.name}</span>
                  <span className="tiny muted">{tr.source.kind === 'url' ? t('musicLink') : t('musicFile')}</span>
                  <button type="button" className="link-btn" title={t('musicTrackUp')} aria-label={t('musicTrackUp')} disabled={i === 0} onClick={() => move(i, -1)}>
                    <Icon name="up" />
                  </button>
                  <button type="button" className="link-btn" title={t('musicTrackDown')} aria-label={t('musicTrackDown')} disabled={i === music.tracks.length - 1} onClick={() => move(i, 1)}>
                    <Icon name="down" />
                  </button>
                  <button type="button" className="link-btn" title={t('remove')} aria-label={t('remove')} onClick={() => configure({ tracks: music.tracks.filter((x) => x.id !== tr.id) })}>
                    <Icon name="close" />
                  </button>
                </div>
              ))}
            </div>
            <div className="row-wrap">
              <Button size="sm" onClick={() => void addFile()}>
                + {t('musicAddFile')}
              </Button>
              <span className="tiny muted">{t('orDragHere')}</span>
            </div>
            </DropZone>
            <div className="row">
              <input className="input" value={url} placeholder="https://…/song.mp3" aria-label={t('musicPlaylist')} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addUrl()} />
              <Button size="sm" disabled={!url.trim()} onClick={addUrl}>
                {t('add')}
              </Button>
            </div>
            {problem && <Note tone="error">{t(problem)}</Note>}
          </>
        ) : (
          <span className="tiny muted">{t('musicGuestHint')}</span>
        )}
      </div>
    </aside>
  );
}
