// Belief: what a commander has been told. It changes only through deliveries, own eyes and own ears.
// This file must never import the truth (checked by tests/separation.test.ts).
import type { Balance, UnitType } from './config.ts';
import { KEYS, distance, findPath, isWoods, pathLength, type Direction, type PlaceId } from './map.ts';
import type { Belief, Delivery, OfficerId, Order, Route, Side, UnitId } from './types.ts';
import { other } from './types.ts';

export interface OwnUnitAtDawn {
  id: UnitId;
  officer: OfficerId;
  type: UnitType;
  men: number;
  place: PlaceId;
}
/** What headquarters sees with its own eyes: exact, but only one road section far and not into woods. */
export interface EyeSight {
  tick: number;
  places: PlaceId[];
  own: { id: UnitId; place: PlaceId; men: number; state: 'steady' | 'shaken' | 'wavering' | 'fled'; fighting: boolean }[];
  enemies: { place: PlaceId; type: UnitType; men: number }[];
  enemyHq?: PlaceId;
  threatened: boolean;
}

export function beliefAtDawn(side: Side, units: OwnUnitAtDawn[], hq: PlaceId, keys: Record<PlaceId, Side | null>, riders: number): Belief {
  return {
    side,
    now: 0,
    hq,
    hqThreatened: false,
    units: Object.fromEntries(
      units.map((u) => [u.id, {
        id: u.id, officer: u.officer, type: u.type, menAtDawn: u.men, men: u.men,
        place: u.place, asOf: 0, heardAt: 0, state: 'steady' as const, fighting: false,
      }]),
    ),
    sightings: [],
    empties: {},
    keys: Object.fromEntries(KEYS.map((k) => [k, { holder: keys[k] ?? null, asOf: 0 }])),
    riders: Array.from({ length: riders }, (_, id) => ({ id, out: false })),
    sent: [],
    letters: [],
    capturedOrders: [],
    guns: [],
    enemyRouted: {},
  };
}

/** The road a rider takes. The safe one avoids woods and places where the enemy was reported. */
export function riderPath(b: Belief, from: PlaceId, to: PlaceId, route: Route): PlaceId[] {
  if (route === 'fast') return findPath(from, to);
  const enemy = new Set(b.sightings.map((s) => s.place));
  return findPath(from, to, (p) => (isWoods(p) ? 9 : 0) + (enemy.has(p) ? 9 : 0));
}

export function noteSent(b: Belief, order: Order, route: Route, rider: number | null): void {
  const path = riderPath(b, b.hq, b.units[order.unit]!.place, route);
  const len = pathLength(path);
  b.sent.push({
    order, route, rider, sentAt: b.now, dueAt: rider === null ? b.now : b.now + len,
    ...(rider === null ? { confirmedAt: b.now, answer: 'accepted' as const } : {}),
  });
  if (rider === null) return;
  Object.assign(b.riders[rider]!, {
    out: true, sentAt: b.now, arriveAt: b.now + len, dueBack: b.now + 2 * len, path, backPath: [...path].reverse(), orderId: order.id,
  });
}

function noteKey(b: Belief, place: PlaceId, holder: Side, asOf: number): void {
  const k = b.keys[place];
  if (k && asOf >= k.asOf) b.keys[place] = { holder, asOf };
}

