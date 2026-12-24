import './style.css';
import { NORMAL, TICKS_PER_TURN } from '../engine/config.ts';
import type { Recording } from '../engine/battle.ts';
import type { PlaceId } from '../engine/map.ts';
import type { Belief, Condition, Order, OrderKind, Route } from '../engine/types.ts';
import { say } from '../text/render.ts';
import { STEPS, tipFor, type Step } from './guide.ts';
import { riderFigure } from './map-view.ts';
import { T, battleHtml, btn, clock, guessKind, riderSpot, type Mode, type Slot } from './panels.ts';
import { replayHtml, topGaps, twinHtml, type ReplayState } from './replay-view.ts';
import { RULES_VERSION, Session } from './session.ts';

const app = document.getElementById('app')!;
let session: Session | null = null;
let mode: Mode = { type: 'idle' };
let animating: { stop: () => void } | null = null;
let replay: { r: Recording; state: ReplayState; timer?: number } | null = null;
/** step of the guided first battle, null in a real one */
let guide: number | null = null;

function home(): string {
  const log = Session.log(), saved = Session.exists();
  const won = log.filter((l) => l.outcome === 'victory').length;
  const known = Session.seen('guide') || log.length > 0;
  const lesson = btn('guide', T(Session.exists(true) ? 'guideContinue' : 'guide'), known ? 'big' : 'primary big');
  return `<div class="screen home"><h1>${T('title')}</h1><p class="lead">${T('subtitle')}</p>
    ${known ? '' : `${lesson}<p class="hint">${T('guideInfo')}</p>`}
    ${saved ? btn('continue', T('continue'), known ? 'primary big' : 'big') : ''}
    ${btn('new', T('newBattle'), known && !saved ? 'primary big' : 'big')}
    ${known ? lesson : ''}
    ${log.at(-1)?.rules === RULES_VERSION ? btn('lastReplay', T('lastReplay'), 'big') : ''}
    ${log.length ? `<section><p>${T('played', { n: log.length, won })}</p>${btn('copyLog', T('copyLog'))}<div id="logbox"></div></section>` : ''}</div>`;
}

function render(): void {
  if (replay) app.innerHTML = replayHtml(replay.r, NORMAL, replay.state, topGaps(replay.r));
  else if (session) {
    session.screen = mode;
    session.step = guide ?? 0;
    session.save();
    app.innerHTML = battleHtml(session, mode);
  } else app.innerHTML = home();
  coach();
}
/** The adjutant's box above the panel: a step of the lesson, or a tip that is shown only once. */
function coach(): void {
  const box = document.getElementById('coach');
  for (const e of document.querySelectorAll('.tapme')) e.classList.remove('tapme');
  app.classList.toggle('guided', guide !== null);
  app.classList.toggle('noriders', guide !== null && !STEPS[guide]!.riders);
  if (!box) return;
  const show = (text: string, buttons: string): void => {
    box.innerHTML = `<div class="coach"><p><b>${say('guide/adjutant')}:</b> ${text}</p>${buttons}</div>`;
  };
  if (guide === null) {
    const tip = session && tipFor(session.view, mode, Session.seen);
    if (tip) show(say(`tips/${tip}`), btn('tip', say('tips/gotIt'), 'small', { tip }));
    else box.innerHTML = '';
    return;
  }
  const step = STEPS[guide]!;
  const last = guide === STEPS.length - 1;
  const next = step.place || step.tap ? '' : btn(last ? 'new' : 'coach', say(last ? 'guide/real' : 'guide/next'), 'small primary');
  show(say(`guide/${step.id}`), `<i style="width:${Math.round(((guide + 1) / STEPS.length) * 100)}%"></i>${next}`);
  for (const p of step.marks ?? []) document.querySelector(`circle[data-place="${p}"]`)?.classList.add('tapme');
  const goal = target(step);
  goal?.classList.add('tapme');
  if (replay) goal?.scrollIntoView({ block: 'center' });
}
const target = (s: Step): Element | null => (s.place ? document.querySelector(`circle[data-place="${s.place}"]`) : s.tap ? document.querySelector(s.tap) : null);
/** In the lesson only the highlighted thing can be tapped. Returns whether this tap counts. */
function allowed(el: HTMLElement): boolean {
  if (guide === null) return true;
  const step = STEPS[guide]!, free = ['coach', 'skipGuide', ...(replay ? ['play', 'jump', 'home', 'new'] : [])];
  const goal = target(step);
  // time has to pass first; the step is counted when the half hour is over
  if (el === goal || el.dataset.do === 'coach') { if (!isTime(el)) guide = Math.min(guide + 1, STEPS.length - 1); }
  else if (!free.includes(el.dataset.do ?? '')) {
    goal?.classList.remove('tapme');
    void (goal as HTMLElement | null)?.getBoundingClientRect();
    goal?.classList.add('tapme');
    return false;
  }
  return true;
}
const isTime = (el: HTMLElement): boolean => el.dataset.do === 'go' || el.dataset.do === 'wait';
const endLesson = (): void => {
  guide = null;
  Session.markSeen('guide');
};
function openUnread(): void {
  if (!session?.unread.length) return;
  mode = { type: 'letters', ids: session.unread, i: 0 };
  session.unread = [];
}

