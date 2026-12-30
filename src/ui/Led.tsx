import type { CSSProperties } from 'react';

/**
 * Seven-segment LED numerals drawn as SVG, in the style of a stadium scoreboard. Unlit segments
 * stay faintly visible, as on a real board. Size follows font-size: the digit is 1em tall.
 *
 * Segment layout (a..g):
 *    aaa
 *   f   b
 *    ggg
 *   e   c
 *    ddd
 */
const W = 56; // digit cell width
const H = 100;
const NARROW = 16; // cell for "." and ":"
const T = 9; // segment thickness
const L = 7;
const R = 49;
const TOP = 6;
const MID = 50;
const BOT = 94;
const G = 1.8; // gap between segments

function hSeg(x1: number, x2: number, y: number): string {
  const h = T / 2;
  return `${x1},${y} ${x1 + h},${y - h} ${x2 - h},${y - h} ${x2},${y} ${x2 - h},${y + h} ${x1 + h},${y + h}`;
}
function vSeg(x: number, y1: number, y2: number): string {
  const h = T / 2;
  return `${x},${y1} ${x + h},${y1 + h} ${x + h},${y2 - h} ${x},${y2} ${x - h},${y2 - h} ${x - h},${y1 + h}`;
}

const SEGMENTS: Record<string, string> = {
  a: hSeg(L + G, R - G, TOP),
  b: vSeg(R, TOP + G, MID - G),
  c: vSeg(R, MID + G, BOT - G),
  d: hSeg(L + G, R - G, BOT),
  e: vSeg(L, MID + G, BOT - G),
  f: vSeg(L, TOP + G, MID - G),
  g: hSeg(L + G, R - G, MID),
};

const GLYPHS: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  ' ': '',
};

interface Cell {
  kind: 'digit' | 'dot' | 'colon';
  lit: string;
}

function cellsFor(text: string, minDigits: number): Cell[] {
  const cells: Cell[] = [];
  for (const ch of text) {
    if (ch === '.') cells.push({ kind: 'dot', lit: '.' });
    else if (ch === ':') cells.push({ kind: 'colon', lit: ':' });
    else cells.push({ kind: 'digit', lit: GLYPHS[ch] ?? '' });
  }
  const digits = cells.filter((c) => c.kind === 'digit').length;
  for (let i = digits; i < minDigits; i++) cells.unshift({ kind: 'digit', lit: '' });
  return cells;
}

export interface LedProps {
  /** Text made of digits, "-", ".", ":" and spaces. Use null for no data (shows dashes). */
  value: string | null;
  /** Spoken label, e.g. "94.2 percent". */
  label: string;
  /** Pad on the left with unlit digits so a board keeps a fixed width. */
  digits?: number;
  tone?: 'led' | 'good' | 'bad' | 'ink';
  /** Plays the short power-on flicker (skipped when reduced motion is on). */
  power?: boolean;
  delay?: number;
  className?: string;
}

export function Led({
  value,
  label,
  digits = 0,
  tone = 'led',
  power = false,
  delay = 0,
  className = '',
}: LedProps) {
  const cells = cellsFor(value ?? '--', digits);
  let x = 0;
  const parts: { x: number; c: Cell }[] = [];
  for (const c of cells) {
    parts.push({ x, c });
    x += c.kind === 'digit' ? W : NARROW;
  }
  const width = x + 8; // room for the slant
  const style = { '--led-delay': `${delay}s` } as CSSProperties;
  return (
    <span
      className={`led tone-${tone} ${power ? 'power' : ''} ${className}`}
      style={style}
      role="img"
      aria-label={label}
    >
      <svg
        viewBox={`-4 0 ${width} ${H}`}
        width={`${width / H}em`}
        height="1em"
        aria-hidden="true"
        focusable="false"
      >
        <g transform="skewX(-6) translate(6 0)">
          {parts.map(({ x: px, c }, i) => {
            if (c.kind === 'dot')
              return <rect key={i} className="on" x={px + 3} y={BOT - 5} width={T + 1} height={T + 1} />;
            if (c.kind === 'colon')
              return (
                <g key={i} className="on">
                  <rect x={px + 3} y={30} width={T} height={T} />
                  <rect x={px + 3} y={66} width={T} height={T} />
                </g>
              );
            return (
              <g key={i} transform={`translate(${px} 0)`}>
                {Object.entries(SEGMENTS).map(([name, pts]) => (
                  <polygon key={name} points={pts} className={c.lit.includes(name) ? 'on' : 'off'} />
                ))}
              </g>
            );
          })}
        </g>
      </svg>
    </span>
  );
}

/** Formats a number for the board: fixed decimals, no thousands separators (scoreboards have none). */
export function ledText(n: number | null, decimals = 0): string | null {
  if (n === null || !Number.isFinite(n)) return null;
  return n.toFixed(decimals);
}
