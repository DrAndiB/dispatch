// Which part of the information matters? Mixes parts of the all-seeing estimate into the others.
// node tools/ablation.ts [battles]
import { Battle } from '../src/engine/battle.ts';
import { NORMAL } from '../src/engine/config.ts';
import { faceValue, sceptical } from '../src/engine/estimate.ts';
import { KEYS, sections } from '../src/engine/map.ts';
import { plan, type Estimate } from '../src/engine/planner.ts';
import { quill } from '../src/engine/quill.ts';
import { PLAYER_STYLE, trueEstimate } from '../src/bots/bots.ts';

const n = Number(process.argv[2] ?? 200);
const set = JSON.parse(process.env.SIM_SET ?? '{}') as Record<string, unknown>;
const balance = { ...NORMAL } as Record<string, unknown>;
for (const [k, v] of Object.entries(set)) balance[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(balance[k] as object), ...v } : v;
const only = process.argv[3]; // part of a variant's name
const truth = trueEstimate;
const S = (b: Battle): Estimate => sceptical(b.view, b.balance), T = (b: Battle): Estimate => faceValue(b.view);
const past = new WeakMap<Battle, Estimate[]>();
/** the exact truth about the enemy, but some turns old */
const late = (turns: number) => (b: Battle): Estimate => {
  const h = past.get(b) ?? [];
  past.set(b, h);
  h.push(truth(b));
  return { ...T(b), enemy: h[Math.max(0, h.length - 1 - turns)]!.enemy };
};
const variants: Record<string, (b: Battle) => Estimate> = {
  'all true': truth,
  'true enemy, trusting own': (b) => ({ ...T(b), enemy: truth(b).enemy }),
  'true enemy, sceptical own': (b) => ({ ...S(b), enemy: truth(b).enemy }),
  'true own, trusting enemy': (b) => ({ ...truth(b), enemy: T(b).enemy }),
  'true own, sceptical enemy': (b) => ({ ...truth(b), enemy: S(b).enemy }),
  'true own, NO enemy': (b) => ({ ...truth(b), enemy: [] }),
  'true enemy only at dawn, then trusting': (b) => (b.turn === 0 ? truth(b) : T(b)),
  'true from turn 1, trusting at dawn': (b) => (b.turn === 0 ? T(b) : truth(b)),
  'enemy 1 turn late': late(1), 'enemy 2 turns late': late(2), 'enemy 3 turns late': late(3), 'enemy 4 turns late': late(4),
  trusting: T,
  sceptical: S,
  'sceptical enemy, trusting own': (b) => ({ ...T(b), enemy: S(b).enemy }),
  'trusting enemy, sceptical own': (b) => ({ ...S(b), enemy: T(b).enemy }),
};
const threat = (e: Estimate, k: string): number => e.enemy.reduce((s, f) => s + ([1, 0.75, 0.3][sections(f.place, k)] ?? 0) * f.weight * f.men * NORMAL.worth[f.type], 0);
for (const [name, est] of Object.entries(variants)) {
  if (only && name !== only) continue;
  let v = 0, d = 0, err = 0, bias = 0, m = 0;
  for (let i = 0; i < n; i++) {
    const b = new Battle(`${process.env.SIM_SEEDS ?? 'tune'}-${i}`, quill, balance as unknown as typeof NORMAL);
    while (!b.over) {
      const e = est(b);
      const t = truth(b);
      for (const k of KEYS) { const x = threat(e, k) - threat(t, k); err += Math.abs(x); bias += x; m++; }
      b.advance(plan(e, b.balance, { ...PLAYER_STYLE, margin: Number(process.env.MARGIN ?? PLAYER_STYLE.margin), inertia: Number(process.env.INERTIA ?? PLAYER_STYLE.inertia) }));
    }
    if (b.result!.outcome === 'victory') v++;
    if (b.result!.outcome === 'draw') d++;
  }
  console.log(`${name.padEnd(42)} victory ${((100 * v) / n).toFixed(1)}%  draw ${((100 * d) / n).toFixed(1)}%  threat error ${(err / m).toFixed(0)} (bias ${(bias / m).toFixed(0)})`);
}
