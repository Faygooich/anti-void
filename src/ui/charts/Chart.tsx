import { useLayoutEffect, useState, type ReactNode } from 'react';
import './chart.css';

/**
 * A plain chart for the staff screens: a line or grouped bars over one axis, a legend for two
 * series or more, a tooltip under the pointer (or a tap) with every series' value, and a table
 * view instead of the picture. Drawn as SVG at the card's real width, so the text stays crisp.
 */
export interface ChartSeries {
  label: string;
  /** A CSS colour, e.g. var(--chart-1). */
  color: string;
  /** One per label; null = nothing there (a gap in a line, no bar). */
  values: (number | null)[];
}

export interface ChartProps {
  title: string;
  kind: 'line' | 'bar';
  /** Under each slot (some are skipped when they would collide). */
  labels: string[];
  /** The tooltip's heading for each slot (the label when missing). */
  tips?: string[];
  series: ChartSeries[];
  /** A value as the tooltip and the table show it. */
  format(v: number): string;
  /** Counts: the axis steps by whole numbers only. */
  integer?: boolean;
  /** After each axis number but 0, e.g. "ч". */
  unit?: string;
  /** This slot stands out, the others are dimmed (the day picked among the days around it). */
  highlight?: number;
  height?: number;
  /** Next to the title, e.g. a «Пик | Среднее» switch. */
  controls?: ReactNode;
  note?: ReactNode;
  tableLabel: string;
  chartLabel: string;
  /** The first column's heading in the table view. */
  slotHeading: string;
}

const PAD = { top: 10, right: 10, bottom: 24, left: 8 };
const BAR_GAP = 2;

/** A round top for the axis: 4 steps of 1, 2, 2.5 or 5 times a power of ten (whole steps for counts). */
export function niceMax(max: number, integer = false): { top: number; step: number } {
  if (max <= 0) return { top: 4, step: 1 };
  const pow = 10 ** Math.floor(Math.log10(max / 4));
  let step = Number(([1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s * 4 >= max) ?? 10 * pow).toPrecision(3));
  if (integer) step = Math.max(1, Math.ceil(step));
  return { top: step * 4, step };
}

/** An axis number with as many decimals as the step has, so no two ticks read the same. */
export function tickText(v: number, step: number, unit?: string): string {
  if (v === 0) return '0';
  const decimals = Math.min(3, String(step).split('.')[1]?.length ?? 0);
  const text = String(Number(v.toFixed(decimals)));
  return unit ? `${text} ${unit}` : text;
}

