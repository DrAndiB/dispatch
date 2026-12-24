// Draws a map as SVG. It is given what to show and doesn't know whether that is belief or truth.
import type { UnitType } from '../engine/config.ts';
import { PLACE, PLACES, ROADS, roadLength, type PlaceId } from '../engine/map.ts';
import type { Side } from '../engine/types.ts';
import { placeName, upperFirst } from '../text/render.ts';

export interface Piece {
  side: Side;
  type: UnitType;
  /** x and y on the map */
  at: [number, number];
  label: string;
  /** second line, usually the time of the report */
  note?: string;
  opacity: number;
  fresh?: boolean;
  selected?: boolean;
  fled?: boolean;
  fighting?: boolean;
  unit?: string;
}
export interface MapData {
  pieces: Piece[];
  hq: { side: Side; at: [number, number] }[];
  keys: Record<PlaceId, Side | null>;
  arrows?: { from: [number, number]; to: PlaceId; faint: boolean; draft?: boolean }[];
  riders?: { at: [number, number]; side: Side; late?: boolean }[];
  /** places the next tap may choose */
  choosing?: boolean;
  marked?: PlaceId[];
  labels?: boolean;
}
/** Moves the names that would otherwise cover each other. */
const LABEL_SHIFT: Record<PlaceId, [number, number]> = { cabbage: [4, 0], ridge: [3, -1.5], fairground: [0, .6], priory: [0, -.6], sheepfold: [1, 0] };
const n1 = (x: number): string => x.toFixed(1);
export const spot = (p: PlaceId): [number, number] => [PLACE[p]!.x, PLACE[p]!.y];
export function between(a: PlaceId, b: PlaceId | null, done: number): [number, number] {
  if (!b) return spot(a);
  const f = done / (roadLength(a, b) * 100), [x, y] = spot(a), [u, v] = spot(b);
  return [x + (u - x) * f, y + (v - y) * f];
}
/** Where someone is after `units` of road along a path. */
export function along(path: PlaceId[], units: number): [number, number] {
  let left = units;
  for (let i = 1; i < path.length; i++) {
    const len = roadLength(path[i - 1]!, path[i]!);
    if (left < len) return between(path[i - 1]!, path[i]!, Math.max(0, left) * 100);
    left -= len;
  }
  return spot(path.at(-1)!);
}

function terrain(): string {
  const roads = ROADS.map((r) => {
    const [a, b] = [spot(r.a), spot(r.b)];
    return `<path d="M${a.join()}L${b.join()}"/>`;
  }).join('');
  const places = PLACES.map((p) => {
    const g = `transform="translate(${p.x} ${p.y})"`;
    if (p.terrain === 'woods') return `<g ${g} class="woods"><circle cx="-4" cy="1" r="3.6"/><circle cx="3.6" cy="1.6" r="3.9"/><circle cx="0" cy="-2.6" r="4.1"/><circle cx="6.6" cy="-1.6" r="2.7"/><circle cx="-6.8" cy="-1.8" r="2.5"/></g>`;
    if (p.terrain === 'hill') return `<g ${g} class="hill"><path d="M-8 3Q0 -8 8 3"/><path d="M-5 3.6Q0 -3.5 5 3.6"/></g>`;
    if (p.terrain === 'village') return `<g ${g} class="village"><path d="M-6 2v-3.4l2-1.8 2 1.8V2zM1.5 3V-.8l2.3-2 2.3 2V3zM-1.8 -1.6v-3l1.8-1.6 1.8 1.6v3z"/></g>`;
    if (p.terrain === 'crossing') return `<g ${g} class="crossing"><path d="M-2.4 -4.6V4.6M2.4 -4.6V4.6"/></g>`;
    return '';
  }).join('');
  return `<path class="river" d="M-3 73C2 67 8 71 16 70S38 66 50 70 78 74 86 70 98 67 104 72"/><g class="roads">${roads}</g>${places}`;
}
const TERRAIN = terrain();

/** Cavalry one stroke, infantry a cross, artillery a ball: the old signs of the staff maps. */
function sign(t: UnitType): string {
  if (t === 'cavalry') return '<path d="M-4.4 2.7L4.4 -2.7"/>';
  if (t === 'infantry') return '<path d="M-4.4 2.7L4.4 -2.7M-4.4 -2.7L4.4 2.7"/>';
  return '<circle r="1.5" class="ball"/>';
}
function piece(p: Piece, x: number, y: number, raised: boolean): string {
  const cls = `piece ${p.side}${p.fled ? ' fled' : ''}${p.selected ? ' selected' : ''}${p.fresh ? ' fresh' : ''}`;
  return `<g class="${cls}" transform="translate(${n1(x)} ${n1(y)})" opacity="${p.opacity.toFixed(2)}">
    <rect x="-4.6" y="-2.9" width="9.2" height="5.8" rx=".5"/>${sign(p.type)}${p.fighting ? '<path class="fight" d="M5.4 -4.6l1 1.7 1.9-.5-.9 1.7 1.7 1-1.9.5.1 2-1.5-1.3"/>' : ''}
    <text class="label" y="${raised ? -7 : -4}">${p.label}</text>${p.note ? `<text class="note" y="5.6">${p.note}</text>` : ''}</g>`;
}
const flag = (x: number, y: number, s: Side | null): string =>
  `<g class="flag ${s ?? 'nobody'}" transform="translate(${x} ${y})"><path class="pole" d="M0 0V-7.5"/><path class="cloth" d="M0 -7.5L5 -6 0 -4.4z"/></g>`;

