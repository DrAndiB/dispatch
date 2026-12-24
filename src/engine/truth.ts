// Truth: where everything really is. Only battle.ts and officers.ts may import this file
// (checked by tests/separation.test.ts). The interface and the commanders never see it.
import { matchup, type Balance, type Terrain, type UnitType } from './config.ts';
import { KEYS, NEIGHBOURS, PLACE, PLACES, areNeighbours, distance, findPath, isWoods, roadLength, sections, type PlaceId } from './map.ts';
import type { Rng } from './rng.ts';
import type { EnemySeen, Letter, OfficerId, Order, Side, Task, UnitId } from './types.ts';
import { other } from './types.ts';

export interface Position {
  at: PlaceId;
  to: PlaceId | null;
  /** hundredths of a unit already covered on the road to `to` */
  done: number;
  /** turned round on the road: `at` is where it was going, `to` is where it came from */
  turned?: boolean;
}
export interface TUnit extends Position {
  id: UnitId;
  side: Side;
  officer: OfficerId;
  type: UnitType;
  menAtDawn: number;
  men: number;
  morale: number;
  task: Task;
  condition?: Order['condition'];
  /** writing time of the newest order obeyed, so that an older one arriving late is ignored */
  orderedAt: number;
  heldTicks: number;
  fightTicks: number;
  opened: boolean; // this unit started the fight
  odds: number; // enemy power divided by own power in the current fight
  lastFightTick: number;
  wonAt: number;
  fled: boolean;
  fledAt?: number;
  fledPlace?: PlaceId;
  ownRiderHome: boolean;
  withdrawalsIgnored: number;
  /** moved on the officer's own initiative */
  onOwnAccount: boolean;
  /** what the officer already wrote home about */
  told: Set<string>;
  topicCount: Record<string, number>;
  letters: number;
  arrivedAt: number;
  /** enemy regiments routed by this unit and not yet reported */
  routedFoes: { id: UnitId; type: UnitType }[];
}
export interface Load {
  order?: Order;
  orderSentAt?: number;
  letter?: Letter;
  capturedOrder?: { order: Order; by: UnitId; unitType: UnitType };
  capturedLetter?: { letter: Letter; by: UnitId; unitType: UnitType };
}
export interface TRider extends Position {
  key: string;
  side: Side;
  /** number of a headquarters rider, null for an officer's own rider or a patrol */
  number: number | null;
  ownerUnit?: UnitId;
  heading: 'unit' | 'hq';
  unit?: UnitId;
  path: PlaceId[];
  waitUntil?: number;
  load: Load;
  safe: boolean;
}
export interface TKey {
  holder: Side | null;
  since: number;
}
export interface THq extends Position {
  path: PlaceId[];
  enemyTicks: number;
}
export type TruthEvent =
  | { tick: number; type: 'fight'; place: PlaceId; units: UnitId[] }
  | { tick: number; type: 'fled'; unit: UnitId; place: PlaceId }
  | { tick: number; type: 'key'; place: PlaceId; holder: Side; before: Side | null }
  | { tick: number; type: 'riderCaught'; side: Side; place: PlaceId; order?: Order; orderSentAt?: number; letterFrom?: UnitId; by: UnitId; woods: boolean }
  | { tick: number; type: 'capturedRead'; side: Side; order?: Order }
  | { tick: number; type: 'orderArrived'; order: Order; sentAt: number; answer: string }
  | { tick: number; type: 'condition'; unit: UnitId; order: Task; when: string }
  | { tick: number; type: 'ownAccount'; unit: UnitId; from: PlaceId; to: PlaceId }
  | { tick: number; type: 'hqLost'; side: Side };

export interface Truth {
  tick: number;
  units: TUnit[];
  riders: TRider[];
  hq: Record<Side, THq>;
  keys: Record<PlaceId, TKey>;
  events: TruthEvent[];
  fights: Map<string, { luck: Record<Side, number>; since: number }>;
}

