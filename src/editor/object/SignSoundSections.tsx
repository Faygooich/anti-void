import { useState } from 'react';
import { SIGN_FONT } from '../../game/objects/signTexture';
import { useI18n } from '../../i18n';
import { newSign, type Look } from '../../model/look';
import { LIMITS } from '../../model/schemas';
import type { AssetStore } from '../../storage/AssetStore';
import type { ObjectLoop, ObjectSign, SubspaceObject } from '../../types/subspace';
import { BackgroundControls, ColorsControls, FontList, PanelControls } from '../../ui/looks/LookControls';
import { useLookEditing } from '../useLookEditing';
import { Section, Segmented, Slider, TextField, Toggle } from '../../ui/primitives/controls';
import { AudioPickField } from './FieldEditor';

const NEW_LOOP: ObjectLoop = { assetId: null, on: true, volume: 0.6, radius: 6 };

const SIGN_TABS = ['background', 'colors', 'panel', 'font'] as const;
type SignTab = (typeof SIGN_TABS)[number];

/**
 * A sign: the object shows a text (with {variables}) instead of its picture, on a plate set up
 * exactly like a profile's: background, colours, plate style and font.
 */
export function SignSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void; assets: AssetStore }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<SignTab>('background');
  const [fontField, setFontField] = useState<'font' | 'rowsFont'>('font');
  // A leaderboard draws its places, not a text: only its look is set here.
  const board = !!props.obj.board;
  const { obj } = props;
  const sign = obj.sign;
  const setSign = (next: ObjectSign | null) => {
    const o: SubspaceObject = { ...obj, ...(next ? { sign: next } : {}) };
    if (!next) delete o.sign;
    props.set(o);
  };
  const setLook = (look: Look) => {
    if (!sign) return;
    // A background put under a solid plate would not show: the plate turns see-through like a profile's.
    if (sign.look.background.kind === 'none' && look.background.kind !== 'none' && look.colors.panelOpacity >= 1 && look.panels.style !== 'none' && look.panels.style !== 'outline') {
      look = { ...look, colors: { ...look.colors, panelOpacity: 0.82 } };
    }
    setSign({ ...sign, look });
  };
  const editing = useLookEditing(props.assets);
  const words = {
    profileColorPanel: t('signWord_panel'),
    profilePanelOpacity: t('signWord_opacity'),
    profileHardToRead: t('signWord_hardToRead'),
    profileBgHint: t('signWord_bgHint'),
    profilePanelBlur: t('signWord_blur'),
  };
  return (
    <Section title={t('section_sign')} right={sign ? <span className="tiny muted">{t('on')}</span> : undefined}>
      {!board && <Toggle label={t('signOn')} checked={!!sign} onChange={(on) => setSign(on ? (obj.sign ?? newSign(t('signNewText'))) : null)} />}
      {sign && !board && (
        <>
          <TextField label={t('field_text')} value={sign.text} multiline maxLength={LIMITS.maxText} onChange={(text) => setSign({ ...sign, text })} />
          <span className="tiny muted">{t('hint_substitutions')}</span>
          <div className="field">
            <span>{t('signAlign')}</span>
            <Segmented<ObjectSign['align']>
              value={sign.align}
              onChange={(align) => setSign({ ...sign, align })}
              options={[
                { value: 'left', label: t('align_left') },
                { value: 'center', label: t('align_center') },
                { value: 'right', label: t('align_right') },
              ]}
            />
          </div>
          <Slider label={t('signSize')} value={sign.size} min={0.3} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(size) => setSign({ ...sign, size })} />
        </>
      )}
      {sign && (
        <>
          <Segmented<SignTab> value={tab} onChange={setTab} options={SIGN_TABS.map((value) => ({ value, label: t(`signTab_${value}`) }))} />
          {tab === 'background' && <BackgroundControls bare look={sign.look} onChange={setLook} editing={editing} words={words} />}
          {tab === 'colors' && <ColorsControls bare look={sign.look} onChange={setLook} editing={editing} words={words} />}
          {tab === 'panel' && <PanelControls bare look={sign.look} onChange={setLook} editing={editing} words={words} />}
          {tab === 'font' && (
            <div className="stack-sm">
              {board && (
                <Segmented<'font' | 'rowsFont'>
                  value={fontField}
                  onChange={setFontField}
                  options={[
                    { value: 'font', label: t('wlFont_title') },
                    { value: 'rowsFont', label: t('boardFontRows') },
                  ]}
                />
              )}
              <FontList
                value={board && fontField === 'rowsFont' ? sign.look.rowsFont : sign.look.font}
                defaultLabel={board && fontField === 'rowsFont' ? t('wlFontDefault') : t('signFontDefault')}
                defaultStack={board && fontField === 'rowsFont' ? undefined : SIGN_FONT}
                uploadHint={t('signFontUploadHint')}
                editing={editing}
                onChange={(ref) => setLook({ ...sign.look, [board && fontField === 'rowsFont' ? 'rowsFont' : 'font']: ref })}
              />
            </div>
          )}
        </>
      )}
      <span className="tiny muted">{t(board ? 'boardLookHint' : 'signHint')}</span>
    </Section>
  );
}

/** A sound playing round and round around the object, quieter with distance; rules switch it. */
export function LoopSoundSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void; assets: AssetStore }) {
  const { t } = useI18n();
  const { obj } = props;
  const loop = obj.loop;
  const setLoop = (next: ObjectLoop | null) => {
    const o: SubspaceObject = { ...obj, ...(next ? { loop: next } : {}) };
    if (!next) delete o.loop;
    props.set(o);
  };
  return (
    <Section title={t('section_loop')} right={loop?.on && loop.assetId ? <span className="tiny muted">{t('on')}</span> : undefined}>
      <Toggle label={t('loopHas')} checked={!!loop} onChange={(on) => setLoop(on ? { ...NEW_LOOP, ...(obj.loop ?? {}) } : null)} />
      {loop && (
        <>
          <AudioPickField label={t('field_asset')} value={loop.assetId} assets={props.assets} onChange={(assetId) => setLoop({ ...loop, assetId })} />
          <Toggle label={t('loopPlaying')} checked={loop.on} onChange={(on) => setLoop({ ...loop, on })} />
          <Slider label={t('field_volume')} value={loop.volume} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(volume) => setLoop({ ...loop, volume })} />
          <Slider label={t('loopRadius')} value={loop.radius} min={0.5} max={60} step={0.5} format={(v) => `${v} м`} onChange={(radius) => setLoop({ ...loop, radius })} />
        </>
      )}
      <span className="tiny muted">{t('loopHint')}</span>
    </Section>
  );
}
