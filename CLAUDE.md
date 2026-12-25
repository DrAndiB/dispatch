# Dispatch (working title)

**Parked since 2026-12-25.** Read the first section of `docs/decisions.md` before continuing.

Phone strategy game: the player commands an army for one day and sees only the letters about it.
Design: `docs/design.md`. Why things are as they are: `docs/decisions.md`. Read both before changing rules.

## Commands

- `npm run dev`: play in the browser
- `npm test`: rule tests, about a minute
- `npm run sim -- 1000 trusting sceptical`: computer players; `SIM_SEEDS=name` picks a seed set, `SIM_SET='{"riders":5}'` overrides balancing values
- `node tools/ablation.ts 400`: which part of the information wins battles; `node tools/losses.ts`: where riders are lost
- `node tools/play-text.ts seed orders.txt`: play a battle in the terminal with only what the player may know
- `npm run build`, then `npx vite preview --port 4173` and `npm run play -- http://127.0.0.1:4173/ run1`: plays a full battle by tapping (uses Edge), screenshots in `out/run1`
- `node tools/play-lesson.ts http://127.0.0.1:4173/ lesson1`: plays the guided first battle by tapping what is highlighted
- A push to `main` builds the APK on GitHub and replaces the `android-preview` release

## Architecture rules

- `src/engine` has no dependency on interface or texts and runs in Node without a build.
- **Truth and belief are separate.** Only `battle.ts` and `officers.ts` may import `truth.ts`. The interface gets `battle.view` (belief) and, after the end, `battle.recording()`. `truthForSimulation` is for bots and tests only. `tests/separation.test.ts` enforces this.
- Commanders are pure functions of belief. Everything a commander learns arrives through `belief.ts`.
- Same seed and same commands give the same battle. Random numbers come from named streams in `rng.ts`, never from `Math.random`.
- All balancing values are in `src/engine/config.ts`. All words are in `src/text/*.json`.
- A letter may differ from the truth only through the officer's character, and its wording must carry a clue. A new officer needs a case in `tests/officers.test.ts` and `tests/fairness.test.ts`.
- The guided battle (`src/ui/guide.ts`) quotes times and numbers from its fixed battle. If `tests/guide.test.ts` fails after a rule change, fix the story or the texts, not the test.
- Raise `RULES_VERSION` in `src/ui/session.ts` whenever rules or balancing change after a release. Saves and logs are seed plus commands and only replay under the same rules.

## Conventions

- Tune on one seed set, confirm on another that was never used. Pass mark on Normal: sceptical at least 10 points above trusting, all-seeing at least 10 above sceptical, passive below trusting.
- TypeScript with erasable syntax only (Node runs it directly); imports carry `.ts`.
- Buttons at least 40 px, everything important in the lower half of the screen.
- The user often steers from a phone: short summaries, few questions. On the PC: PowerShell commands and German menu names.
- Stop after each phase for feedback. Independent of the repository `small-state`: share nothing.
- No pronouns for officers in the texts; they write in the first person.