/** A unit on a road counts as being at the place it passed last. The key places are counted the same way. */
export const whereIs = (p: Position): PlaceId => (p.turned && p.to ? p.to : p.at);
export const alive = (t: Truth, side?: Side): TUnit[] => t.units.filter((u) => !u.fled && (!side || u.side === side));
export const unitById = (t: Truth, id: UnitId): TUnit => t.units.find((u) => u.id === id)!;
export const inFight = (t: Truth, u: TUnit): boolean => u.fightTicks > 0 && u.lastFightTick === t.tick;
export const stateOf = (u: TUnit): 'steady' | 'shaken' | 'wavering' | 'fled' =>
  u.fled ? 'fled' : u.morale >= 65 ? 'steady' : u.morale >= 42 ? 'shaken' : 'wavering';
export const strength = (b: Balance, type: UnitType, men: number): number => men * b.worth[type];

export interface View {
  place: PlaceId;
  visible: PlaceId[];
  unseen: PlaceId[];
  enemies: (EnemySeen & { id: UnitId })[];
  fought: PlaceId[];
  enemyHq?: PlaceId;
}
/** One can see one's own place and the ones within range, but not into woods from outside. */
export function look(t: Truth, side: Side, place: PlaceId, range = 1): View {
  const near = PLACES.map((p) => p.id).filter((p) => p !== place && sections(place, p) <= range);
  const visible = [place, ...near.filter((p) => !isWoods(p))];
  const enemies = alive(t, other(side))
    .filter((e) => visible.includes(whereIs(e)))
    .map((e) => ({ id: e.id, place: whereIs(e), type: e.type, men: Math.round(e.men) }));
  const enemyHq = whereIs(t.hq[other(side)]);
  const fought = [...new Set(enemies.map((e) => e.place))].filter((p) => alive(t, side).some((u) => whereIs(u) === p));
  return { place, visible, unseen: near.filter(isWoods), enemies, fought, ...(visible.includes(enemyHq) ? { enemyHq } : {}) };
}

function supportStation(u: TUnit, target: PlaceId): PlaceId {
  const here = u.to ?? u.at;
  if (areNeighbours(here, target)) return here;
  const options = NEIGHBOURS[target]!.map((n) => n.to);
  return options.reduce((a, b) => (distance(here, b) < distance(here, a) ? b : a));
}
/** Where the current task wants the unit to be. */
export function goalOf(t: Truth, u: TUnit): PlaceId {
  if (u.task.kind !== 'support') return u.task.target;
  if ((u.to ?? u.at) === u.task.target) return u.task.target;
  const fighting = u.type !== 'artillery' && alive(t, u.side).some((f) => f !== u && f.at === u.task.target && !f.to && f.lastFightTick >= t.tick - 1 && f.fightTicks > 0);
  return fighting && areNeighbours(u.to ?? u.at, u.task.target) ? u.task.target : supportStation(u, u.task.target);
}

