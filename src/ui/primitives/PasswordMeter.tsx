import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { passwordFill, passwordLevel } from '../../model/passwordStrength';
import { prefersReducedMotion } from '../motion/spring';
import { outlinePath } from '../sketch/handDrawn';
import './passwordMeter.css';

const H = 12;
const LABEL = { weak: 'passwordWeak', medium: 'passwordMedium', strong: 'passwordStrong' } as const;

/**
 * How strong a new password is, under its field: the tutorial's loading pill (TutorialStage
 * LoadingBar), its ink red, yellow or green by the level and pouring to the new fill as one types.
 */
export function PasswordMeter(props: { password: string; username?: string }) {
  const { t } = useI18n();
  const clip = useId().replace(/:/g, '');
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const outline = useMemo(() => (w ? outlinePath({ w, h: H, radius: 999, seed: 'pw-meter' }) : ''), [w]);
  const fill = useRef<SVGPathElement>(null);
  const target = useRef(0);
  target.current = passwordFill(props.password, props.username);
  const level = props.password ? passwordLevel(props.password, props.username) : null;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!w) return;
    const still = prefersReducedMotion();
    let shown = still ? target.current : 0;
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      shown = still ? target.current : shown + (target.current - shown) * Math.min(1, dt * 8);
      const x = shown * (w + 6) - 3;
      // The ink's front: a soft wave going up and down it, still when motion is reduced.
      const ph = still ? 0 : now / 260;
      let d = `M-2 -2H${x.toFixed(2)}`;
      for (let i = 0; i <= 4; i++) {
        const y = -2 + ((H + 4) * i) / 4;
        d += `L${(x + Math.sin(ph + i * 1.1) * 1.6).toFixed(2)} ${y.toFixed(2)}`;
      }
      d += `L-2 ${H + 2}Z`;
      fill.current?.setAttribute('d', shown > 0.004 ? d : '');
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [w]);

  return (
    <div className={`pw-meter${level ? ` pw-${level}` : ''}`} ref={box} role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={target.current} aria-valuetext={level ? t(LABEL[level]) : ''}>
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} className="pw-meter-bar">
        <defs>
          <clipPath id={clip}>
            <path d={outline} />
          </clipPath>
        </defs>
        <path className="pw-meter-paper" d={outline} />
        <path ref={fill} className="pw-meter-ink" clipPath={`url(#${clip})`} />
        <path className="pw-meter-line" d={outline} />
      </svg>
      <span className="pw-meter-label">{level ? t(LABEL[level]) : ' '}</span>
    </div>
  );
}