/** Lets the riders travel and the clock run while the half hour passes. A tap skips it. */
function animate(before: Belief, after: Belief, ms: number): Promise<void> {
  return new Promise((done) => {
    const layer = document.getElementById('riders'), face = document.getElementById('clock');
    const riders = after.riders.map((r) => (r.out ? r : before.riders[r.id]!)).filter((r) => r.out);
    document.getElementById('panel')!.classList.add('waiting');
    const start = performance.now();
    let id = 0;
    const finish = (): void => {
      cancelAnimationFrame(id);
      animating = null;
      done();
    };
    animating = { stop: finish };
    const step = (now: number): void => {
      const f = Math.min(1, Math.max(0, (now - start) / ms)), tick = before.now + (after.now - before.now) * f;
      if (layer) layer.innerHTML = riders.map((r) => {
        const at = riderSpot(r, tick);
        return at ? `<g transform="translate(${at[0].toFixed(2)} ${at[1].toFixed(2)})">${riderFigure('blue')}</g>` : '';
      }).join('');
      if (face) face.textContent = clock(Math.round(tick));
      if (f < 1) id = requestAnimationFrame(step);
      else finish();
    };
    id = requestAnimationFrame(step);
  });
}
async function go(untilNews: boolean): Promise<void> {
  const s = session!;
  mode = { type: 'idle' };
  for (;;) {
    render();
    const before = s.view;
    const news = s.advance();
    await animate(before, s.view, untilNews ? 900 : 1500);
    if (s.battle.over) {
      if (guide !== null) { guide++; Session.markSeen('guide'); }
      showReplay(s.battle.recording());
      return;
    }
    if (!untilNews || news) break;
  }
  if (guide !== null) guide++;
  openUnread();
  render();
}

function showReplay(r: Recording): void {
  session = null;
  replay = { r, state: { tick: r.truth.length - 1, playing: false } };
  render();
  window.scrollTo(0, 0);
}
function stopReplay(): void {
  if (replay) clearInterval(replay.timer);
  replay = null;
}
function scrubTo(tick: number): void {
  if (!replay) return;
  replay.state.tick = tick;
  document.getElementById('twin')!.innerHTML = twinHtml(replay.r, NORMAL, tick);
  (document.getElementById('slider') as HTMLInputElement).value = String(tick);
}
function play(on: boolean): void {
  if (!replay) return;
  clearInterval(replay.timer);
  replay.state.playing = on;
  const last = replay.r.truth.length - 1;
  if (on) {
    if (replay.state.tick >= last) scrubTo(0);
    // about two minutes for a full day
    replay.timer = window.setInterval(() => {
      if (!replay) return;
      if (replay.state.tick >= last) play(false);
      else scrubTo(replay.state.tick + 1);
    }, 1100);
  }
  document.querySelector('[data-do="play"]')!.textContent = T(on ? 'pause' : 'play');
}

function openOrder(unit: string): void {
  mode = { type: 'order', unit, slot: 'target', route: 'safe', decoy: false };
}
function tapPlace(p: PlaceId): void {
  const s = session!;
  if (mode.type === 'order') {
    const m = mode;
    if (m.slot === 'target') {
      m.target = p;
      if (m.cond && !m.cond.then.target) m.slot = 'thenTarget';
    } else if (m.slot === 'condPlace' && m.cond) {
      m.cond.place = p;
      m.cond.then.target ??= p;
      m.slot = 'thenTarget';
    } else if (m.cond) m.cond.then.target = p;
    return;
  }
  if (mode.type === 'hq') {
    mode.place = p;
    return;
  }
  if (mode.type === 'letters') return;
  const own = Object.values(s.view.units).filter((u) => u.place === p);
  const alone = own.length === 1 && s.view.hq !== p && !s.view.sightings.some((x) => x.place === p);
  if (alone) openOrder(own[0]!.id);
  else if (own.length || s.view.hq === p) mode = { type: 'choose', place: p };
  else mode = { type: 'place', place: p };
}

async function copyLog(): Promise<void> {
  const text = JSON.stringify(Session.log());
  const box = document.getElementById('logbox');
  try {
    await navigator.clipboard.writeText(text);
    if (box) box.innerHTML = `<p>${T('copied')}</p>`;
  } catch {
    if (!box) return;
    box.innerHTML = `<p>${T('copyFailed')}</p><textarea readonly rows="5"></textarea>`;
    box.querySelector('textarea')!.value = text;
  }
}