export function moveUnits(t: Truth, b: Balance): void {
  for (const u of alive(t)) {
    const fighting = u.fightTicks > 0 && u.lastFightTick === t.tick - 1;
    if (fighting && u.task.kind !== 'withdraw') continue;
    const goal = goalOf(t, u);
    if (u.to === null && u.at === goal) {
      u.heldTicks++;
      continue;
    }
    if (fighting) {
      u.morale = Math.max(b.combat.breakAt + 0.5, u.morale - b.combat.withdrawCost);
      u.fightTicks = 0;
    }
    const seen = look(t, u.side, whereIs(u)).enemies.map((e) => e.place);
    const avoid = (p: PlaceId): number => (u.task.kind !== 'attack' && seen.includes(p) ? 20 : 0);
    if (u.to !== null) {
      const len = roadLength(u.at, u.to) * 100;
      const on = len - u.done + distance(u.to, goal) * 100;
      const back = u.done + distance(u.at, goal) * 100;
      if (back < on || (fighting && u.done > 0)) {
        [u.at, u.to] = [u.to, u.at];
        u.done = len - u.done;
        u.turned = !u.turned;
      }
    } else {
      const next = findPath(u.at, goal, avoid)[1]!;
      // a cautious order stops in front of a place that is seen to be occupied
      if (u.task.kind !== 'attack' && u.task.kind !== 'support' && seen.includes(next)) {
        u.heldTicks++;
        continue;
      }
      u.to = next;
      u.done = 0;
      u.turned = false;
    }
    u.heldTicks = 0;
    const len = roadLength(u.at, u.to!) * 100;
    u.done += b.speed[u.type];
    if (u.done >= len) {
      u.at = u.to!;
      u.to = null;
      u.done = 0;
      u.turned = false;
      if (u.at === goal) u.arrivedAt = t.tick;
    }
  }
  // two enemies who meet on a road stop each other
  const moving = alive(t).filter((u) => u.to !== null);
  for (const a of moving) for (const c of moving) {
    if (a.side !== 'blue' || c.side !== 'red' || a.at !== c.to || a.to !== c.at) continue;
    const len = roadLength(a.at, a.to!) * 100;
    if (a.done + c.done > len) {
      const over = (a.done + c.done - len) / 2;
      a.done = Math.max(0, a.done - over);
      c.done = len - a.done;
    }
  }
}

const edgeKey = (a: string, b: string): string => (a < b ? `${a}~${b}` : `${b}~${a}`);
/** Units that stand against each other, by site. */
function sites(t: Truth): Map<string, TUnit[]> {
  const m = new Map<string, TUnit[]>();
  const put = (k: string, u: TUnit): void => { m.set(k, [...(m.get(k) ?? []), u]); };
  for (const u of alive(t)) {
    if (u.to === null) put(u.at, u);
    else {
      const len = roadLength(u.at, u.to) * 100;
      if (alive(t, other(u.side)).some((e) => e.to === u.at && e.at === u.to && e.done + u.done >= len - 1)) put(edgeKey(u.at, u.to), u);
    }
  }
  for (const [k, us] of m) if (!us.some((u) => u.side === 'blue') || !us.some((u) => u.side === 'red')) m.delete(k);
  return m;
}

function power(t: Truth, b: Balance, own: TUnit[], foes: TUnit[], terrain: Terrain, site: PlaceId | null): number {
  const foeWorth = foes.reduce((s, f) => s + strength(b, f.type, f.men), 0) || 1;
  const versus = (type: UnitType): number => foes.reduce((s, f) => s + matchup(type, f.type, terrain) * strength(b, f.type, f.men), 0) / foeWorth;
  let sum = 0;
  for (const u of own) {
    let p = strength(b, u.type, u.men) * (0.5 + u.morale / 200) * versus(u.type);
    if (!u.opened && u.heldTicks > 0) {
      if (u.heldTicks >= 6) p *= b.combat.dugIn;
      if (terrain === 'hill') p *= b.combat.hill;
      if (terrain === 'crossing') p *= b.combat.crossing;
    }
    sum += p;
  }
  if (site) {
    for (const g of alive(t, own[0]!.side)) {
      if (g.type === 'artillery' && g.to === null && g.task.kind === 'support' && g.task.target === site && areNeighbours(g.at, site) && g.lastFightTick !== t.tick)
        sum += strength(b, g.type, g.men) * versus('artillery') * b.combat.supportFire;
    }
  }
  return sum;
}