export function applyDelivery(b: Belief, d: Delivery): void {
  const enemy = other(b.side);
  if (d.type === 'riderBack') {
    const r = b.riders[d.rider]!;
    b.riders[d.rider] = { id: r.id, out: false };
    return;
  }
  if (d.type === 'capturedOrder') {
    b.capturedOrders.push({ arrivedAt: d.tick, order: d.order, by: d.by, unitType: d.unitType });
    return;
  }
  const { letter } = d;
  const c = letter.claims;
  if (d.type === 'capturedLetter') {
    // an enemy officer writing about their own regiment
    b.letters.push({ arrivedAt: d.tick, letter, captured: true, unitType: d.unitType });
    if (c.place && c.state !== 'fled') {
      b.sightings = b.sightings.filter((s) => !(s.by === 'captured' && s.letterId?.startsWith(letter.unit + ':')));
      // it is probably a regiment already on the map, so it must not appear twice
      const same = b.sightings.filter((s) => s.place === c.place && s.type === d.unitType);
      if (same.some((s) => s.asOf > letter.observedAt) || knownEmpty(b, c.place, letter.observedAt)) return;
      const off = (s: { men: number }): number => Math.abs(s.men - (c.men ?? 0));
      const twin = same.sort((x, y) => off(x) - off(y))[0];
      b.sightings = b.sightings.filter((s) => s !== twin);
      b.sightings.push({
        place: c.place, type: d.unitType, men: c.men ?? 0, asOf: letter.observedAt, heardAt: d.tick, by: 'captured', letterId: letter.id,
      });
    }
    return;
  }
  b.letters.push({ arrivedAt: d.tick, letter });
  const u = b.units[letter.unit]!;
  if (letter.observedAt >= u.asOf || letter.noAddress) {
    if (c.place) {
      u.place = c.place;
      u.asOf = letter.observedAt;
    }
    u.heardAt = d.tick;
    u.men = c.men;
    u.state = c.state ?? 'steady';
    u.fighting = c.fighting ?? false;
    u.topic = letter.topic;
    u.noAddress = letter.noAddress;
    u.letterId = letter.id;
    u.byEye = false;
  }
  // an officer's newer letter replaces what the same officer saw before
  for (const e of c.routed ?? []) b.enemyRouted[e.id] = { type: e.type, heardAt: d.tick };
  const newer = b.sightings.some((s) => s.by === letter.unit && s.asOf > letter.observedAt);
  if (!newer) {
    // and the newest letter about a place replaces everybody's older news from there
    const places = c.enemies.map((e) => e.place);
    b.sightings = b.sightings.filter((s) => s.by !== letter.unit && !(places.includes(s.place) && s.asOf <= letter.observedAt));
    // a letter that arrives late adds nothing where somebody has looked since
    const late = (p: PlaceId): boolean => b.sightings.some((s) => s.place === p && s.asOf > letter.observedAt) || knownEmpty(b, p, letter.observedAt);
    const news = c.enemies.filter((e) => !late(e.place));
    for (const e of news) b.sightings.push({ ...e, asOf: letter.observedAt, heardAt: d.tick, by: letter.unit, letterId: letter.id });
  }
  for (const p of c.clear) noteEmpty(b, p, letter.observedAt, letter.unit);
  for (const e of c.enemies) if (!c.fought.includes(e.place)) noteKey(b, e.place, enemy, letter.observedAt);
  if (c.place && !c.fighting && c.state !== 'fled' && !c.enemies.some((e) => e.place === c.place)) noteKey(b, c.place, b.side, letter.observedAt);
  if (c.enemyHq && (!b.enemyHq || b.enemyHq.asOf <= letter.observedAt)) b.enemyHq = { place: c.enemyHq, asOf: letter.observedAt };
  if (letter.reply) {
    const s = b.sent.find((x) => x.order.id === letter.reply!.orderId);
    if (s) {
      s.confirmedAt = d.tick;
      s.answer = letter.reply.answer;
    }
  }
}

const knownEmpty = (b: Belief, place: PlaceId, since: number): boolean => (b.empties[place]?.asOf ?? -Infinity) > since;
function noteEmpty(b: Belief, place: PlaceId, asOf: number, by: UnitId | 'eye'): void {
  b.sightings = b.sightings.filter((s) => s.place !== place || s.asOf > asOf);
  const e = b.empties[place];
  if (!e || e.asOf <= asOf) b.empties[place] = { asOf, by };
}

export function applyEyes(b: Belief, eyes: EyeSight): void {
  b.sightings = b.sightings.filter((s) => s.by !== 'eye' && !(eyes.places.includes(s.place) && s.asOf <= eyes.tick));
  for (const e of eyes.enemies) {
    b.sightings.push({ ...e, asOf: eyes.tick, heardAt: eyes.tick, by: 'eye' });
    if (!eyes.own.some((o) => o.place === e.place && o.state !== 'fled')) noteKey(b, e.place, other(b.side), eyes.tick);
  }
  for (const p of eyes.places) if (!eyes.enemies.some((e) => e.place === p)) noteEmpty(b, p, eyes.tick, 'eye');
  for (const o of eyes.own) {
    Object.assign(b.units[o.id]!, {
      place: o.place, men: o.men, state: o.state, fighting: o.fighting, asOf: eyes.tick, heardAt: eyes.tick, byEye: true, noAddress: false,
    });
    if (!eyes.enemies.some((e) => e.place === o.place) && o.state !== 'fled') noteKey(b, o.place, b.side, eyes.tick);
  }
  b.hqThreatened = eyes.threatened;
  if (eyes.enemyHq) b.enemyHq = { place: eyes.enemyHq, asOf: eyes.tick };
}

/** Very old reports are taken off the map. */
export function forget(b: Belief, memory: number): void {
  b.sightings = b.sightings.filter((s) => b.now - s.asOf <= memory);
}

export function applyGuns(b: Belief, tick: number, dirs: Direction[]): void {
  b.guns = b.guns.filter((g) => tick - g.tick < 12);
  for (const dir of dirs) b.guns.push({ tick, dir });
}

/** The order a unit is presumably following, as far as headquarters knows. */
export function presumedOrder(b: Belief, unit: UnitId): Belief['sent'][number] | undefined {
  for (let i = b.sent.length - 1; i >= 0; i--) {
    const s = b.sent[i]!;
    if (s.order.unit === unit && !s.order.decoy) return s;
  }
  return undefined;
}

export const isOverdue = (b: Belief, rider: number): boolean => {
  const r = b.riders[rider]!;
  return r.out && r.dueBack !== undefined && b.now > r.dueBack;
};
export const ridersHome = (b: Belief): number[] => b.riders.filter((r) => !r.out).map((r) => r.id);

/** Turns a unit needs for a march, for hints in the interface. */
export function marchTicks(balance: Balance, type: UnitType, from: PlaceId, to: PlaceId): number {
  return Math.ceil((distance(from, to) * 100) / balance.speed[type]);
}