function act(d: DOMStringMap): void {
  const s = session;
  switch (d.do) {
    case 'new': endLesson(); stopReplay(); session = Session.start(); mode = { type: 'idle' }; openUnread(); break;
    case 'guide': {
      session = Session.resume(true) ?? Session.start(true);
      guide = session.step;
      mode = (session.screen as Mode | null) ?? { type: 'idle' };
      break;
    }
    case 'skipGuide': endLesson(); stopReplay(); Session.clear(true); session = null; break;
    case 'coach': break;
    case 'tip': Session.markSeen(d.tip!); break;
    case 'continue': session = Session.resume(); mode = (session?.screen as Mode | null) ?? { type: 'idle' }; break;
    case 'lastReplay': {
      const r = Session.last();
      if (r) showReplay(r);
      return;
    }
    case 'home': if (guide !== null) endLesson(); stopReplay(); session = null; break;
    case 'copyLog': void copyLog(); return;
    case 'play': play(!replay!.state.playing); return;
    case 'jump':
      play(false);
      scrubTo(Number(d.tick));
      coach();
      document.getElementById('twin')!.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    case 'go': void go(false); return;
    case 'wait': void go(true); return;
    case 'archive': if (s!.unread.length) openUnread(); else mode = { type: 'archive', filter: 'all' }; break;
    case 'filter': mode = { type: 'archive', filter: d.f! }; break;
    case 'nextLetter':
      if (mode.type === 'letters' && mode.i < mode.ids.length - 1) mode.i++;
      else mode = { type: 'idle' };
      break;
    case 'read': mode = { type: 'letters', ids: [d.id!], i: 0 }; break;
    case 'cancel': mode = { type: 'idle' }; break;
    case 'hq': mode = { type: 'hq' }; break;
    case 'hqGo':
      if (mode.type === 'hq' && mode.place) s!.draft.moveHq = mode.place;
      mode = { type: 'idle' };
      break;
    case 'unhq': delete s!.draft.moveHq; break;
    case 'undraft': s!.removeOrder(Number(d.i)); break;
    case 'unit': openOrder(d.id!); break;
    case 'info': mode = { type: 'place', place: d.p! }; break;
    default: if (mode.type === 'order') writeOrder(mode, d);
  }
  render();
}
function writeOrder(m: Extract<Mode, { type: 'order' }>, d: DOMStringMap): void {
  const s = session!, c = m.cond;
  const lastTick = (NORMAL.turns - 1) * TICKS_PER_TURN;
  switch (d.do) {
    case 'verb': if (d.slot === 'then') c!.then.kind = d.k as OrderKind; else m.kind = d.k as OrderKind; break;
    case 'slot': m.slot = d.slot as Slot; break;
    case 'cond': {
      const when = d.c as Condition['type'];
      const kind: OrderKind = when === 'attacked' ? 'withdraw' : when === 'enemyAt' ? 'attack' : 'march';
      m.cond = { when, tick: Math.min(lastTick, s.view.now + 3 * TICKS_PER_TURN), then: { kind } };
      m.slot = when === 'enemyAt' ? 'condPlace' : 'thenTarget';
      break;
    }
    case 'uncond': delete m.cond; m.slot = 'target'; break;
    case 'earlier': c!.tick = Math.max(s.view.now + TICKS_PER_TURN, c!.tick - TICKS_PER_TURN); break;
    case 'later': c!.tick = Math.min(lastTick, c!.tick + TICKS_PER_TURN); break;
    case 'route': m.route = d.r as Route; break;
    case 'decoy': m.decoy = !m.decoy; if (m.decoy) m.route = 'fast'; break;
    case 'give': {
      const kind = m.kind ?? guessKind(s, s.view.units[m.unit]!, m.target);
      let condition: Order['condition'];
      if (c && !m.decoy) {
        const when: Condition = c.when === 'attacked' ? { type: 'attacked' } : c.when === 'time' ? { type: 'time', tick: c.tick } : { type: 'enemyAt', place: c.place! };
        condition = { when, then: { kind: c.then.kind, target: c.then.target! } };
      }
      s.addOrder({ unit: m.unit, kind, target: m.target!, ...(condition ? { condition } : {}), ...(m.decoy ? { decoy: true } : {}) }, m.route);
      mode = { type: 'idle' };
      break;
    }
  }
}

app.addEventListener('click', (e) => {
  if (animating) {
    animating.stop();
    return;
  }
  const el = (e.target as Element).closest<HTMLElement>('[data-do],[data-place]');
  if (!el || (el as HTMLButtonElement).disabled || !allowed(el)) return;
  if (el.dataset.place) {
    if (!session) return;
    tapPlace(el.dataset.place);
    render();
  } else act(el.dataset);
});
app.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id !== 'slider') return;
  play(false);
  scrubTo(Number(t.value));
});
// playing time counts only while the game is visible
setInterval(() => {
  if (!session || document.hidden) return;
  session.seconds++;
  if (session.seconds % 10 === 0) session.save();
}, 1000);
document.addEventListener('visibilitychange', () => { if (document.hidden) session?.save(); });
render();