/** Returns the places where fighting can be heard. */
export function fight(t: Truth, b: Balance, rng: Rng): PlaceId[] {
  const c = b.combat;
  const heard: PlaceId[] = [];
  const all = sites(t);
  for (const key of [...t.fights.keys()]) if (!all.has(key)) t.fights.delete(key);
  for (const us of all.values()) for (const u of us) if (u.lastFightTick < t.tick - 1) u.opened = u.heldTicks === 0 && (u.task.kind === 'attack' || u.task.kind === 'support');
  const results: { u: TUnit; morale: number; men: number; key: string }[] = [];
  for (const [key, us] of all) {
    const site = key.includes('~') ? null : key;
    const terrain: Terrain = site ? PLACE[site]!.terrain : 'open';
    let f = t.fights.get(key);
    if (!f) {
      f = { luck: { blue: rng.range(1 - c.luck, 1 + c.luck), red: rng.range(1 - c.luck, 1 + c.luck) }, since: t.tick };
      t.fights.set(key, f);
    }
    // one event when a fight starts, and one for each unit that joins later
    const fresh = us.filter((u) => u.lastFightTick < t.tick - 1);
    if (fresh.length) t.events.push({ tick: t.tick, type: 'fight', place: whereIs(us[0]!), units: fresh.map((u) => u.id) });
    heard.push(whereIs(us[0]!));
    const blue = us.filter((u) => u.side === 'blue'), red = us.filter((u) => u.side === 'red');
    const p = { blue: power(t, b, blue, red, terrain, site) * f.luck.blue, red: power(t, b, red, blue, terrain, site) * f.luck.red };
    for (const u of us) {
      const odds = p[other(u.side)] / Math.max(1, p[u.side]);
      u.odds = odds;
      results.push({ u, key, morale: Math.min(c.moraleLossCap, c.moraleLoss * odds), men: Math.min(c.menLossCap, c.menLoss * odds) * u.men });
    }
  }
  for (const r of results) {
    const { u } = r;
    u.fightTicks = u.lastFightTick === t.tick - 1 ? u.fightTicks + 1 : 1;
    u.lastFightTick = t.tick;
    u.men = Math.max(1, u.men - r.men);
    u.morale -= r.morale;
    if (u.morale < c.breakAt) {
      if (u.fightTicks < c.minTicksToBreak) u.morale = c.breakAt;
      else {
        u.fled = true;
        u.fledAt = t.tick;
        u.fledPlace = whereIs(u);
        for (const f of all.get(r.key)!) if (f.side !== u.side && !f.fled) f.routedFoes.push({ id: u.id, type: u.type });
        t.events.push({ tick: t.tick, type: 'fled', unit: u.id, place: u.fledPlace });
      }
    }
  }
  // the fight is over where only one side is left
  for (const [key, us] of all) {
    const left = us.filter((u) => !u.fled);
    if (left.length && left.every((u) => u.side === left[0]!.side)) {
      t.fights.delete(key);
      for (const u of left) {
        u.morale = Math.min(100, u.morale + c.victoryBonus);
        u.wonAt = t.tick;
        u.fightTicks = 0;
      }
    }
  }
  for (const u of alive(t)) {
    if (u.lastFightTick !== t.tick) {
      if (u.fightTicks > 0) { u.wonAt = t.tick; u.fightTicks = 0; }
      if (u.morale < c.recoverUpTo) u.morale = Math.min(c.recoverUpTo, u.morale + c.recoverPerTick);
    }
  }
  return heard;
}

export function updateKeys(t: Truth): void {
  for (const k of KEYS) {
    const there = alive(t).filter((u) => u.to === null && u.at === k);
    if (!there.length || !there.every((u) => u.side === there[0]!.side)) continue;
    const key = t.keys[k]!;
    const holder = there[0]!.side;
    if (key.holder === holder) continue;
    t.events.push({ tick: t.tick, type: 'key', place: k, holder, before: key.holder });
    t.keys[k] = { holder, since: t.tick };
  }
}
/** At dusk a key place with both sides in it belongs to nobody. */
export function keysHeld(t: Truth, side: Side): PlaceId[] {
  return KEYS.filter((k) => t.keys[k]!.holder === side && !alive(t, other(side)).some((u) => u.to === null && u.at === k));
}
