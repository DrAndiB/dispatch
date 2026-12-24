// The officers: what they notice, what they write and when they act on their own.
import { matchup, type Balance } from './config.ts';
import { KEYS, NEIGHBOURS, PLACE, distance, isWoods, sections, type PlaceId } from './map.ts';
import type { Rng } from './rng.ts';
import { alive, goalOf, inFight, look, stateOf, strength, whereIs, type TUnit, type Truth, type View } from './truth.ts';
import type { Claims, Letter, Order, OrderReply, Task, Topic } from './types.ts';

/** What the letter is really about, before character comes into it. */
export function topicOf(t: Truth, u: TUnit, v: View): Topic {
  if (u.fled) return 'fled';
  if (u.lastFightTick >= t.tick - 1 && u.fightTicks > 0) {
    if (u.odds > 1.2 && u.fightTicks > 3) return 'losing';
    if (u.odds < 0.8 && u.fightTicks > 3) return 'winning';
    return u.opened ? 'attacking' : 'attacked';
  }
  if (t.tick - u.wonAt <= 6) return 'won';
  if (u.to !== null) return u.task.kind === 'withdraw' ? 'withdrawing' : 'marching';
  if (v.enemies.length) return 'sighting';
  if (t.tick - u.arrivedAt <= 6 && u.arrivedAt > 0) return 'arrived';
  return 'quiet';
}

const BAD: Topic[] = ['attacked', 'losing', 'fled', 'withdrawing'];
const round = (n: number, to: number): number => Math.max(to, Math.round(n / to) * to);

/** Fairness rule 1: only the officer's character may turn the observation into something else. */
export function writeLetter(t: Truth, b: Balance, u: TUnit, rng: Rng, reply?: { order: Order; answer: OrderReply }, range = b.sight[u.type]): Letter {
  const place = u.fled ? u.fledPlace! : whereIs(u);
  const v = look(t, u.side, place, range);
  const topic = topicOf(t, u, v);
  const claims: Claims = {
    place,
    men: Math.round(u.men),
    state: stateOf(u),
    fighting: !u.fled && u.lastFightTick >= t.tick - 1 && u.fightTicks > 0,
    enemies: v.enemies.map(({ place: p, type, men }) => ({ place: p, type, men })),
    clear: v.visible.filter((p) => !v.enemies.some((e) => e.place === p)),
    unseen: v.unseen,
    fought: v.fought,
    ...(v.enemyHq ? { enemyHq: v.enemyHq } : {}),
    ...(u.routedFoes.length ? { routed: u.routedFoes } : {}),
  };
  u.routedFoes = [];
  let noAddress = false;
  switch (u.officer) {
    case 'trautz':
      claims.enemies = claims.enemies.map((e) => ({ ...e, men: round(e.men * rng.range(b.officers.trautzMin, b.officers.trautzMax), 50) }));
      break;
    case 'lindqvist':
      break; // exact; the delay is in the sending
    case 'pell':
      claims.enemies = claims.enemies.map((e) => ({ ...e, men: round(e.men, 50) }));
      if (BAD.includes(topic)) {
        claims.enemies = [];
        claims.fought = [];
        claims.state = 'steady';
        claims.fighting = false;
      }
      if (u.men < u.menAtDawn * (1 - b.officers.pellLossesHidden)) delete claims.men;
      break;
    case 'wren':
      claims.enemies = claims.enemies.map((e) => ({ ...e, men: round(e.men, 20) }));
      if (u.onOwnAccount) {
        noAddress = true;
        delete claims.place;
      }
      break;
    default:
      claims.enemies = claims.enemies.map((e) => ({ ...e, men: round(e.men, 10) }));
  }
  const nth = u.topicCount[topic] ?? 0;
  u.topicCount[topic] = nth + 1;
  return {
    id: `${u.id}:${u.letters++}`,
    side: u.side,
    unit: u.id,
    officer: u.officer,
    observedAt: t.tick,
    writtenAt: t.tick + (u.officer === 'lindqvist' ? b.officers.lindqvistDelay : 0),
    topic,
    claims,
    nth,
    ...(noAddress ? { noAddress } : {}),
    ...(reply ? { reply: { orderId: reply.order.id, answer: reply.answer, kind: reply.order.kind, target: reply.order.target } } : {}),
  };
}

