// One battle. The truth is private: `view` gives the player's belief, and the recording is
// released only when the battle is over. Same seed and same commands give the same battle.
import { NORMAL, TICKS_PER_TURN, type Balance, type UnitType } from './config.ts';
import {
  applyDelivery, applyEyes, applyGuns, beliefAtDawn, forget, noteSent, riderPath, ridersHome, type EyeSight,
} from './belief.ts';
import { KEYS, NEIGHBOURS, areNeighbours, direction, findPath, isWoods, roadLength, sections, type Direction, type PlaceId } from './map.ts';
import { checkCondition, ownInitiative, receiveOrder, wantsToWrite, writeLetter } from './officers.ts';
import { Rng } from './rng.ts';
import {
  alive, fight, inFight, keysHeld, look, moveUnits, stateOf, unitById, updateKeys, whereIs,
  type Load, type Position, type Truth, type TruthEvent, type TRider, type TUnit,
} from './truth.ts';
import type { Belief, Command, EndReason, OfficerId, OrderReply, Outcome, Side, Task, UnitId } from './types.ts';
import { other } from './types.ts';

/** A commander sees only belief. The random numbers are fresh for each turn and depend only on the seed. */
export type Commander = (belief: Belief, balance: Balance, rng: Rng) => Command;

export interface Snapshot {
  tick: number;
  units: { id: UnitId; at: PlaceId; to: PlaceId | null; done: number; where: PlaceId; men: number; morale: number; state: TUnitState; fighting: boolean; odds: number }[];
  riders: { key: string; side: Side; at: PlaceId; to: PlaceId | null; done: number; kind: 'staff' | 'own' | 'patrol' }[];
  hq: Record<Side, PlaceId>;
  keys: Record<PlaceId, Side | null>;
}
type TUnitState = 'steady' | 'shaken' | 'wavering' | 'fled';
export interface Recording {
  seed: string;
  units: { id: UnitId; side: Side; officer: OfficerId; type: UnitType; menAtDawn: number }[];
  truth: Snapshot[]; // one per tick
  beliefs: Belief[]; // the player's, one per turn, before that turn's orders
  enemyBeliefs: Belief[];
  events: TruthEvent[];
  commands: Command[];
  enemyCommands: Command[];
  outcome: Outcome;
  reason: EndReason;
  finalKeys: Record<Side, PlaceId[]>;
  routed: Record<Side, number>;
}

const PLAYER_STARTS: PlaceId[][] = [
  ['chapel', 'millwood', 'tollhouse', 'sheepfold', 'brickworks'],
  ['orchard', 'mill', 'tollhouse', 'sheepfold', 'foxcovert'],
  ['chapel', 'orchard', 'millwood', 'brickworks', 'ridge'],
];
const ENEMY_STARTS: PlaceId[][] = [
  ['gallows', 'crowwood', 'fairground', 'cabbage', 'glassworks'],
  ['deerpark', 'abbey', 'fairground', 'cabbage', 'hangman'],
  ['gallows', 'deerpark', 'crowwood', 'glassworks', 'barrow'],
  ['gallows', 'deerpark', 'abbey', 'crowwood', 'fairground'],
  ['fairground', 'cabbage', 'hangman', 'glassworks', 'abbey'],
  ['deerpark', 'fairground', 'crowwood', 'cabbage', 'gallows'],
];
/** A fixed line-up instead of a dealt one, for the guided first battle. */
export interface Cast { side: Side; officer: OfficerId; type: UnitType; men: number; at: PlaceId }
const TYPES: UnitType[] = ['infantry', 'infantry', 'cavalry', 'cavalry', 'artillery'];
export const PHASE1_OFFICERS: OfficerId[] = ['trautz', 'lindqvist', 'pell', 'orlando', 'wren'];

const fledCount = (t: Truth, side: Side): number => t.units.filter((u) => u.side === side && u.fled).length;

const truths = new WeakMap<Battle, Truth>();
/** Only for the all-seeing computer player and for tests. The interface must not import this. */
export const truthForSimulation = (b: Battle): Truth => truths.get(b)!;

