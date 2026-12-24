// The battle in progress: saved after every tap as seed plus commands, so it can be rebuilt exactly.
import { Battle, type Recording } from '../engine/battle.ts';
import { NORMAL, TICKS_PER_TURN } from '../engine/config.ts';
import { quill } from '../engine/quill.ts';
import { topGaps } from '../engine/replay.ts';
import type { Belief, Command, Order, Route } from '../engine/types.ts';
import { guideBattle } from './guide.ts';

/** Raise this whenever rules or balancing change: older saves and logs can't be replayed with the new rules. */
export const RULES_VERSION = 1;
const SAVE = 'dispatch.save', GUIDE = 'dispatch.guide', LOG = 'dispatch.log', SEEN = 'dispatch.seen';

interface Save {
  rules: number;
  seed: string;
  commands: Command[];
  draft: Command;
  unread: string[];
  seconds: number;
  /** what was open on the screen, so that an interrupted order is not lost */
  screen?: unknown;
  /** step of the guided first battle */
  step?: number;
}
export interface LogEntry {
  rules: number;
  seed: string;
  day: string;
  outcome: string;
  reason: string;
  turns: number;
  minutes: number;
  orders: number;
  conditions: number;
  decoys: number;
  gaps: string[];
  commands: Command[];
}
const read = <T>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; }
};
const write = (key: string, value: unknown): void => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: the game goes on without saving */ }
};

export class Session {
  readonly battle: Battle;
  draft: Command = { orders: [] };
  /** letters that have arrived but were not opened yet */
  unread: string[] = [];
  seconds = 0;
  screen: unknown = null;
  step = 0;
  readonly guided: boolean;
  #view: Belief;

  private constructor(seed: string | null) {
    this.guided = seed === null;
    this.battle = seed === null ? guideBattle() : new Battle(seed, quill, NORMAL);
    this.#view = this.battle.view;
  }
  /** The guided battle has its own place in the memory, so it never overwrites a real one. */
  static start(guided = false): Session {
    const s = new Session(guided ? null : `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`);
    s.unread = s.view.letters.map((l) => l.letter.id);
    s.save();
    return s;
  }
  static resume(guided = false): Session | null {
    const d = read<Save>(guided ? GUIDE : SAVE);
    if (!d || d.rules !== RULES_VERSION) return null;
    try {
      const s = new Session(guided ? null : d.seed);
      for (const c of d.commands) s.battle.advance(c);
      s.#view = s.battle.view;
      Object.assign(s, { draft: d.draft, unread: d.unread, seconds: d.seconds, screen: d.screen, step: d.step ?? 0 });
      return s;
    } catch { return null; }
  }
  static exists(guided = false): boolean {
    return read<Save>(guided ? GUIDE : SAVE)?.rules === RULES_VERSION;
  }
  get view(): Belief {
    return this.#view;
  }
  get balance(): typeof NORMAL {
    return NORMAL;
  }
  get dawn(): boolean {
    return this.battle.turn === 0;
  }
  get turnsLeft(): number {
    return this.battle.balance.turns - this.battle.turn;
  }
  get freeRiders(): number {
    return this.view.riders.filter((r) => !r.out).length - (this.dawn ? 0 : this.draft.orders.length);
  }
  addOrder(order: Omit<Order, 'id'>, route: Route): void {
    // at dawn a second order to the same officer replaces the first
    if (this.dawn) this.draft.orders = this.draft.orders.filter((o) => o.order.unit !== order.unit);
    this.draft.orders.push({ order: { ...order, id: `blue-${this.view.now}-${this.draft.orders.length}-${order.unit}` }, route });
    this.save();
  }
  removeOrder(i: number): void {
    this.draft.orders.splice(i, 1);
    this.save();
  }
  /** Lets half an hour pass. Returns whether there is news. */
  advance(): boolean {
    const before = this.#view;
    this.battle.advance(this.draft);
    this.draft = { orders: [] };
    this.#view = this.battle.view;
    const v = this.#view;
    const fresh = v.letters.filter((l) => l.arrivedAt > before.now).map((l) => l.letter.id);
    const orders = v.capturedOrders.filter((l) => l.arrivedAt > before.now).map((l) => l.order.id);
    this.unread.push(...fresh, ...orders);
    if (this.battle.over) {
      if (this.guided) Session.clear(true);
      else this.#log();
    }
    else this.save();
    const dirs = (b: Belief): string => [...new Set(b.guns.filter((g) => g.tick > b.now - TICKS_PER_TURN).map((g) => g.dir))].sort().join();
    return fresh.length + orders.length > 0 || (v.hqThreatened && !before.hqThreatened) || (dirs(v) !== '' && dirs(v) !== dirs(before));
  }
  save(): void {
    if (this.battle.over) return;
    const d: Save = { rules: RULES_VERSION, seed: this.battle.seed, commands: this.battle.commands, draft: this.draft, unread: this.unread, seconds: this.seconds, screen: this.screen, ...(this.guided ? { step: this.step } : {}) };
    write(this.guided ? GUIDE : SAVE, d);
  }
  static clear(guided = false): void {
    try { localStorage.removeItem(guided ? GUIDE : SAVE); } catch { /* blocked: nothing was saved */ }
  }
  /** Lessons and tips that need not be shown again. */
  static seen(what: string): boolean {
    return (read<string[]>(SEEN) ?? []).includes(what);
  }
  static markSeen(what: string): void {
    if (!Session.seen(what)) write(SEEN, [...(read<string[]>(SEEN) ?? []), what]);
  }
  #log(): void {
    const r: Recording = this.battle.recording();
    const orders = r.commands.flatMap((c) => c.orders.map((o) => o.order));
    const entry: LogEntry = {
      rules: RULES_VERSION, seed: r.seed, day: new Date().toISOString().slice(0, 10), outcome: r.outcome, reason: r.reason, turns: r.commands.length,
      minutes: Math.round(this.seconds / 6) / 10, orders: orders.length, conditions: orders.filter((o) => o.condition).length,
      decoys: orders.filter((o) => o.decoy).length, gaps: topGaps(r).map((g) => `${g.type}@${g.tick}`), commands: r.commands,
    };
    write(LOG, [...Session.log(), entry].slice(-100));
    Session.clear();
  }
  /** The last finished battle, rebuilt from the log, for watching its replay again. */
  static last(): Recording | null {
    const e = Session.log().at(-1);
    if (!e || e.rules !== RULES_VERSION) return null;
    const b = new Battle(e.seed, quill, NORMAL);
    for (const c of e.commands) if (!b.over) b.advance(c);
    return b.over ? b.recording() : null;
  }
  static log(): LogEntry[] {
    return read<LogEntry[]>(LOG) ?? [];
  }
}
