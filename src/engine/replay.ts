// After the battle: where belief and truth were furthest apart, and why it ended as it did.
// Works on the recording, which exists only once the battle is over.
import type { Recording, Snapshot } from './battle.ts';
import { TICKS_PER_TURN } from './config.ts';
import { KEYS, isWoods, sections, type PlaceId } from './map.ts';
import type { Belief, Letter, Side, UnitId } from './types.ts';

export type Gap = { tick: number; score: number; about: string } & (
  | { type: 'sentTooLate'; unit: UnitId; place: PlaceId; since: number }
  | { type: 'fledUnknown' | 'fledLate'; unit: UnitId; place: PlaceId; since: number; heard?: number }
  | { type: 'fightHidden'; unit: UnitId; place: PlaceId; minutes: number }
  | { type: 'euphemism'; unit: UnitId; place: PlaceId; letter: Letter }
  | { type: 'numbers'; unit: UnitId; place: PlaceId; claimed: number; real: number; unitType: 'cavalry' | 'infantry' | 'artillery' }
  | { type: 'keyUnknown'; place: PlaceId; believed: Side | null; real: Side | null; since: number }
  | { type: 'orderCaught'; unit: UnitId; place: PlaceId; readAt?: number }
  | { type: 'refused'; unit: UnitId }
  | { type: 'wentAlone'; unit: UnitId; place: PlaceId; to: PlaceId; heard?: number }
  | { type: 'wrongPlace'; unit: UnitId; place: PlaceId; to: PlaceId }
  | { type: 'unseenEnemy'; place: PlaceId; men: number; unitType: 'cavalry' | 'infantry' | 'artillery' }
);

const at = (r: Recording, tick: number): Snapshot => r.truth[Math.min(tick, r.truth.length - 1)]!;

/** All gaps, most important first. One per subject. */
export function findGaps(r: Recording): Gap[] {
  const gaps: Gap[] = [];
  const last = r.truth.length - 1;
  const stake = (p: PlaceId): number => (KEYS.includes(p) ? 1.5 : 1);
  const keySince = (k: PlaceId, tick: number): number => r.events.filter((e) => e.type === 'key' && e.place === k && e.tick <= tick).at(-1)?.tick ?? 0;

  for (const e of r.events) {
    if (e.type === 'fled' && e.unit.startsWith('b')) {
      const known = r.beliefs.find((b) => b.now >= e.tick && b.units[e.unit]!.state === 'fled');
      const during = r.beliefs.find((b) => b.now >= e.tick)!;
      const u = during.units[e.unit]!;
      if (u.state === 'fled') continue;
      const wait = (known?.now ?? last) - e.tick;
      gaps.push({
        type: known ? 'fledLate' : 'fledUnknown', about: e.unit, unit: e.unit, tick: during.now, place: e.place, since: e.tick,
        score: (5 + wait / 6) * stake(e.place), ...(known ? { heard: known.units[e.unit]!.heardAt } : {}),
      });
    }
    if (e.type === 'riderCaught' && e.side === 'blue' && e.order && !e.order.decoy) {
      const read = r.events.find((x) => x.type === 'capturedRead' && x.side === 'red' && x.order?.id === e.order!.id);
      gaps.push({ type: 'orderCaught', about: `order ${e.order.id}`, unit: e.order.unit, tick: e.orderSentAt!, place: e.place, score: (read ? 6.5 : 4) * stake(e.order.target), ...(read ? { readAt: read.tick } : {}) });
    }
    if (e.type === 'orderArrived' && e.answer === 'ignoredWithdraw') gaps.push({ type: 'refused', about: `refused ${e.order.unit}`, unit: e.order.unit, tick: e.tick, score: 6 });
    if (e.type === 'ownAccount') {
      const heard = r.beliefs.find((b) => b.now > e.tick && b.units[e.unit]!.asOf > e.tick && b.units[e.unit]!.place !== e.from);
      gaps.push({ type: 'wentAlone', about: `alone ${e.unit}`, unit: e.unit, place: e.from, to: e.to, tick: e.tick, score: 4 * stake(e.to), ...(heard ? { heard: heard.now } : {}) });
    }
  }
  r.commands.forEach((c, turn) => {
    const tick = turn * TICKS_PER_TURN, t = at(r, tick), b = r.beliefs[turn]!;
    for (const { order } of c.orders) {
      const k = order.target;
      if (order.decoy || order.kind === 'attack' || order.kind === 'withdraw' || !KEYS.includes(k)) continue;
      if (t.keys[k] === 'red' && b.keys[k]!.holder !== 'red') gaps.push({ type: 'sentTooLate', about: `key ${k}`, unit: order.unit, place: k, tick, since: keySince(k, tick), score: 9 });
    }
  });
  r.beliefs.forEach((b) => {
    const t = at(r, b.now);
    if (b.now === 0) return;
    for (const u of Object.values(b.units)) {
      const real = t.units.find((x) => x.id === u.id)!;
      if (real.state === 'fled' || u.state === 'fled') continue;
      const start = r.events.filter((e) => e.type === 'fight' && e.units.includes(u.id) && e.tick <= b.now).at(-1)?.tick ?? b.now;
      const letter = b.letters.find((l) => l.letter.id === u.letterId)?.letter;
      if (real.fighting && !u.fighting && b.now - start >= 6 && !letterTells(letter, start)) {
        gaps.push({ type: 'fightHidden', about: u.id, unit: u.id, place: real.where, tick: b.now, minutes: (b.now - start) * 5, score: (2.5 + (b.now - start) / 6 + (real.odds > 1.3 ? 1.5 : 0)) * stake(real.where) });
      }
      if (letter?.officer === 'pell' && letter.topic === 'losing' && u.heardAt > b.now - 6) gaps.push({ type: 'euphemism', about: `quote ${u.id}`, unit: u.id, place: letter.claims.place!, tick: u.heardAt, letter, score: 6 * stake(letter.claims.place!) });
      if (!real.fighting && sections(real.where, u.place) >= 2 && !u.byEye) gaps.push({ type: 'wrongPlace', about: `place ${u.id}`, unit: u.id, place: u.place, to: real.where, tick: b.now, score: 1.2 * sections(real.where, u.place) });
    }
    for (const s of b.sightings) {
      if (s.heardAt <= b.now - 6 || s.by === 'eye' || s.by === 'captured') continue;
      // of several regiments at the place, the one that fits the exaggeration best
      const real = at(r, Math.max(0, s.asOf)).units
        .filter((x) => x.id.startsWith('r') && x.where === s.place && r.units.find((q) => q.id === x.id)!.type === s.type)
        .sort((x, y) => Math.abs(s.men / x.men - 2) - Math.abs(s.men / y.men - 2))[0];
      if (real && s.asOf >= 0 && s.men > real.men * 1.6) gaps.push({ type: 'numbers', about: `numbers ${s.by}`, unit: s.by, place: s.place, tick: s.heardAt, claimed: s.men, real: real.men, unitType: s.type, score: (2 + (s.men - real.men) / 200) * stake(s.place) });
    }
    for (const k of KEYS) {
      const real = t.keys[k]!, believed = b.keys[k]!.holder;
      if (real !== null && real !== believed && b.now - keySince(k, b.now) >= 6) gaps.push({ type: 'keyUnknown', about: `key ${k}`, place: k, believed, real, tick: b.now, since: keySince(k, b.now), score: 4 + (b.now - keySince(k, b.now)) / 6 });
    }
    for (const x of t.units) {
      if (!x.id.startsWith('r') || x.state === 'fled') continue;
      const nearKey = KEYS.some((k) => sections(k, x.where) <= 1);
      if (!nearKey || b.sightings.some((s) => sections(s.place, x.where) <= 1)) continue;
      const info = r.units.find((q) => q.id === x.id)!;
      gaps.push({ type: 'unseenEnemy', about: `unseen ${x.id}`, place: x.where, men: x.men, unitType: info.type, tick: b.now, score: (2.2 + x.men / 400) * stake(x.where) * (isWoods(x.where) ? 0.8 : 1) });
    }
  });
  // the strongest gap for each subject, at the moment it was strongest
  const best = new Map<string, Gap>();
  for (const g of gaps) if (!best.has(g.about) || best.get(g.about)!.score < g.score) best.set(g.about, g);
  return [...best.values()].sort((a, c) => c.score - a.score || a.tick - c.tick);
}
const letterTells = (l: Letter | undefined, since: number): boolean => !!l && l.observedAt >= since && ['attacked', 'attacking', 'losing', 'winning'].includes(l.topic) && l.officer !== 'pell';