export class Battle {
  readonly seed: string;
  readonly balance: Balance;
  readonly commands: Command[] = [];
  #truth: Truth;
  #belief: Record<Side, Belief>;
  #rng: { capture: Rng; combat: Rng; officer: Rng };
  #enemy: Commander;
  #enemyCommands: Command[] = [];
  #history: Snapshot[] = [];
  #beliefs: Belief[] = [];
  #enemyBeliefs: Belief[] = [];
  #result: { outcome: Outcome; reason: EndReason } | null = null;
  #riderCount = 0;
  #guns: Record<Side, Set<Direction>> = { blue: new Set(), red: new Set() };

  constructor(seed: string, enemy: Commander, balance: Balance = NORMAL, cast?: Cast[]) {
    this.seed = seed;
    this.balance = balance;
    this.#enemy = enemy;
    this.#rng = { capture: new Rng(seed + '/capture'), combat: new Rng(seed + '/combat'), officer: new Rng(seed + '/officer') };
    const rng = new Rng(seed + '/setup');
    const officers = rng.shuffle(PHASE1_OFFICERS);
    const units: TUnit[] = [];
    const add = (id: UnitId, side: Side, officer: OfficerId, type: UnitType, men: number, at: PlaceId): void => {
      units.push({
        id, side, officer, type, menAtDawn: men, men, morale: 90, at, to: null, done: 0, task: { kind: 'hold', target: at },
        orderedAt: -1, heldTicks: 6, fightTicks: 0, opened: false, odds: 1, lastFightTick: -9, wonAt: -99, fled: false,
        ownRiderHome: true, withdrawalsIgnored: 0, onOwnAccount: false, told: new Set(), topicCount: {}, letters: 0, arrivedAt: 0, routedFoes: [],
      });
    };
    if (cast) for (const c of cast) add(`${c.side === 'blue' ? 'b' : 'r'}${units.filter((u) => u.side === c.side).length + 1}`, c.side, c.officer, c.type, c.men, c.at);
    else for (const side of ['blue', 'red'] as const) {
      const places = rng.pick(side === 'blue' ? PLAYER_STARTS : ENEMY_STARTS);
      const types = rng.shuffle(TYPES);
      const factors = types.map(() => rng.range(1 - balance.menSpread, 1 + balance.menSpread));
      const worth = (f: number[]): number => f.reduce((s, x, i) => s + x * balance.men[types[i]!] * balance.worth[types[i]!], 0);
      const level = worth(types.map(() => 1)) / worth(factors);
      types.forEach((type, i) => {
        const officer = side === 'blue' && !balance.plainOfficers?.includes(officers[i]!) ? officers[i]! : 'plain';
        add(`${side === 'blue' ? 'b' : 'r'}${i + 1}`, side, officer, type, Math.round(balance.men[type] * factors[i]! * level), places[i]!);
      });
    }
    const keys = Object.fromEntries(KEYS.map((k) => [k, { holder: k === 'mill' ? ('blue' as Side) : k === 'abbey' ? ('red' as Side) : null, since: 0 }]));
    const hq = (at: PlaceId) => ({ at, to: null, done: 0, path: [], enemyTicks: 0 });
    this.#truth = { tick: 0, units, riders: [], hq: { blue: hq('priory'), red: hq('manor') }, keys, events: [], fights: new Map() };
    truths.set(this, this.#truth);
    const holders = Object.fromEntries(KEYS.map((k) => [k, keys[k]!.holder]));
    const dawn = (side: Side): Belief => beliefAtDawn(
      side,
      units.filter((u) => u.side === side).map((u) => ({ id: u.id, officer: u.officer, type: u.type, men: u.men, place: u.at })),
      this.#truth.hq[side].at, holders, side === 'blue' ? balance.riders : balance.enemyRiders,
    );
    this.#belief = { blue: dawn('blue'), red: dawn('red') };
    this.#pickets(rng);
    this.#senses();
    this.#snapshot();
  }

  /** Each officer's pickets looked around before dawn. Some enemy units have moved since. */
  #pickets(rng: Rng): void {
    const t = this.#truth, d = this.balance.dawn;
    const earlier: Truth = {
      ...t, tick: -d.ticksAgo,
      units: t.units.map((u) => {
        const near = NEIGHBOURS[u.at]!.map((n) => n.to).filter((p) => !KEYS.includes(p));
        return { ...u, at: rng.chance(d.movedSince) ? rng.pick(near) : u.at, wonAt: -999, arrivedAt: -999 };
      }),
    };
    for (const u of t.units) {
      const then = { ...earlier.units.find((x) => x.id === u.id)!, at: u.at };
      const letter = writeLetter(earlier, this.balance, then, this.#rng.officer, undefined, d.sight);
      u.letters = then.letters;
      applyDelivery(this.#belief[u.side], { type: 'letter', tick: 0, letter, own: true });
      for (const e of look(earlier, u.side, u.at, d.sight).enemies) if (unitById(t, e.id).at === e.place) u.told.add(`seen:${e.id}:${e.place}`);
    }
  }

  /** What the player knows. A copy, so that nobody can change the original. */
  get view(): Belief {
    return structuredClone(this.#belief.blue);
  }
  get turn(): number {
    return this.commands.length;
  }
  get over(): boolean {
    return this.#result !== null;
  }
  get result(): { outcome: Outcome; reason: EndReason } | null {
    return this.#result;
  }

  /** Carries out the player's command and lets half an hour pass. */
  advance(command: Command): void {
    if (this.#result) throw new Error('the battle is over');
    this.#beliefs.push(this.view);
    this.#enemyBeliefs.push(structuredClone(this.#belief.red));
    const answer = this.#enemy(structuredClone(this.#belief.red), this.balance, new Rng(`${this.seed}/enemy/${this.turn}`));
    this.commands.push(structuredClone(command));
    this.#enemyCommands.push(answer);
    this.#send('blue', command);
    this.#send('red', answer);
    for (let i = 0; i < TICKS_PER_TURN && !this.#result; i++) this.#tick();
    for (const side of ['blue', 'red'] as const) {
      const b = this.#belief[side];
      b.now = this.#truth.tick;
      applyGuns(b, b.now, [...this.#guns[side]]);
      this.#guns[side].clear();
      forget(b, this.balance.mapMemory);
    }
    this.#senses();
  }

  recording(): Recording {
    if (!this.#result) throw new Error('the truth stays secret until the battle is over');
    const t = this.#truth;
    return structuredClone({
      seed: this.seed,
      units: t.units.map(({ id, side, officer, type, menAtDawn }) => ({ id, side, officer, type, menAtDawn })),
      truth: this.#history, beliefs: [...this.#beliefs, this.#belief.blue], enemyBeliefs: [...this.#enemyBeliefs, this.#belief.red],
      events: t.events, commands: this.commands, enemyCommands: this.#enemyCommands,
      outcome: this.#result.outcome, reason: this.#result.reason,
      finalKeys: { blue: keysHeld(t, 'blue'), red: keysHeld(t, 'red') },
      routed: { blue: fledCount(t, 'blue'), red: fledCount(t, 'red') },
    });
  }

  #send(side: Side, command: Command): void {
    const t = this.#truth, b = this.#belief[side];
    for (const { order, route } of command.orders) {
      const u = t.units.find((x) => x.id === order.unit && x.side === side);
      if (!u) continue;
      if (t.tick === 0) {
        // at dawn the officers are still at breakfast with their commander
        if (order.decoy) continue;
        const answer = receiveOrder(u, order, 0, (task) => this.#assign(u, task));
        noteSent(b, order, route, null);
        if (answer === 'ignoredWithdraw') b.sent[b.sent.length - 1]!.answer = answer;
        continue;
      }
      const rider = ridersHome(b)[0];
      if (rider === undefined) continue;
      const path = riderPath(b, b.hq, b.units[u.id]!.place, route);
      noteSent(b, order, route, rider);
      t.riders.push({
        key: `${side}${this.#riderCount++}`, side, number: rider, heading: 'unit', unit: u.id, path: path.slice(1), at: path[0]!, to: null, done: 0,
        load: { order, orderSentAt: t.tick }, safe: route === 'safe',
      });
    }
    if (command.moveHq && command.moveHq !== t.hq[side].at) {
      const hq = t.hq[side];
      hq.path = findPath(hq.to ?? hq.at, command.moveHq).slice(1);
      b.hqMovingTo = command.moveHq;
    }
  }

  #assign(u: TUnit, task: Task): void {
    u.task = { ...task };
  }

  #tick(): void {
    const t = this.#truth, b = this.balance;
    t.tick++;
    this.#moveRiders();
    this.#moveHq();
    for (const u of alive(t)) {
      const idea = ownInitiative(t, b, u);
      if (!idea) continue;
      t.events.push({ tick: t.tick, type: 'ownAccount', unit: u.id, from: whereIs(u), to: idea.target });
      u.onOwnAccount = true;
      this.#assign(u, idea);
    }
    moveUnits(t, b);
    for (const p of fight(t, b, this.#rng.combat)) {
      for (const side of ['blue', 'red'] as const) this.#guns[side].add(direction(whereIs(t.hq[side]), p));
    }
    for (const u of alive(t)) {
      const why = checkCondition(t, b, u);
      if (!why) continue;
      const then = u.condition!.then;
      delete u.condition;
      if (u.officer === 'orlando' && then.kind === 'withdraw' && u.withdrawalsIgnored++ === 0) continue;
      this.#assign(u, then);
      t.events.push({ tick: t.tick, type: 'condition', unit: u.id, order: then, when: why });
    }
    updateKeys(t);
    for (const u of t.units) {
      if (u.fled && u.fledAt !== t.tick) continue;
      if (!wantsToWrite(t, b, u) || !u.ownRiderHome) continue;
      const letter = writeLetter(t, b, u, this.#rng.officer);
      const from = u.fled ? u.fledPlace! : whereIs(u);
      u.ownRiderHome = false;
      t.riders.push({
        key: `${u.side}${this.#riderCount++}`, side: u.side, number: null, ownerUnit: u.id, heading: 'hq', at: from, to: null, done: 0,
        path: [], load: { letter }, safe: true, ...(letter.writtenAt > t.tick ? { waitUntil: letter.writtenAt } : {}),
      });
    }
    this.#checkEnd();
    this.#snapshot();
  }

  #moveHq(): void {
    const t = this.#truth;
    for (const side of ['blue', 'red'] as const) {
      const hq = t.hq[side];
      const foe = alive(t, other(side)).some((u) => u.to === null && u.at === hq.at);
      const guard = alive(t, side).some((u) => u.to === null && u.at === hq.at);
      hq.enemyTicks = foe && !guard && hq.to === null && hq.path.length === 0 ? hq.enemyTicks + 1 : 0;
      if (side === 'red' && foe && !guard && !hq.path.length && hq.to === null) {
        // the enemy headquarters can't be taken, it moves out of the way
        const safe = ['fairground', 'glassworks', 'deerpark', 'manor'].filter((p) => p !== hq.at && !alive(t, 'blue').some((u) => whereIs(u) === p));
        if (safe[0]) hq.path = findPath(hq.at, safe[0]).slice(1);
      }
      if (hq.to === null) hq.to = hq.path.shift() ?? null;
      if (hq.to === null) continue;
      hq.done += this.balance.speed.hq;
      if (hq.done >= roadLength(hq.at, hq.to) * 100) {
        hq.at = hq.to;
        hq.to = null;
        hq.done = 0;
      }
      const belief = this.#belief[side];
      belief.hq = whereIs(hq);
      if (hq.to === null && !hq.path.length) delete belief.hqMovingTo;
    }
  }

  // --- riders -------------------------------------------------------------------------------

  #moveRiders(): void {
    const t = this.#truth;
    for (const r of [...t.riders]) {
      if (r.waitUntil !== undefined) {
        // the officer is counting a second time; the rider stays with the unit
        const host = unitById(t, r.ownerUnit ?? r.unit!);
        r.at = host.fled ? host.fledPlace! : whereIs(host);
        if (t.tick < r.waitUntil) continue;
        delete r.waitUntil;
        this.#route(r);
      }
      if (!r.path.length && r.to === null && !this.#arrived(r)) this.#route(r);
      if (r.to === null) r.to = r.path.shift() ?? null;
      if (r.to !== null) {
        r.done += this.balance.speed.rider;
        if (r.done >= roadLength(r.at, r.to) * 100) {
          r.at = r.to;
          r.to = null;
          r.done = 0;
        }
      }
      if (this.#caught(r)) continue;
      if (this.#arrived(r)) this.#deliver(r);
    }
  }

  #destination(r: TRider): PlaceId {
    const t = this.#truth;
    if (r.heading === 'hq') return whereIs(t.hq[r.side]);
    const u = unitById(t, r.unit!);
    return u.fled ? u.fledPlace! : (u.to ?? u.at);
  }
  #route(r: TRider): void {
    const enemy = new Set(this.#belief[r.side].sightings.map((s) => s.place));
    const to = this.#destination(r);
    r.path = (r.safe ? findPath(r.at, to, (p) => (isWoods(p) ? 9 : 0) + (enemy.has(p) ? 9 : 0)) : findPath(r.at, to)).slice(1);
  }
  #arrived(r: TRider): boolean {
    if (r.to !== null) return false;
    const t = this.#truth;
    if (r.heading === 'hq') return r.at === t.hq[r.side].at || r.at === t.hq[r.side].to;
    const u = unitById(t, r.unit!);
    return u.fled ? r.at === u.fledPlace : r.at === u.at || r.at === u.to;
  }

  #riskOf(r: TRider): { perTick: number; by: TUnit; woods: boolean } | null {
    const t = this.#truth, b = this.balance;
    const spots = r.to ? [r.at, r.to] : [r.at];
    let near: TUnit | undefined, d = 99;
    for (const e of alive(t, other(r.side))) {
      const de = Math.min(...spots.map((p) => sections(p, whereIs(e))));
      if (de < d) { d = de; near = e; }
    }
    if (!near) return null;
    const woods = spots.some(isWoods);
    const friend = alive(t, r.side).some((f) => spots.includes(whereIs(f)));
    if (r.to === null && whereIs(near) === r.at && !friend) return { perTick: b.lossAtEnemyPlace, by: near, woods };
    const factor = b.riskByDistance[d];
    if (factor === undefined) return null;
    const perTurn = Math.min(0.95, b.woodsLossPerTurn * factor * (woods ? 1 : b.openRoadShare) * (friend ? 0.4 : 1));
    return { perTick: 1 - (1 - perTurn) ** (1 / TICKS_PER_TURN), by: near, woods };
  }
  #caught(r: TRider): boolean {
    const t = this.#truth;
    const risk = this.#riskOf(r);
    if (!risk || !this.#rng.capture.chance(risk.perTick)) return false;
    t.riders.splice(t.riders.indexOf(r), 1);
    const { order, letter, orderSentAt } = r.load;
    t.events.push({
      tick: t.tick, type: 'riderCaught', side: r.side, place: whereIs(r), by: risk.by.id, woods: risk.woods,
      ...(order ? { order, orderSentAt } : {}), ...(letter ? { letterFrom: letter.unit } : {}),
    });
    const load: Load = {};
    if (order) load.capturedOrder = { order, by: risk.by.id, unitType: unitById(t, order.unit).type };
    if (letter) load.capturedLetter = { letter, by: risk.by.id, unitType: unitById(t, letter.unit).type };
    if (order || letter) {
      t.riders.push({ key: `${risk.by.side}${this.#riderCount++}`, side: risk.by.side, number: null, heading: 'hq', at: whereIs(risk.by), to: null, done: 0, path: [], load, safe: true });
    }
    return true;
  }

  #deliver(r: TRider): void {
    const t = this.#truth, b = this.#belief[r.side], tick = t.tick;
    if (r.heading === 'hq') {
      const { letter, capturedOrder, capturedLetter } = r.load;
      if (letter) applyDelivery(b, { type: 'letter', tick, letter, own: r.number === null });
      if (capturedOrder) applyDelivery(b, { type: 'capturedOrder', tick, ...capturedOrder });
      if (capturedLetter) applyDelivery(b, { type: 'capturedLetter', tick, ...capturedLetter });
      if (capturedOrder || capturedLetter) t.events.push({ tick, type: 'capturedRead', side: r.side, ...(capturedOrder ? { order: capturedOrder.order } : {}) });
      if (r.number !== null) applyDelivery(b, { type: 'riderBack', tick, rider: r.number });
      const home = r.ownerUnit ? unitById(t, r.ownerUnit) : null;
      if (home && !home.fled) {
        r.heading = 'unit';
        r.unit = home.id;
        r.load = {};
        r.path = [];
      } else t.riders.splice(t.riders.indexOf(r), 1);
      return;
    }
    const u = unitById(t, r.unit!);
    if (r.ownerUnit) {
      u.ownRiderHome = true;
      t.riders.splice(t.riders.indexOf(r), 1);
      return;
    }
    const order = r.load.order!;
    const answer: OrderReply = receiveOrder(u, order, r.load.orderSentAt!, (task) => this.#assign(u, task));
    t.events.push({ tick, type: 'orderArrived', order, sentAt: r.load.orderSentAt!, answer });
    const letter = writeLetter(t, this.balance, u, this.#rng.officer, { order, answer });
    r.load = { letter };
    r.heading = 'hq';
    r.path = [];
    if (letter.writtenAt > tick) r.waitUntil = letter.writtenAt;
  }

  // --- senses, end, recording ----------------------------------------------------------------

  #senses(): void {
    const t = this.#truth;
    for (const side of ['blue', 'red'] as const) {
      const at = whereIs(t.hq[side]);
      const v = look(t, side, at);
      const eyes: EyeSight = {
        tick: t.tick,
        places: v.visible,
        own: t.units.filter((u) => u.side === side && v.visible.includes(u.fled ? u.fledPlace! : whereIs(u)) && (!u.fled || u.fledAt! > t.tick - TICKS_PER_TURN))
          .map((u) => ({ id: u.id, place: u.fled ? u.fledPlace! : whereIs(u), men: Math.round(u.men), state: stateOf(u), fighting: inFight(t, u) })),
        enemies: v.enemies.map(({ place, type, men }) => ({ place, type, men })),
        ...(v.enemyHq ? { enemyHq: v.enemyHq } : {}),
        threatened: v.enemies.some((e) => e.place === at || areNeighbours(e.place, at)),
      };
      applyEyes(this.#belief[side], eyes);
    }
  }

  #checkEnd(): void {
    const t = this.#truth, b = this.balance;
    const routed = { blue: fledCount(t, 'blue'), red: fledCount(t, 'red') };
    const lost = { blue: routed.blue >= b.routedUnitsToLose, red: routed.red >= b.routedUnitsToLose };
    if (t.hq.blue.enemyTicks >= b.hqCaptureTicks) {
      t.events.push({ tick: t.tick, type: 'hqLost', side: 'blue' });
      this.#result = { outcome: 'defeat', reason: 'hq' };
    } else if (lost.blue || lost.red) {
      this.#result = { outcome: lost.blue && lost.red ? 'draw' : lost.red ? 'victory' : 'defeat', reason: 'routed' };
    } else if (t.tick >= b.turns * TICKS_PER_TURN) {
      const blue = keysHeld(t, 'blue').length, red = keysHeld(t, 'red').length;
      this.#result = { outcome: blue >= b.keysToWin ? 'victory' : red >= b.keysToWin ? 'defeat' : 'draw', reason: 'dusk' };
    }
  }

  #snapshot(): void {
    const t = this.#truth;
    const pos = (p: Position) => ({ at: p.at, to: p.to, done: p.done });
    this.#history.push({
      tick: t.tick,
      units: t.units.map((u) => ({ id: u.id, ...pos(u), where: u.fled ? u.fledPlace! : whereIs(u), men: Math.round(u.men), morale: Math.round(u.morale), state: stateOf(u), fighting: !u.fled && inFight(t, u), odds: u.odds })),
      riders: t.riders.map((r) => ({ key: r.key, side: r.side, ...pos(r), kind: r.number !== null ? 'staff' as const : r.ownerUnit ? 'own' as const : 'patrol' as const })),
      hq: { blue: whereIs(t.hq.blue), red: whereIs(t.hq.red) },
      keys: Object.fromEntries(KEYS.map((k) => [k, t.keys[k]!.holder])),
    });
  }
}
