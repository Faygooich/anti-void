import type { BadgeData, PinGlyph } from '../../model/badges';

/**
 * A badge without its own picture yet is drawn here: its colour, words round the edge and a glyph
 * in the middle, as a 256 px PNG (cached by what it shows).
 */
const cache = new Map<string, string>();

export function pinArt(fb: BadgeData['fallback']): string {
  const key = `${fb.bg}|${fb.fg}|${fb.glyph}|${fb.ring}`;
  const had = cache.get(key);
  if (had) return had;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  if (!c) return '';
  c.fillStyle = fb.bg;
  c.fillRect(0, 0, 256, 256);
  c.strokeStyle = fb.fg;
  c.globalAlpha = 0.35;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(128, 128, fb.ring ? 92 : 104, 0, Math.PI * 2);
  c.stroke();
  c.globalAlpha = 1;
  if (fb.ring) {
    c.fillStyle = fb.fg;
    c.font = '600 19px Inter, system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const chars = [...fb.ring];
    const step = (Math.PI * 2) / chars.length;
    chars.forEach((ch, i) => {
      c.save();
      c.translate(128, 128);
      c.rotate(i * step);
      c.translate(0, -108);
      c.fillText(ch, 0, 0);
      c.restore();
    });
  }
  drawGlyph(c, fb.glyph, fb.fg, fb.ring ? 1 : 1.35);
  const url = cv.toDataURL('image/png');
  cache.set(key, url);
  return url;
}

function drawGlyph(c: CanvasRenderingContext2D, g: PinGlyph, fg: string, scale: number): void {
  c.save();
  c.translate(128, 128);
  c.scale(scale, scale);
  c.strokeStyle = fg;
  c.fillStyle = fg;
  c.lineWidth = 9;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.beginPath();
  switch (g) {
    case 'key':
      c.arc(-28, 0, 26, 0, Math.PI * 2);
      c.moveTo(-2, 0);
      c.lineTo(56, 0);
      c.moveTo(38, 0);
      c.lineTo(38, 20);
      c.moveTo(54, 0);
      c.lineTo(54, 16);
      c.stroke();
      break;
    case 'shield':
      c.moveTo(0, -52);
      c.lineTo(44, -36);
      c.quadraticCurveTo(44, 26, 0, 54);
      c.quadraticCurveTo(-44, 26, -44, -36);
      c.closePath();
      c.stroke();
      c.beginPath();
      c.moveTo(-18, 2);
      c.lineTo(-4, 18);
      c.lineTo(22, -14);
      c.stroke();
      break;
    case 'cake':
      c.rect(-42, -6, 84, 46);
      c.moveTo(-42, 12);
      c.quadraticCurveTo(-21, 24, 0, 12);
      c.quadraticCurveTo(21, 0, 42, 12);
      c.moveTo(0, -6);
      c.lineTo(0, -30);
      c.stroke();
      c.beginPath();
      c.ellipse(0, -42, 7, 11, 0, 0, Math.PI * 2);
      c.fill();
      break;
    case 'house':
      c.moveTo(-46, -2);
      c.lineTo(0, -46);
      c.lineTo(46, -2);
      c.moveTo(-34, -12);
      c.lineTo(-34, 44);
      c.lineTo(34, 44);
      c.lineTo(34, -12);
      c.moveTo(-10, 44);
      c.lineTo(-10, 16);
      c.lineTo(10, 16);
      c.lineTo(10, 44);
      c.stroke();
      break;
    case 'people':
      c.arc(-20, -18, 16, 0, Math.PI * 2);
      c.moveTo(38, -18);
      c.arc(22, -18, 16, 0, Math.PI * 2);
      c.moveTo(-48, 44);
      c.quadraticCurveTo(-20, 0, 6, 44);
      c.moveTo(-6, 44);
      c.quadraticCurveTo(22, 0, 50, 44);
      c.stroke();
      break;
    case 'pencil':
      c.rotate(-0.7);
      c.rect(-12, -52, 24, 82);
      c.moveTo(-12, 30);
      c.lineTo(0, 54);
      c.lineTo(12, 30);
      c.moveTo(-12, -36);
      c.lineTo(12, -36);
      c.stroke();
      break;
    case 'crown':
      c.moveTo(-46, 30);
      c.lineTo(-46, -20);
      c.lineTo(-22, 4);
      c.lineTo(0, -34);
      c.lineTo(22, 4);
      c.lineTo(46, -20);
      c.lineTo(46, 30);
      c.closePath();
      c.stroke();
      break;
    case 'flag':
      c.moveTo(-30, 54);
      c.lineTo(-30, -52);
      c.moveTo(-30, -48);
      c.quadraticCurveTo(0, -64, 14, -44);
      c.quadraticCurveTo(30, -26, 50, -40);
      c.lineTo(50, 6);
      c.quadraticCurveTo(30, 20, 14, 2);
      c.quadraticCurveTo(0, -14, -30, 0);
      c.stroke();
      break;
    case 'lotus':
      for (const a of [-0.9, -0.45, 0, 0.45, 0.9]) {
        c.save();
        c.rotate(a);
        c.beginPath();
        c.moveTo(0, 30);
        c.quadraticCurveTo(-22, -8, 0, -48);
        c.quadraticCurveTo(22, -8, 0, 30);
        c.stroke();
        c.restore();
      }
      c.beginPath();
      c.moveTo(-50, 34);
      c.quadraticCurveTo(0, 50, 50, 34);
      c.stroke();
      break;
    case 'heart':
      c.moveTo(0, 46);
      c.bezierCurveTo(-60, 4, -40, -48, 0, -20);
      c.bezierCurveTo(40, -48, 60, 4, 0, 46);
      c.stroke();
      break;
    case 'star':
    default:
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 22 : 52;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        if (i) c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        else c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      c.closePath();
      c.stroke();
  }
  c.restore();
}
