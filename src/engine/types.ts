// Shared types that carry no truth: orders, letters and belief.
import type { UnitType } from './config.ts';
import type { Direction, PlaceId } from './map.ts';

export type Side = 'blue' | 'red'; // blue is the player
export const other = (s: Side): Side => (s === 'blue' ? 'red' : 'blue');
export type OfficerId = 'trautz' | 'lindqvist' | 'pell' | 'orlando' | 'wren' | 'plain';
export type UnitId = string;

export type OrderKind = 'march' | 'hold' | 'attack' | 'support' | 'withdraw';
export interface Task {
  kind: OrderKind;
  target: PlaceId;
}
export type Condition =
  | { type: 'attacked' }
  | { type: 'time'; tick: number }
  | { type: 'enemyAt'; place: PlaceId };
export interface Order extends Task {
  id: string;
  unit: UnitId;
  condition?: { when: Condition; then: Task };
  /** A false order, written to be caught. The own officer recognises and ignores it. */
  decoy?: boolean;
}
export type Route = 'fast' | 'safe';

/** What a commander can do in one turn. */
export interface Command {
  orders: { order: Order; route: Route }[];
  moveHq?: PlaceId;
}

export interface EnemySeen {
  place: PlaceId;
  type: UnitType;
  men: number;
}
/** The content of a letter as far as the map can show it. It is what the officer claims, not what is true. */
export interface Claims {
  place?: PlaceId;
  men?: number;
  state?: 'steady' | 'shaken' | 'wavering' | 'fled';
  fighting?: boolean;
  enemies: EnemySeen[];
  /** places seen to be empty */
  clear: PlaceId[];
  /** neighbouring places that can't be seen into */
  unseen: PlaceId[];
  /** places in view where both sides stand: nobody can say yet whose they are */
  fought: PlaceId[];
  enemyHq?: PlaceId;
  /** enemy regiments that ran from this unit since its last letter */
  routed?: { id: UnitId; type: UnitType }[];
}
/** What the letter is about. It selects the wording, and the wording is the clue. */
export type Topic =
  | 'quiet' | 'sighting' | 'attacked' | 'attacking' | 'losing' | 'winning' | 'won' | 'fled'
  | 'arrived' | 'marching' | 'withdrawing';
export type OrderReply = 'accepted' | 'ignoredWithdraw' | 'obeyedSecondWithdraw' | 'decoy' | 'outdated' | 'tooLate';

export interface Letter {
  id: string;
  side: Side;
  unit: UnitId;
  officer: OfficerId;
  observedAt: number;
  writtenAt: number;
  topic: Topic;
  claims: Claims;
  /** The officer left out the address: a clue that the unit is not where it was told to be. */
  noAddress?: boolean;
  reply?: { orderId: string; answer: OrderReply; kind: OrderKind; target: PlaceId };
  /** counts letters of this officer on this topic, so the wording doesn't repeat */
  nth: number;
}

export type Delivery =
  | { type: 'letter'; tick: number; letter: Letter; own: boolean }
  | { type: 'capturedLetter'; tick: number; letter: Letter; by: UnitId; unitType: UnitType }
  | { type: 'capturedOrder'; tick: number; order: Order; by: UnitId; unitType: UnitType }
  | { type: 'riderBack'; tick: number; rider: number };

export interface UnitBelief {
  id: UnitId;
  officer: OfficerId;
  type: UnitType;
  menAtDawn: number;
  place: PlaceId;
  asOf: number;
  /** when the news reached headquarters */
  heardAt: number;
  men?: number;
  state: 'steady' | 'shaken' | 'wavering' | 'fled';
  fighting: boolean;
  topic?: Topic;
  noAddress?: boolean;
  letterId?: string;
  /** seen with the commander's own eyes */
  byEye?: boolean;
}
export interface Sighting extends EnemySeen {
  asOf: number;
  heardAt: number;
  /** the unit that reported it, 'eye' for headquarters, 'captured' for enemy letters */
  by: UnitId | 'eye' | 'captured';
  letterId?: string;
}
export interface SentOrder {
  order: Order;
  route: Route;
  rider: number | null; // null: given in person at dawn
  sentAt: number;
  /** when it should arrive */
  dueAt: number;
  confirmedAt?: number;
  answer?: OrderReply;
}
export interface RiderBelief {
  id: number;
  out: boolean;
  sentAt?: number;
  dueBack?: number;
  /** the planned way out, for drawing the rider where he should be */
  path?: PlaceId[];
  backPath?: PlaceId[];
  arriveAt?: number;
  orderId?: string;
}
export interface KeyBelief {
  holder: Side | null;
  asOf: number;
}
/** Everything a commander has been told. Contains no truth. */
export interface Belief {
  side: Side;
  now: number;
  hq: PlaceId;
  hqMovingTo?: PlaceId;
  hqThreatened: boolean;
  units: Record<UnitId, UnitBelief>;
  sightings: Sighting[];
  empties: Record<PlaceId, { asOf: number; by: UnitId | 'eye' }>;
  keys: Record<PlaceId, KeyBelief>;
  riders: RiderBelief[];
  sent: SentOrder[];
  letters: { arrivedAt: number; letter: Letter; captured?: boolean; unitType?: UnitType }[];
  capturedOrders: { arrivedAt: number; order: Order; by: UnitId; unitType: UnitType }[];
  guns: { tick: number; dir: Direction }[];
  enemyHq?: { place: PlaceId; asOf: number };
  /** enemy regiments known to have run */
  enemyRouted: Record<UnitId, { type: UnitType; heardAt: number }>;
}

export type Outcome = 'victory' | 'draw' | 'defeat';
export type EndReason = 'dusk' | 'routed' | 'hq';

