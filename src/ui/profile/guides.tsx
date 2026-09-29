import { useI18n } from '../../i18n';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';

/**
 * Illustrated how-tos for the two pictures people draw themselves: a frame around the avatar,
 * and a 9-slice frame around the profile's panels — each with a template to download.
 */

const ACCENT = '#7482ee';
const FRAME = '#f0a8c8';
const INK = '#2c2a27';
const MUTED = '#938d85';

/** A checkerboard: how a transparent area looks in drawing programs. */
function Checker(props: { id: string }) {
  return (
    <pattern id={props.id} width="12" height="12" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="#fff" />
      <rect width="6" height="6" fill="#dcdcdc" />
      <rect x="6" y="6" width="6" height="6" fill="#dcdcdc" />
    </pattern>
  );
}

/** Draws a template on a canvas and hands it over as a PNG file. */
function download(name: string, draw: (g: CanvasRenderingContext2D) => void, w: number, h: number): void {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return;
  draw(g);
  c.toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

/** 256×256: the frame's zone tinted, the avatar's middle left transparent with a dashed edge (at 1.2×). */
function frameTemplate(g: CanvasRenderingContext2D): void {
  const size = 256;
  const inner = Math.round(size / 1.2);
  const m = (size - inner) / 2;
  g.fillStyle = 'rgba(240, 168, 200, 0.55)';
  g.fillRect(0, 0, size, size);
  g.clearRect(m, m, inner, inner);
  g.strokeStyle = 'rgba(116, 130, 238, 0.9)';
  g.setLineDash([6, 5]);
  g.lineWidth = 2;
  g.strokeRect(m + 1, m + 1, inner - 2, inner - 2);
}

/** 48×48 with 16 px corners marked: draw over it, keep the lines out of the final picture. */
function panelTemplate(g: CanvasRenderingContext2D): void {
  const size = 48;
  const s = 16;
  g.fillStyle = 'rgba(116, 130, 238, 0.18)';
  g.fillRect(0, 0, size, size);
  g.fillStyle = 'rgba(240, 168, 200, 0.6)';
  for (const [x, y] of [[0, 0], [size - s, 0], [0, size - s], [size - s, size - s]] as const) g.fillRect(x, y, s, s);
  g.fillStyle = 'rgba(116, 130, 238, 0.9)';
  g.fillRect(s, 0, 1, size);
  g.fillRect(size - s - 1, 0, 1, size);
  g.fillRect(0, s, size, 1);
  g.fillRect(0, size - s - 1, size, 1);
}

export function FrameGuide(props: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  return (
    <Dialog open={props.open} onClose={props.onClose} label={t('guideFrameTitle')} width={620}>
      <div className="stack guide">
        <h2 className="h2">{t('guideFrameTitle')}</h2>
        <p className="small">{t('guideFrameIntro')}</p>

        <div className="guide-step">
          <span className="guide-num">1</span>
          <div className="stack-sm grow">
            <strong>{t('guideFrame1')}</strong>
            <svg viewBox="0 0 580 256" className="guide-svg" role="img" aria-label={t('guideFrame1')}>
              <defs>
                <Checker id="gf-check" />
              </defs>
              <rect x="20" y="10" width="220" height="220" fill={FRAME} opacity="0.55" stroke={INK} strokeWidth="1.5" />
              <rect x="38.3" y="28.3" width="183.3" height="183.3" fill="url(#gf-check)" stroke={ACCENT} strokeWidth="2" strokeDasharray="7 5" />
              <text x="130" y="116" textAnchor="middle" fontSize="13" fill={INK}>{t('guideFrameMiddle')}</text>
              <text x="130" y="134" textAnchor="middle" fontSize="11" fill={MUTED}>{t('guideFrameMiddleSub')}</text>
              <path d="M20 240 H240" stroke={MUTED} strokeWidth="1" />
              <text x="130" y="248" textAnchor="middle" fontSize="11" fill={MUTED}>256 px</text>
              <path d="M20 5 H38" stroke={ACCENT} strokeWidth="2" />
              <text x="44" y="8" fontSize="10" fill={ACCENT}>≈ 21 px</text>
              <g transform="translate(280 20)">
                <text x="0" y="12" fontSize="13" fill={INK} fontWeight="600">{t('guideFrameRuleTitle')}</text>
                <text x="0" y="36" fontSize="12" fill={INK}>{t('guideFrameRule1')}</text>
                <text x="0" y="56" fontSize="12" fill={INK}>{t('guideFrameRule2')}</text>
                <text x="0" y="76" fontSize="12" fill={INK}>{t('guideFrameRule3')}</text>
                <rect x="0" y="96" width="14" height="14" fill={FRAME} opacity="0.8" />
                <text x="22" y="108" fontSize="12" fill={INK}>{t('guideFrameLegendFrame')}</text>
                <rect x="0" y="120" width="14" height="14" fill="url(#gf-check)" stroke={ACCENT} />
                <text x="22" y="132" fontSize="12" fill={INK}>{t('guideFrameLegendHole')}</text>
              </g>
            </svg>
          </div>
        </div>

        <div className="guide-step">
          <span className="guide-num">2</span>
          <div className="stack-sm grow">
            <strong>{t('guideFrame3')}</strong>
            <span className="small">{t('guideFrame3Text')}</span>
          </div>
        </div>
        <div className="guide-step">
          <span className="guide-num">3</span>
          <div className="stack-sm grow">
            <strong>{t('guideFrame4')}</strong>
            <span className="small">{t('guideFrame4Text')}</span>
          </div>
        </div>

        <div className="row-wrap">
          <Button onClick={() => download('frame-template-256.png', frameTemplate, 256, 256)}>{t('guideDownloadFrame')}</Button>
          <Button variant="ghost" onClick={props.onClose}>
            {t('close')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

export function PanelFrameGuide(props: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  // The 9 parts of a 96×96 picture cut 24 px in from each edge, drawn 2× (192 px).
  const S = 48;
  const W = 192;
  return (
    <Dialog open={props.open} onClose={props.onClose} label={t('guidePanelTitle')} width={660}>
      <div className="stack guide">
        <h2 className="h2">{t('guidePanelTitle')}</h2>
        <p className="small">{t('guidePanelIntro')}</p>

        <div className="guide-step">
          <span className="guide-num">1</span>
          <div className="stack-sm grow">
            <strong>{t('guidePanel1')}</strong>
            <svg viewBox="0 0 580 230" className="guide-svg" role="img" aria-label={t('guidePanel1')}>
              <g transform="translate(10 10)">
                {/* corners */}
                {[
                  [0, 0],
                  [W - S, 0],
                  [0, W - S],
                  [W - S, W - S],
                ].map(([x, y]) => (
                  <rect key={`${x}-${y}`} x={x} y={y} width={S} height={S} fill={FRAME} />
                ))}
                {/* edges */}
                <rect x={S} y="0" width={W - 2 * S} height={S} fill="#c9cff8" />
                <rect x={S} y={W - S} width={W - 2 * S} height={S} fill="#c9cff8" />
                <rect x="0" y={S} width={S} height={W - 2 * S} fill="#c9cff8" />
                <rect x={W - S} y={S} width={S} height={W - 2 * S} fill="#c9cff8" />
                {/* middle */}
                <rect x={S} y={S} width={W - 2 * S} height={W - 2 * S} fill="#eef0fd" />
                {/* the cut lines */}
                {[S, W - S].map((v) => (
                  <g key={v}>
                    <line x1={v} y1="-4" x2={v} y2={W + 4} stroke={ACCENT} strokeWidth="1.5" strokeDasharray="5 4" />
                    <line x1="-4" y1={v} x2={W + 4} y2={v} stroke={ACCENT} strokeWidth="1.5" strokeDasharray="5 4" />
                  </g>
                ))}
                <text x={S / 2} y={S / 2 + 4} textAnchor="middle" fontSize="11" fill={INK}>1</text>
                <text x={W / 2} y={S / 2 + 4} textAnchor="middle" fontSize="11" fill={INK}>2</text>
                <text x={W - S / 2} y={S / 2 + 4} textAnchor="middle" fontSize="11" fill={INK}>3</text>
                <text x={W / 2} y={W / 2 + 4} textAnchor="middle" fontSize="11" fill={INK}>5</text>
                <text x={S / 2} y={W + 18} textAnchor="middle" fontSize="10" fill={ACCENT}>{t('guidePanelSliceLabel')}</text>
                <line x1="0" y1={W + 8} x2={S} y2={W + 8} stroke={ACCENT} strokeWidth="2" />
              </g>
              <g transform="translate(230 20)">
                <rect x="0" y="0" width="14" height="14" fill={FRAME} />
                <text x="22" y="12" fontSize="12" fill={INK}>{t('guidePanelCorners')}</text>
                <rect x="0" y="28" width="14" height="14" fill="#c9cff8" />
                <text x="22" y="40" fontSize="12" fill={INK}>{t('guidePanelEdges')}</text>
                <rect x="0" y="56" width="14" height="14" fill="#eef0fd" stroke="#c9cff8" />
                <text x="22" y="68" fontSize="12" fill={INK}>{t('guidePanelMiddle')}</text>
                <line x1="0" y1="94" x2="14" y2="94" stroke={ACCENT} strokeWidth="2" strokeDasharray="5 4" />
                <text x="22" y="98" fontSize="12" fill={INK}>{t('guidePanelCut')}</text>
              </g>
            </svg>
          </div>
        </div>

        <div className="guide-step">
          <span className="guide-num">2</span>
          <div className="stack-sm grow">
            <strong>{t('guidePanel2')}</strong>
            <svg viewBox="0 0 580 150" className="guide-svg" role="img" aria-label={t('guidePanel2')}>
              {/* The same picture on a wide panel: corners as drawn, edges stretched along. */}
              <g transform="translate(10 10)">
                {[
                  [0, 0],
                  [520, 0],
                  [0, 90],
                  [520, 90],
                ].map(([x, y]) => (
                  <rect key={`${x}-${y}`} x={x} y={y} width="36" height="36" fill={FRAME} />
                ))}
                <rect x="36" y="0" width="484" height="36" fill="#c9cff8" />
                <rect x="36" y="90" width="484" height="36" fill="#c9cff8" />
                <rect x="0" y="36" width="36" height="54" fill="#c9cff8" />
                <rect x="520" y="36" width="36" height="54" fill="#c9cff8" />
                <rect x="36" y="36" width="484" height="54" fill="#eef0fd" />
                <text x="278" y="67" textAnchor="middle" fontSize="12" fill={INK}>{t('guidePanelResult')}</text>
                <line x1="0" y1="132" x2="36" y2="132" stroke={ACCENT} strokeWidth="2" />
                <text x="42" y="136" fontSize="10" fill={ACCENT}>{t('guidePanelWidthLabel')}</text>
              </g>
            </svg>
          </div>
        </div>

        <div className="guide-step">
          <span className="guide-num">3</span>
          <div className="stack-sm grow">
            <strong>{t('guidePanel3')}</strong>
            <span className="small">{t('guidePanel3Text')}</span>
          </div>
        </div>
        <div className="guide-step">
          <span className="guide-num">4</span>
          <div className="stack-sm grow">
            <strong>{t('guidePanel4')}</strong>
            <span className="small">{t('guidePanel4Text')}</span>
          </div>
        </div>

        <div className="row-wrap">
          <Button onClick={() => download('panel-frame-template-48.png', panelTemplate, 48, 48)}>{t('guideDownloadPanel')}</Button>
          <Button variant="ghost" onClick={props.onClose}>
            {t('close')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
