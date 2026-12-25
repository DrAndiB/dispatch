# Decisions

## Parked on 2026-12-25, after phase 1

The user played it with the guided first battle and couldn't get into it: "Feels like I would need a notepad next to me."

The measurements only showed that careful reading *wins* more often. They said nothing about whether it is pleasant to do. The game asks the player to remember who wrote what, when, and what was ordered, and to compare it all in the head.

If it is ever picked up again, start there, not with phase 2:

- The game keeps the notes: per regiment what was said, by whom, how old it is and what contradicts it (planned only for Easy so far).
- Fewer things to keep in mind: three regiments per side as in the guided battle, a shorter day.
- Test that with the user before building anything else.

What was decided and why, newest phase last. Percentages are battles won by computer players on Normal against Marshal Quill.

## Agreed with the user before phase 1

| Question | Decision |
|---|---|
| How does phase 1 get to the phone? | Test APK in GitHub Releases, same way as Tabletop Turbo |
| Must the sign of trouble have *reached* the player (fairness rule 3)? | No, it must exist. A regiment holds out for at least an hour of fighting, and fighting is always heard at headquarters with its direction |
| Can the enemy headquarters be taken? | No, it moves away. The player's can be (defeat, polite dinner) |
| Player's false orders | In phase 1. If one arrives after all, the officer recognises and ignores it |
| Does the game point out contradictions? | No. Letters are only sorted by officer. **Marking contradictions belongs to Easy (phase 3)** |

## Technology

- **TypeScript, Vite, SVG, no framework.** The screen is a map and a panel. The engine runs in Node directly, so thousands of battles can be simulated without a build.
- **Capacitor for Android**, built only on GitHub (there is no Java on the PC).
- **`android/preview.keystore` is public on purpose**, like in Tabletop Turbo: every test build is signed the same way, so updates install over the old version. It must never be used for Google Play. Phase 4 needs its own private key.
- **A save is the seed plus the commands.** Small, exact, and any logged battle can be replayed. Price: a rule change makes old saves useless, hence `RULES_VERSION`.
- **Letters are data first, words second.** An officer's character changes the claims in a letter; the words come from JSON. This keeps texts translatable and lets tests check fairness.

## Pass mark

Set before measuring: the sceptical player wins at least 10 points more than the trusting one, the all-seeing at least 10 more than the sceptical, and doing nothing is worse than trusting. If that fails, thinking about letters isn't worth it and the game has no core.

The four players use the same planning. They differ only in what they believe:

- trusting: every letter word for word
- sceptical: allows for age, the officer's character and regiments nobody has seen
- all-seeing: knows the truth, but its orders still travel by rider
- passive: orders at dawn only

### First version: failed

Trusting 42 %, sceptical 40 %, all-seeing 90 %. Knowing the enemy at dawn was worth nearly everything (87 %), news during the day nearly nothing.

### What was changed, and why

| Change | Reason |
|---|---|
| Picket letters before dawn; 4 in 10 enemy regiments have moved since | The opening was a blind guess |
| Cavalry sees two sections instead of one | Scouting has to be worth an order |
| Quill wants 1.6 times the strength in the morning, 0.8 towards evening | Everything was decided before the second letter arrived |
| Regiments differ by up to half in strength, totals equal | Numbers in letters meant nothing when all regiments were alike |
| Luck in fights 20 % → 10 % | Luck was hiding good decisions |
| The newest letter about a place replaces older ones; enemy reports leave the map after 4 hours | Stale pieces piled up until trusting was as bad as doing nothing |
| Quill sends two regiments to guard what a captured order names | False orders had no visible effect |
| Officers in trouble write for help | Losses came without news |
| Risk on open roads next to the enemy 5 % of the woods risk | Too many riders were lost where the player couldn't have known better |
| The sceptical computer player treats an old report as "has moved on", not as "weaker" | It was wrong in a way no careful person would be |

### Final result

Final rules, seeds never used for tuning (`phase1b`), 2,000 battles per player:

| Player | Wins | Draws |
|---|---|---|
| random | 1.3 % | 3.0 % |
| passive | 24.4 % | 2.3 % |
| trusting | 32.6 % | 5.0 % |
| sceptical | 43.9 % | 3.0 % |
| sceptical with false orders | 46.1 % | 4.0 % |
| all-seeing | 57.0 % | 6.8 % |

**Passed**: 11.3 points from trusting to sceptical, 13.1 from sceptical to all-seeing. A difference is uncertain by about ±3 points, so the first gap is only just above the mark. During tuning, a check with 1,000 battles gave 8 points for it.

## What the measurements say against the design

- **Officers' characters hardly change who wins.** Trusting player, same seeds, officers writing plainly instead of in character:

  | Writing plainly | Trusting player wins |
  |---|---|
  | nobody (normal game) | 32.6 % |
  | Trautz | 32.0 % |
  | Lindqvist | 34.0 % |
  | Pell | 33.1 % |
  | Orlando | 31.8 % |
  | Wren | 32.3 % |
  | all five | 33.1 % |

  All of this is within chance. The sceptical player gets 43.0 % with five plain officers instead of 43.9 %.

  What decides battles is old and missing news about the *enemy*. For now the characters are humour and atmosphere, not a puzzle. A person may use them better than a computer player does, which only real rounds can show.
- **False orders help at most a little**: 2.2 points, within chance, at the cost of about two more riders per battle.
- **The condition "at a certain time" is never used** by the computer players.
- **Waiting is common.** The sceptical player gives no order in 5.4 of 12.6 turns, the trusting one in 8.5 of 13.1. "Wait for news" is there for that.
- **Wren acts alone in every second battle**, Orlando almost never gets an order to withdraw to refuse.
- **Most battles end by rout** (about 8 in 10), few by key places at dusk.

## Fixed after playing

- An older letter arriving late was added next to newer news about the same place, so regiments appeared twice. Found by playing a battle by hand, not by tests or computer players. Everything was measured again afterwards.
- A regiment that turned round on the road counted as standing in a place it never reached.
- A fled regiment still counted as fighting, and regiments joining a fight were missing from its record.
- Where more than two regiments met they covered each other. The enemy now gets a row of its own.
- The order panel hid the road choice and the false order below the edge.

## Guided first battle (after the user's first impression)

The user found the game complicated and asked for an interactive tutorial instead of the text on the start page. It was planned for phase 3 and brought forward, because a game that isn't understood can't be judged.

- **A real battle with a fixed line-up**, not a slideshow: `tests/guide.test.ts` plays it and checks every fact the adjutant mentions. If a rule change breaks the story, the test fails.
- **It teaches doubt first, controls second**: two counts of one regiment, then silence plus guns.
- **It reveals three of the five characters.** Without that, a beginner can't see what the letters are about.
- The rarer options are not in the lesson but come as one-time tips.
- Rules and balancing of normal battles are unchanged (40 battles compared before and after, identical), so the measurements above still hold.

## Name

*Dispatch* is already a well-known game (AdHoc Studio). The repository keeps the name, the title is open until phase 2. Ideas: "Yours in Haste", "I Regret the Delay". Officer names haven't been checked one by one.

## Left for phase 3

Generated maps, remaining officers and commanders, enemy deception, Easy and Hard and Custom, newspapers, sound, German, and the development-only edit mode for texts with JSON export.
