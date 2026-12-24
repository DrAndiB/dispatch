// npm run sim -- [battles] [player ...]
import { Battle, type Recording } from '../src/engine/battle.ts';
import { NORMAL } from '../src/engine/config.ts';
import { quill } from '../src/engine/quill.ts';
import { BOTS } from '../src/bots/bots.ts';

const set = JSON.parse(process.env.SIM_SET ?? '{}') as Record<string, unknown>;
const prefix = process.env.SIM_SEEDS ?? 'tune'; // final figures use seeds that were never used for tuning
const balance = { ...NORMAL } as Record<string, unknown>;
for (const [k, v] of Object.entries(set)) balance[k] = v && typeof v === 'object' && !Array.isArray(v) ? { ...(balance[k] as object), ...v } : v;
const n = Number(process.argv[2] ?? 1000);
const names = process.argv.length > 3 ? process.argv.slice(3) : Object.keys(BOTS);
const pct = (x: number, of: number): string => ((100 * x) / Math.max(1, of)).toFixed(1).padStart(5) + '%';

for (const name of names) {
  const t0 = Date.now();
  const c: Record<string, number> = {};
  const add = (k: string, v = 1): void => { c[k] = (c[k] ?? 0) + v; };
  for (let i = 0; i < n; i++) {
    const battle = new Battle(`${prefix}-${i}`, quill, balance as unknown as typeof NORMAL);
    while (!battle.over) battle.advance(BOTS[name]!(battle));
    const r: Recording = battle.recording();
    add(r.outcome);
    add(`${r.outcome}:${r.reason}`);
    add('turns', r.commands.length);
    add('idle', r.commands.filter((x) => !x.orders.length && !x.moveHq).length);
    add('orders', r.commands.slice(1).reduce((s, x) => s + x.orders.length, 0));
    add('blueRouted', r.routed.blue);
    add('redRouted', r.routed.red);
    for (const x of r.commands) for (const { order } of x.orders) { add(`kind:${order.kind}`); if (order.condition) add(`cond:${order.condition.when.type}`); }
    for (const e of r.events) {
      if (e.type === 'riderCaught') { add(`caught:${e.side}`); if (e.woods) add('caughtWoods'); if (e.order && e.side === 'blue') add('ordersLost'); }
      if (e.type === 'condition' && e.unit.startsWith('b')) add(`fired:${e.when}`);
      if (e.type === 'riderCaught' && e.order?.decoy) add('decoysCaught');
      if (e.type === 'orderArrived' && e.answer === 'ignoredWithdraw') add('orlandoIgnored');
      if (e.type === 'ownAccount') add('ownAccount');
      if (e.type === 'fight') add('fights');
      if (e.type === 'key') add('keyChanges');
    }
  }
  const per = (k: string): string => ((c[k] ?? 0) / n).toFixed(1);
  console.log(`\n${name.toUpperCase()}  ${n} battles, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  console.log(`  victory ${pct(c.victory ?? 0, n)}   draw ${pct(c.draw ?? 0, n)}   defeat ${pct(c.defeat ?? 0, n)}`);
  console.log(`  ends: ${Object.entries(c).filter(([k]) => /^(victory|draw|defeat):/.test(k)).map(([k, v]) => `${k} ${pct(v, n).trim()}`).join(', ')}`);
  console.log(`  per battle: turns ${per('turns')}, idle turns ${per('idle')}, orders by rider ${per('orders')}, riders caught ${per('caught:blue')} (enemy ${per('caught:red')}), fights ${per('fights')}, key changes ${per('keyChanges')}, routed ${per('blueRouted')} v ${per('redRouted')}, Wren moves ${per('ownAccount')}, false orders caught ${per('decoysCaught')}, Orlando refuses ${per('orlandoIgnored')}`);
  console.log(`  orders: ${Object.entries(c).filter(([k]) => k.startsWith('kind:')).map(([k, v]) => `${k.slice(5)} ${(v / n).toFixed(1)}`).join(', ')}; conditions set/fired: ${['attacked', 'enemyAt', 'time'].map((k) => `${k} ${per('cond:' + k)}/${per('fired:' + k)}`).join(', ')}`);
}