/** A bar with its top corners rounded (the baseline stays square). */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** The element's width, followed as it changes; the element may come and go (the table view). */
function useWidth<T extends HTMLElement>(): [(el: T | null) => void, number] {
  const [el, setEl] = useState<T | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

export function Chart(props: ChartProps) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const height = props.height ?? 180;
  const n = props.labels.length;
  const all = props.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const { top, step } = niceMax(Math.max(0, ...all), props.integer);
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const tick = (v: number) => tickText(v, step, props.unit);
  const left = PAD.left + Math.max(...ticks.map((v) => tick(v).length)) * 6.6 + 6;
  const plotW = Math.max(10, width - left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const slot = n ? plotW / n : plotW;
  const xAt = (i: number) => left + slot * (i + 0.5);
  const yAt = (v: number) => PAD.top + plotH - (v / top) * plotH;
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 46))));
  const groupW = Math.min(slot * 0.72, 22 * props.series.length + BAR_GAP * (props.series.length - 1));
  const barW = (groupW - BAR_GAP * (props.series.length - 1)) / props.series.length;
  const dim = (i: number) => props.highlight !== undefined && i !== props.highlight;

  const linePath = (values: (number | null)[]) => {
    let d = '';
    let pen = false;
    values.forEach((v, i) => {
      if (v === null) return void (pen = false);
      d += `${pen ? 'L' : 'M'}${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`;
      pen = true;
    });
    return d;
  };
  // A point with no neighbour would draw nothing as a line: it gets a dot.
  const lonely = (values: (number | null)[], i: number) => values[i] !== null && (values[i - 1] ?? null) === null && (values[i + 1] ?? null) === null;

  const tipX = hover === null ? 0 : Math.min(Math.max(xAt(hover), 90), Math.max(90, width - 90));

  return (
    <div className="chart card-plain">
      <div className="chart-head">
        <strong className="chart-title">{props.title}</strong>
        {props.controls}
        <button type="button" className="chart-switch" onClick={() => setTable(!table)}>
          {table ? props.chartLabel : props.tableLabel}
        </button>
      </div>
      {props.series.length > 1 && (
        <div className="chart-legend">
          {props.series.map((s) => (
            <span key={s.label} className="chart-key">
              <span className={`chart-swatch ${props.kind}`} style={{ background: s.color }} /> {s.label}
            </span>
          ))}
        </div>
      )}
      {table ? (
        <div className="chart-table scroll">
          <table>
            <thead>
              <tr>
                <th>{props.slotHeading}</th>
                {props.series.map((s) => (
                  <th key={s.label}>{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.labels.map((l, i) => (
                <tr key={i}>
                  <td>{props.tips?.[i] ?? l}</td>
                  {props.series.map((s) => (
                    <td key={s.label}>{s.values[i] === null ? '-' : props.format(s.values[i]!)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={box} className="chart-plot" onPointerLeave={() => setHover(null)}>
          {width > 0 && (
            <svg width={width} height={height} role="img" aria-label={props.title}>
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={left} x2={left + plotW} y1={yAt(v)} y2={yAt(v)} className={v === 0 ? 'chart-base' : 'chart-grid'} />
                  <text x={left - 6} y={yAt(v)} className="chart-tick" textAnchor="end" dominantBaseline="middle">
                    {tick(v)}
                  </text>
                </g>
              ))}
              {props.labels.map((l, i) =>
                i % every === 0 || i === props.highlight ? (
                  <text key={i} x={xAt(i)} y={height - 6} className={`chart-tick${i === props.highlight ? ' strong' : ''}`} textAnchor="middle">
                    {l}
                  </text>
                ) : null,
              )}
              {hover !== null && props.kind === 'line' && <line x1={xAt(hover)} x2={xAt(hover)} y1={PAD.top} y2={PAD.top + plotH} className="chart-guide" />}
              {hover !== null && props.kind === 'bar' && <rect x={xAt(hover) - slot / 2} y={PAD.top} width={slot} height={plotH} className="chart-hoverband" />}
              {props.kind === 'bar' &&
                props.series.map((s, k) =>
                  s.values.map((v, i) =>
                    v === null || v <= 0 ? null : (
                      <path key={`${k}-${i}`} d={barPath(xAt(i) - groupW / 2 + k * (barW + BAR_GAP), yAt(v), barW, yAt(0) - yAt(v))} fill={s.color} opacity={dim(i) ? 0.35 : 1} />
                    ),
                  ),
                )}
              {props.kind === 'line' &&
                props.series.map((s) => (
                  <g key={s.label}>
                    <path d={linePath(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                    {s.values.map((v, i) => (v !== null && lonely(s.values, i) ? <circle key={i} cx={xAt(i)} cy={yAt(v)} r={2.5} fill={s.color} /> : null))}
                    {hover !== null && s.values[hover] !== null && <circle cx={xAt(hover)} cy={yAt(s.values[hover]!)} r={4.5} fill={s.color} className="chart-dot" />}
                  </g>
                ))}
              {props.labels.map((_, i) => (
                <rect key={i} x={xAt(i) - slot / 2} y={0} width={slot} height={height} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />
              ))}
            </svg>
          )}
          {hover !== null && (
            <div className="chart-tip" style={{ left: tipX }}>
              <strong>{props.tips?.[hover] ?? props.labels[hover]}</strong>
              {props.series.map((s) => (
                <span key={s.label} className="chart-tip-row">
                  <span className={`chart-swatch ${props.kind}`} style={{ background: s.color }} />
                  <span className="grow">{s.label}</span>
                  <span className="chart-tip-value">{s.values[hover] === null ? '-' : props.format(s.values[hover]!)}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {props.note && <span className="tiny muted">{props.note}</span>}
    </div>
  );
}