/** The three most important gaps, with no more than one of each kind if there is a choice. */
export function topGaps(r: Recording, n = 3): Gap[] {
  const all = findGaps(r), out: Gap[] = [];
  for (const g of all) if (out.length < n && !out.some((o) => kind(o) === kind(g))) out.push(g);
  for (const g of all) if (out.length < n && !out.includes(g)) out.push(g);
  return out.sort((a, b) => a.tick - b.tick);
}
const kind = (g: Gap): string => (g.type === 'fledLate' || g.type === 'fledUnknown' ? 'fled' : g.type);

export interface Cause {
  id: string; // text key
  tick: number;
  keys: PlaceId[];
  fled: { unit: UnitId; place: PlaceId; tick: number }[];
  /** the last change of a key place that mattered, and when the player heard */
  turning?: { place: PlaceId; tick: number; heard?: number };
  hq: PlaceId;
}
/** Every battle, and above all every defeat, has a reason that can be named. */
export function causeOf(r: Recording): Cause {
  const tick = r.truth.length - 1;
  const winner: Side = r.outcome === 'defeat' ? 'red' : 'blue';
  const change = r.events.filter((e) => e.type === 'key' && (r.outcome === 'draw' || e.holder === winner)).at(-1);
  const heard = (b: Belief, k: PlaceId, holder: Side): boolean => b.keys[k]!.holder === holder && b.now >= change!.tick;
  const b = change && change.type === 'key' ? r.beliefs.find((x) => heard(x, change.place, change.holder)) : undefined;
  return {
    id: `${r.outcome}:${r.reason}`, tick, keys: r.finalKeys[winner],
    fled: r.events.flatMap((e) => (e.type === 'fled' && e.unit.startsWith('b') ? [{ unit: e.unit, place: e.place, tick: e.tick }] : [])),
    ...(change && change.type === 'key' ? { turning: { place: change.place, tick: change.tick, ...(b ? { heard: b.now } : {}) } } : {}),
    hq: at(r, tick).hq.blue,
  };
}
