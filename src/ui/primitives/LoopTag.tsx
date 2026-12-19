import { useI18n } from '../../i18n';

/** The small hand-drawn «цикл» plate after the name of an emote that goes round and round. */
export function LoopTag() {
  const { t } = useI18n();
  return (
    <span className="loop-tag" title={t('emoteLoopHint')}>
      {t('emoteLoop')}
    </span>
  );
}