/** Does something just now deserve the officer's own rider? Marks it as told either way. */
export function wantsToWrite(t: Truth, b: Balance, u: TUnit): boolean {
  const v = look(t, u.side, whereIs(u), b.sight[u.type]);
  const news: string[] = [];
  const add = (key: string, matters: boolean): void => {
    if (!u.told.has(key)) {
      if (matters) news.push(key);
      u.told.add(key);
    }
  };
  const pell = u.officer === 'pell';
  const fighting = inFight(t, u);
  if (u.fled) add('fled', !pell);
  if (fighting) {
    add(`fight:${t.tick - u.fightTicks}`, !pell);
    // Pell says nothing, and Orlando sees no reason to mention it
    if (u.odds > 1.15 && u.morale < b.officers.alarmAt) add(`losing:${t.tick - u.fightTicks}`, !pell && u.officer !== 'orlando');
  }
  else {
    if (t.tick === u.wonAt) add(`won:${t.tick}`, true);
    if (u.to === null && KEYS.includes(u.at) && t.keys[u.at]!.since === t.tick) add(`key:${u.at}:${t.tick}`, true);
    for (const e of v.enemies) add(`seen:${e.id}:${e.place}`, u.officer === 'trautz' || !pell && u.officer !== 'orlando');
    if (pell && u.arrivedAt === t.tick) add(`arrived:${t.tick}`, true);
  }
  return news.length > 0;
}

/** An order reaches the officer. Orlando declines the first order to withdraw. */
export function receiveOrder(u: TUnit, order: Order, sentAt: number, firstTask: (task: Task) => void): OrderReply {
  if (order.decoy) return 'decoy';
  if (u.fled) return 'tooLate';
  if (sentAt < u.orderedAt) return 'outdated';
  if (u.officer === 'orlando' && order.kind === 'withdraw' && u.withdrawalsIgnored === 0) {
    u.withdrawalsIgnored++;
    return 'ignoredWithdraw';
  }
  const second = u.officer === 'orlando' && order.kind === 'withdraw';
  u.orderedAt = sentAt;
  u.condition = order.condition;
  u.onOwnAccount = false;
  firstTask({ kind: order.kind, target: order.target });
  return second ? 'obeyedSecondWithdraw' : 'accepted';
}

/** Conditions are checked by the officer on the spot, with the officer's own eyes. */
export function checkCondition(t: Truth, b: Balance, u: TUnit): string | null {
  const c = u.condition;
  if (!c || u.fled) return null;
  const { when } = c;
  if (when.type === 'attacked' && inFight(t, u) && !u.opened) return 'attacked';
  if (when.type === 'time' && t.tick >= when.tick) return 'time';
  if (when.type === 'enemyAt' && look(t, u.side, whereIs(u), b.sight[u.type]).enemies.some((e) => e.place === when.place)) return 'enemyAt';
  return null;
}

/** Wren acts without orders. Returns the new task, if any. */
export function ownInitiative(t: Truth, b: Balance, u: TUnit): Task | null {
  if (u.officer !== 'wren' || u.fled || u.to !== null) return null;
  const here = u.at;
  if (inFight(t, u)) {
    if (u.fightTicks < 4 || u.odds < 1.7 || u.task.kind === 'withdraw') return null;
    const v = look(t, u.side, here);
    const way = NEIGHBOURS[here]!.map((n) => n.to).filter((p) => !v.enemies.some((e) => e.place === p) && !isWoods(p));
    const home = t.hq[u.side].at;
    way.sort((p, q) => distance(p, home) - distance(q, home));
    return way[0] ? { kind: 'withdraw', target: way[0] } : null;
  }
  if (goalOf(t, u) !== here || t.tick % 3 !== 0 || u.morale < 55) return null;
  const guarding = KEYS.includes(here);
  const v = look(t, u.side, here);
  const own = (p: PlaceId): number => strength(b, u.type, u.men) * (0.5 + u.morale / 200) *
    avg(v.enemies.filter((e) => e.place === p).map((e) => matchup(u.type, e.type, PLACE[p]!.terrain)));
  const friends = alive(t, u.side).filter((f) => f !== u);
  for (const n of NEIGHBOURS[here]!) {
    const p = n.to;
    const foes = v.enemies.filter((e) => e.place === p);
    const theirs = foes.reduce((s, e) => s + strength(b, e.type, e.men), 0);
    const helped = friends.filter((f) => f.at === p && !f.to && inFight(t, f)).reduce((s, f) => s + strength(b, f.type, f.men) * (0.5 + f.morale / 200), 0);
    if (foes.length && own(p) + helped > theirs * b.officers.wrenOdds) return { kind: 'attack', target: p };
    if (guarding) continue;
    if (!foes.length && KEYS.includes(p) && t.keys[p]!.holder !== u.side && v.visible.includes(p)) return { kind: 'march', target: p };
  }
  // guns not far off and nobody has said anything: Wren goes to see
  if (guarding || v.enemies.length) return null;
  const fightNearby = friends.filter((f) => f.to === null && inFight(t, f) && sections(here, f.at) <= b.officers.wrenHears && f.odds > 0.8)
    .sort((x, y) => sections(here, x.at) - sections(here, y.at))[0];
  return fightNearby ? { kind: 'support', target: fightNearby.at } : null;
}
const avg = (xs: number[]): number => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : 1);
