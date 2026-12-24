// The phase 1 battlefield: 23 places, the same when turned by 180 degrees, so neither side has better ground.
import type { Terrain } from './config.ts';

export type PlaceId = string;
export interface Place {
  id: PlaceId;
  x: number;
  y: number;
  terrain: Terrain;
  key?: boolean;
}
/** length in units; a rider covers one unit in five minutes */
export interface Road {
  a: PlaceId;
  b: PlaceId;
  length: number;
}

const P = (id: string, x: number, y: number, terrain: Terrain, key = false): Place => ({ id, x, y, terrain, key });

export const PLACES: Place[] = [
  P('priory', 50, 131, 'village'),
  P('tollhouse', 50, 113, 'open'),
  P('orchard', 21, 117, 'open'),
  P('brickworks', 80, 117, 'village'),
  P('millwood', 33, 97, 'woods'),
  P('chapel', 9, 98, 'hill'),
  P('sheepfold', 66, 97, 'open'),
  P('foxcovert', 91, 97, 'woods'),
  P('mill', 25, 80, 'village', true),
  P('ridge', 75, 81, 'hill'),
  P('ford', 6, 70, 'crossing'),
  P('bridge', 50, 70, 'crossing', true),
  P('ferry', 94, 70, 'crossing'),
  P('barrow', 25, 59, 'hill'),
  P('abbey', 75, 60, 'village', true),
  P('hangman', 9, 43, 'woods'),
  P('cabbage', 34, 43, 'open'),
  P('crowwood', 67, 43, 'woods'),
  P('gallows', 91, 42, 'hill'),
  P('glassworks', 20, 23, 'village'),
  P('fairground', 50, 27, 'open'),
  P('deerpark', 79, 23, 'open'),
  P('manor', 50, 9, 'village'),
];

const south: [string, string, number][] = [
  ['priory', 'tollhouse', 2],
  ['priory', 'orchard', 3],
  ['priory', 'brickworks', 3],
  ['tollhouse', 'millwood', 2],
  ['tollhouse', 'sheepfold', 3],
  ['tollhouse', 'orchard', 3],
  ['orchard', 'chapel', 3],
  ['orchard', 'millwood', 3],
  ['chapel', 'mill', 3],
  ['chapel', 'ford', 3],
  ['millwood', 'mill', 2],
  ['millwood', 'bridge', 3],
  ['brickworks', 'sheepfold', 3],
  ['brickworks', 'foxcovert', 2],
  ['sheepfold', 'ridge', 2],
  ['foxcovert', 'ridge', 2],
  ['foxcovert', 'ferry', 3],
  ['ridge', 'bridge', 3],
  ['ridge', 'ferry', 3],
  ['mill', 'bridge', 3],
  ['mill', 'ford', 3],
];
/** The place opposite each place when the map is turned by 180 degrees. */
export const MIRROR: Record<PlaceId, PlaceId> = {
  priory: 'manor', tollhouse: 'fairground', orchard: 'deerpark', brickworks: 'glassworks',
  millwood: 'crowwood', chapel: 'gallows', sheepfold: 'cabbage', foxcovert: 'hangman',
  mill: 'abbey', ridge: 'barrow', ford: 'ferry', bridge: 'bridge',
};
for (const [a, b] of Object.entries({ ...MIRROR })) MIRROR[b] = a;

export const ROADS: Road[] = [
  ...south.map(([a, b, length]) => ({ a, b, length })),
  ...south.map(([a, b, length]) => ({ a: MIRROR[a]!, b: MIRROR[b]!, length })),
];

export const PLACE: Record<PlaceId, Place> = Object.fromEntries(PLACES.map((p) => [p.id, p]));
export const KEYS: PlaceId[] = PLACES.filter((p) => p.key).map((p) => p.id);
export const NEIGHBOURS: Record<PlaceId, { to: PlaceId; length: number }[]> = Object.fromEntries(
  PLACES.map((p) => [p.id, [] as { to: PlaceId; length: number }[]]),
);
for (const r of ROADS) {
  NEIGHBOURS[r.a]!.push({ to: r.b, length: r.length });
  NEIGHBOURS[r.b]!.push({ to: r.a, length: r.length });
}

export const isWoods = (p: PlaceId): boolean => PLACE[p]!.terrain === 'woods';
export const areNeighbours = (a: PlaceId, b: PlaceId): boolean => NEIGHBOURS[a]!.some((n) => n.to === b);
export function roadLength(a: PlaceId, b: PlaceId): number {
  const n = NEIGHBOURS[a]!.find((r) => r.to === b);
  if (!n) throw new Error(`no road ${a}-${b}`);
  return n.length;
}

/** Cheapest path including both ends. `extra` adds a cost for entering a place. */
export function findPath(from: PlaceId, to: PlaceId, extra: (p: PlaceId) => number = () => 0): PlaceId[] {
  if (from === to) return [from];
  const cost: Record<PlaceId, number> = { [from]: 0 };
  const prev: Record<PlaceId, PlaceId> = {};
  const open = new Set<PlaceId>([from]);
  while (open.size) {
    let best: PlaceId | undefined;
    for (const p of open) if (best === undefined || cost[p]! < cost[best]! || (cost[p] === cost[best] && p < best)) best = p;
    open.delete(best!);
    if (best === to) break;
    for (const n of NEIGHBOURS[best!]!) {
      const c = cost[best!]! + n.length + (n.to === to ? 0 : extra(n.to));
      if (cost[n.to] === undefined || c < cost[n.to]! - 1e-9) {
        cost[n.to] = c;
        prev[n.to] = best!;
        open.add(n.to);
      }
    }
  }
  const path = [to];
  while (path[0] !== from) path.unshift(prev[path[0]!]!);
  return path;
}
export function pathLength(path: PlaceId[]): number {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += roadLength(path[i - 1]!, path[i]!);
  return sum;
}

const distances: Record<PlaceId, Record<PlaceId, number>> = {};
export function distance(a: PlaceId, b: PlaceId): number {
  return distances[a]![b]!;
}
for (const a of PLACES) distances[a.id] = Object.fromEntries(PLACES.map((b) => [b.id, pathLength(findPath(a.id, b.id))]));
const hopCache = new Map<PlaceId, Record<PlaceId, number>>();
/** Distance in road sections, regardless of their length. */
export function sections(a: PlaceId, b: PlaceId): number {
  let m = hopCache.get(a);
  if (!m) {
    m = { [a]: 0 };
    const queue = [a];
    while (queue.length) {
      const p = queue.shift()!;
      for (const n of NEIGHBOURS[p]!) if (m[n.to] === undefined) { m[n.to] = m[p]! + 1; queue.push(n.to); }
    }
    hopCache.set(a, m);
  }
  return m[b]!;
}

export const DIRECTIONS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Direction = (typeof DIRECTIONS)[number];
export function direction(from: PlaceId, to: PlaceId): Direction {
  const a = PLACE[from]!, b = PLACE[to]!;
  const angle = Math.atan2(b.x - a.x, a.y - b.y); // 0 is north, clockwise
  return DIRECTIONS[(Math.round(angle / (Math.PI / 4)) + 8) % 8]!;
}
