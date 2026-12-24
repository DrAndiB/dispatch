# Design

Status: phase 1 built (one map, five officers, Marshal Quill, Normal difficulty). Parts marked *(later)* come from the brief and are not built yet.

## Idea

You command an army for one day and never see the real battle. The map is built from reports that riders bring. Reports are old when they arrive, coloured by the officer who wrote them, and sometimes don't arrive. Orders suffer the same fate. Afterwards a replay shows what really happened.

- 15 to 30 minutes per round, finishable in one sitting; Android phone, portrait, one thumb, offline
- Invented 18th-century Europe, dry humour, officers who take themselves very seriously, no gore
- No ads, accounts or purchases. No names or assets from other games

## Core rule

**The map shows reports, not facts.** Truth and belief are separate data. The player sees belief until the replay. Every piece shows the time of its report and fades with age. After four hours a report of the enemy is taken off the map.

## Battlefield

- 23 named places joined by roads, the same when turned by 180 degrees. Terrain: open, woods, village, hill, river crossing. Generated maps *(later)*
- Key places: the Mill (yours at dawn), the Abbey (the enemy's), Stone Bridge (nobody's). A flag stays until the other side stands there alone. Two at dusk win; a place where both sides stand counts for nobody
- Five regiments per side: two infantry, two cavalry, one artillery. Cavalry beats artillery, artillery beats infantry in the open, infantry in villages and woods beats cavalry
- Regiments differ in strength by up to half, both armies are equal in total
- Three regiments fled ends the battle

## A turn (half an hour, six steps of five minutes)

1. Letters arrive and can be read. 2. The player writes orders and may move headquarters. 3. Time passes; riders are seen travelling where they should be. "Wait for news" runs on until a letter, new gunfire or a threat to headquarters.

Foggy morning, 09:00 to 18:00, 18 turns. Full day (24 turns) and Midsummer (32) *(later)*.

**Before dawn** every officer's pickets look around up to three sections. Their letters are an hour old, and four in ten enemy regiments have moved since. Dawn orders are given in person and need no rider.

### Riders

- Six. One unit of road takes five minutes. A rider who delivers an order returns with a letter written at that moment
- Fast road (often through woods) or safe road (avoids woods and places where the enemy was reported)
- A rider can only be caught with an enemy regiment within two sections; the letter is then carried to the enemy commander by a patrol, which can be caught too
- Each officer has one rider for news that officer finds important

### Orders

March (stops in front of a seen enemy), hold (digs in), attack, support (waits next door and joins a fight; guns fire from there), withdraw. One condition: if attacked, at a time, or if an enemy is seen at a place, then another task.

### Seeing and hearing

- Units see one section, cavalry two. Nobody sees into woods from outside, and the letter says so: unseen is never reported as empty
- Headquarters sees one section and hears the direction of every fight, however far away

### Deception

- Quill believes every captured order and sends two regiments to guard the key place it names
- The player's false orders are written to be caught. If one arrives, the officer recognises and ignores it
- The enemy plants false orders too *(later, Countess Vey)*

### Headquarters

An enemy regiment alone at your headquarters for half an hour ends the battle, with a polite dinner. The enemy headquarters can't be taken; it moves away.

## Officers

| Officer | Character | Effect |
|---|---|---|
| General von Trautz | Every skirmish is the decisive moment | Enemy numbers 1.8 to 2.3 times too high; writes at every sighting |
| Colonel Lindqvist | Counts twice | Exact, sent half an hour after the observation |
| Major Pell | Never reports bad news | In trouble: "steady", no enemies, own rider stays home, losses "see above". The wording gives it away |
| Count Orlando | Doesn't retreat | Declines the first order to withdraw, obeys the second; doesn't say when losing |
| Captain Wren | Acts without orders, usually right | Moves on own account; the letter then has no address |
| Brigadier Mould *(later)* | Has known the area for forty years | Uses old place names, consistently |
| Major Brandt *(later)* | Reports everything | Her own rider is away when it matters |
| Colonel Dunoyer *(later)* | A poet | Numbers only if the order asked for them |

## Enemy commanders

Marshal Quill: cautious in the morning, bolder towards evening, believes every captured order. *(later)* General Brask attacks at once and reads no reports; Countess Vey plants false orders and expects them; Marshal Tibor does nothing before noon, then everything at once.

## Fairness rules (not negotiable without asking the user)

1. Information can be wrong for three reasons only: it is old, the officer has a character, or the enemy lied.
2. Every wrong piece of information has a clue a careful player could notice.
3. No unit is lost within one turn without an earlier sign. The sign must exist, it need not have reached the player: a regiment holds out for at least an hour of fighting, and fighting is always heard.
4. The enemy commander decides only on what its own riders delivered.
5. The replay explains every defeat.

## Learning the game

- **Guided first battle** instead of rules to read: 27 short steps with the adjutant. Real rules, but a fixed line-up (three regiments per side), a shorter day and a fixed enemy plan, so each step knows what has happened. Only the highlighted thing can be tapped, options not explained yet are hidden, and it can be ended at any time
- Its story: Trautz and Lindqvist count the same regiment. Pell takes Stone Bridge and goes silent while the guns are heard. Lindqvist is sent by rider to help. Pell writes again only once there is good news. The replay shows what Pell kept quiet
- **One-time tips** in real battles for everything the lesson leaves out: conditions, headquarters, captured letters, overdue riders, false orders, fled regiments
- The lesson gives away the characters of Trautz, Lindqvist and Pell. Orlando and Wren are left to discover

## Ending

Result with its cause, replay with truth and player's map side by side, slider, and the three most important gaps between belief and reality. Newspapers from both sides, both reporting a victory *(later)*.

## Difficulty *(later, only Normal exists)*

| | Easy | Normal | Hard |
|---|---|---|---|
| New player wins about | 2 in 3 | 1 in 3 | 1 in 8 |
| Riders | 8 | 6 | 5 |
| Risk in woods per turn | 15% | 25% | 35% |
| Characters | described; contradictions between letters are marked | discovered by playing | dealt anew each round |
| Enemy deception | none | sometimes | often |

Custom mode: length of day, riders, risk, distortion, commander.

## Other parts still to come

Visual direction (phase 2, three mockups, one a staff map with pencil and wax seals), sound, German texts, development-only edit mode for texts with JSON export, app icon.
