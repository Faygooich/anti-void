import { useI18n } from '../../i18n';
import { passwordFill, passwordLevel } from '../../model/passwordStrength';
import { InkMeter } from './InkMeter';

const LABEL = { weak: 'passwordWeak', medium: 'passwordMedium', strong: 'passwordStrong' } as const;

/** How strong a new password is, under its field: the ink pill red, yellow or green by the level. */
export function PasswordMeter(props: { password: string; username?: string }) {
  const { t } = useI18n();
  const level = props.password ? passwordLevel(props.password, props.username) : null;
  return <InkMeter fill={passwordFill(props.password, props.username)} tone={level} label={level ? t(LABEL[level]) : ''} />;
}
