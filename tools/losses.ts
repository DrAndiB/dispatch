// Where are riders lost? node tools/losses.ts [battles]
import { Battle } from '../src/engine/battle.ts';
import { quill } from '../src/engine/quill.ts';
import { BOTS } from '../src/bots/bots.ts';
const n = Number(process.argv[2] ?? 60);
const c: Record<string, number> = {};
let trips = 0;
for (let i = 0; i < n; i++) {
  const b = new Battle(`loss-${i}`, quill);
  while (!b.over) b.advance(BOTS.sceptical!(b));
  const r = b.recording();
  trips += r.beliefs.at(-1)!.sent.filter((s) => s.rider !== null).length;
  for (const e of r.events) if (e.type === 'riderCaught' && e.side === 'blue') {
    const t = r.truth[e.tick]!;
    const foe = t.units.some((u) => u.id[0] === 'r' && u.state !== 'fled' && u.where === e.place), friend = t.units.some((u) => u.id[0] === 'b' && u.state !== 'fled' && u.where === e.place);
    const k = `${e.order ? 'order ' : e.letterFrom ? 'letter' : 'empty '} ${e.woods ? 'woods' : 'open '} ${foe ? (friend ? 'in a fight' : 'enemy place') : 'on the way'}`;
    c[k] = (c[k] ?? 0) + 1;
  }
}
console.log(`staff trips per battle ${(trips / n).toFixed(1)}`);
for (const [k, v] of Object.entries(c).sort((a, b) => b[1] - a[1])) console.log(k, (v / n).toFixed(2));
