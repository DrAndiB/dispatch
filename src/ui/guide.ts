// The guided first battle and the one-time tips. The battle runs under the real rules; only the line-up,
// the length of the day and the enemy's plan are fixed, so every step knows what will have happened.
import { Battle, type Cast, type Commander } from '../engine/battle.ts';
import { isOverdue } from '../engine/belief.ts';
import { NORMAL, type Balance } from '../engine/config.ts';
import { KEYS, type PlaceId } from '../engine/map.ts';
import type { Belief } from '../engine/types.ts';
import type { Mode } from './panels.ts';

const DAY: Balance = { ...NORMAL, turns: 11, dawn: { ...NORMAL.dawn, movedSince: 0 } };
const CAST: Cast[] = [
  { side: 'blue', officer: 'trautz', type: 'infantry', men: 640, at: 'chapel' },
  { side: 'blue', officer: 'pell', type: 'infantry', men: 520, at: 'millwood' },
  { side: 'blue', officer: 'lindqvist', type: 'cavalry', men: 480, at: 'mill' },
  { side: 'red', officer: 'plain', type: 'infantry', men: 612, at: 'barrow' },
  { side: 'red', officer: 'plain', type: 'cavalry', men: 420, at: 'crowwood' },
  { side: 'red', officer: 'plain', type: 'infantry', men: 580, at: 'manor' },
];
/** The cavalry hides in Crow Wood and attacks whoever takes the bridge. The others stay where they are. */
const enemy: Commander = (b) => ({
  orders: b.now > 0 ? [] : [{
    order: { id: 'red-guide', unit: 'r2', kind: 'hold', target: 'crowwood', condition: { when: { type: 'enemyAt', place: 'bridge' }, then: { kind: 'attack', target: 'bridge' } } },
    route: 'safe',
  }],
});
export const guideBattle = (): Battle => new Battle('guide', enemy, DAY, CAST);

export interface Step {
  id: string;
  /** what to tap: a place on the map or a button; without either the step has its own "Next" */
  place?: PlaceId;
  tap?: string;
  marks?: PlaceId[];
  /** the riders are not shown before they are explained */
  riders?: boolean;
}
export const STEPS: Step[] = [
  { id: 'map', marks: KEYS },
  { id: 'open', tap: '[data-do="archive"]' },
  { id: 'trautz', tap: '[data-do="nextLetter"]' },
  { id: 'pell', tap: '[data-do="nextLetter"]' },
  { id: 'lindqvist', tap: '[data-do="nextLetter"]' },
  { id: 'pickPell', place: 'millwood' },
  { id: 'toBridge', place: 'bridge' },
  { id: 'giveDawn', tap: '[data-do="give"]' },
  { id: 'begin', tap: '[data-do="go"]' },
  { id: 'quiet', tap: '[data-do="wait"]' },
  { id: 'guns', tap: '[data-do="wait"]' },
  { id: 'oldLetter', tap: '[data-do="nextLetter"]' },
  { id: 'pickLindqvist', place: 'mill' },
  { id: 'toBridgeAgain', place: 'bridge' },
  { id: 'attack', tap: '[data-do="verb"][data-k="attack"][data-slot="main"]' },
  { id: 'rider', tap: '[data-do="give"]', riders: true },
  { id: 'send', tap: '[data-do="go"]', riders: true },
  { id: 'wait', tap: '[data-do="wait"]', riders: true },
  { id: 'confirmed', tap: '[data-do="nextLetter"]', riders: true },
  { id: 'waitAgain', tap: '[data-do="wait"]', riders: true },
  { id: 'arrived', tap: '[data-do="nextLetter"]', riders: true },
  { id: 'waitLast', tap: '[data-do="wait"]', riders: true },
  { id: 'charming', tap: '[data-do="nextLetter"]', riders: true },
  { id: 'lastTurn', tap: '[data-do="go"]', riders: true },
  { id: 'truth' },
  { id: 'hidden', tap: '[data-gap="fightHidden"][data-unit="b2"]' },
  { id: 'end' },
];

export type Tip = 'hq' | 'captured' | 'conditions' | 'decoy' | 'fled' | 'overdue';
/** Whatever the lesson leaves out is explained once, at the moment it matters. */
export function tipFor(v: Belief, mode: Mode, seen: (tip: Tip) => boolean): Tip | null {
  const captured = (id: string): boolean => v.capturedOrders.some((c) => c.order.id === id) || v.letters.some((l) => l.captured && l.letter.id === id);
  const due: Record<Tip, boolean> = {
    hq: mode.type === 'hq',
    captured: mode.type === 'letters' && captured(mode.ids[mode.i]!),
    conditions: mode.type === 'order' && mode.target !== undefined,
    decoy: mode.type === 'order' && mode.target !== undefined && v.now > 0 && seen('conditions') && seen('overdue'),
    fled: mode.type === 'idle' && Object.values(v.units).some((u) => u.state === 'fled'),
    overdue: mode.type === 'idle' && v.riders.some((r) => isOverdue(v, r.id)),
  };
  return (Object.keys(due) as Tip[]).find((t) => due[t] && !seen(t)) ?? null;
}