export function riderFigure(cls: string): string {
  return `<g class="rider ${cls}"><path d="M-2.2 1.2L-1.7 -.2 1 -.4 2 -1.6 2.7 -1.1 1.9 .2 1.6 1.4M-1.2 .1V1.5M1 .1V1.5M-1.7 -.2L-2.5 .5"/><circle cx="-.1" cy="-2.3" r=".75"/><path d="M-.1 -1.5V-.3"/></g>`;
}

/** Pieces next to each other; long names are raised in turn so they don't touch. */
function row(list: Piece[], x: number, y: number, raise: boolean): string {
  const step = Math.min(10.4, 44 / list.length), width = (list.length - 1) * step;
  const cx = Math.min(94.5 - width / 2, Math.max(5.5 + width / 2, x));
  return list.map((p, i) => piece(p, cx - width / 2 + i * step, y, raise && i % 2 === 1)).join('');
}

export function mapSvg(d: MapData): string {
  const groups = new Map<string, Piece[]>();
  for (const p of d.pieces) {
    const k = p.at.map((v) => Math.round(v / 3)).join();
    groups.set(k, [...(groups.get(k) ?? []), p]);
  }
  let pieces = '';
  for (const list of groups.values()) {
    const own = list.filter((p) => p.side === 'blue'), enemy = list.filter((p) => p.side === 'red');
    const [x, y] = list[0]!.at;
    // Two pieces stand side by side. Where more meet, the enemy gets a row of its own above.
    if (own.length && enemy.length && list.length > 2) {
      pieces += row(enemy, x, y - (own.length > 1 ? 15.5 : 12.5), false) + row(own, x, y, true);
    } else pieces += row([...own, ...enemy], x, y - 1, true);
  }
  const labels = d.labels === false ? '' : PLACES.map((p) => {
    const anchor = p.x < 12 ? 'start' : p.x > 88 ? 'end' : 'middle';
    const [dx, dy] = LABEL_SHIFT[p.id] ?? [0, 0];
    const x = (p.x < 12 ? 1 : p.x > 88 ? 99 : p.x) + dx;
    return `<text class="place${p.key ? ' key' : ''}" x="${x}" y="${p.y + 9.4 + dy}" text-anchor="${anchor}">${upperFirst(placeName(p.id).replace(/^the /, ''))}</text>`;
  }).join('');
  const arrows = (d.arrows ?? []).map((a) => {
    const [x, y] = a.from, [u, v] = spot(a.to);
    return x === u && y === v ? '' : `<path class="arrow${a.faint ? ' faint' : ''}${a.draft ? ' draft' : ''}" d="M${n1(x)} ${n1(y)}L${u} ${v}" marker-end="url(#tip)"/>`;
  }).join('');
  const keys = PLACES.filter((p) => p.key).map((p) => `<circle class="keyring" cx="${p.x}" cy="${p.y}" r="8.6"/>${flag(p.x + 8.2, p.y + 1, d.keys[p.id] ?? null)}`).join('');
  const hq = d.hq.map((h) => `<g class="hq ${h.side}" transform="translate(${n1(h.at[0] - 9.5)} ${n1(h.at[1] - 1)})"><path d="M-4 3L0 -4.5 4 3z"/><path d="M0 -4.5V-8L3 -7 0 -6"/></g>`).join('');
  const targets = PLACES.map((p) => `<circle class="target${d.choosing ? ' choosing' : ''}${d.marked?.includes(p.id) ? ' marked' : ''}" data-place="${p.id}" cx="${p.x}" cy="${p.y}" r="8"/>`).join('');
  const riders = (d.riders ?? []).map((r) => `<g transform="translate(${n1(r.at[0])} ${n1(r.at[1])})">${riderFigure(r.side + (r.late ? ' late' : ''))}</g>`).join('');
  return `<svg viewBox="-1 -1 102 144" class="map" role="img"><defs><marker id="tip" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L6 3 0 6z"/></marker></defs>
    ${TERRAIN}${keys}${labels}${arrows}${hq}${pieces}<g id="riders">${riders}</g>${targets}</svg>`;
}
