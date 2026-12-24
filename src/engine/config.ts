// Every balancing value lives here. Nothing else in the engine may contain a tuning number.
// Time: one tick is five minutes, six ticks are one turn (half an hour).

export interface Balance {
  dayStart: number; // minutes after midnight
  turns: number;
  riders: number;
  enemyRiders: number;
  /** Chance per turn that a rider is caught in woods with an enemy in the usual distance. */
  woodsLossPerTurn: number;
  /** Share of the woods risk that also applies on open roads with an enemy next to them. */
  openRoadShare: number;
  /** Factor on the risk by distance (in road sections) to the nearest enemy unit; further away is safe. */
  riskByDistance: number[];
  /** Chance per tick of being caught when riding straight into an enemy-held place. */
  lossAtEnemyPlace: number;
  /** How many road sections a unit can see. Cavalry scouts. */
  sight: { cavalry: number; infantry: number; artillery: number };
  /** What the pickets saw before dawn: how far, how long ago, and how likely a unit has moved since. */
  dawn: { sight: number; ticksAgo: number; movedSince: number };
  speed: { rider: number; hq: number; cavalry: number; infantry: number; artillery: number };
  men: { cavalry: number; infantry: number; artillery: number };
  /** Regiments differ in strength by up to this share. Both armies are equally strong in total. */
  menSpread: number;
  /** Fighting value of one man. */
  worth: { cavalry: number; infantry: number; artillery: number };
  combat: {
    /** Morale lost per tick in an even fight. */
    moraleLoss: number;
    /** Highest morale loss per tick, whatever the odds. */
    moraleLossCap: number;
    /** Share of men lost per tick in an even fight. */
    menLoss: number;
    menLossCap: number;
    luck: number;
    breakAt: number;
    /** A unit can't break before it has fought this many ticks in a row (fairness rule 3). */
    minTicksToBreak: number;
    recoverPerTick: number;
    recoverUpTo: number;
    victoryBonus: number;
    /** Defender's bonus once it has held a place for a turn. */
    dugIn: number;
    hill: number;
    crossing: number;
    supportFire: number;
    withdrawCost: number;
  };
  /** Reports of the enemy older than this are taken off the map. */
  mapMemory: number;
  hqCaptureTicks: number;
  routedUnitsToLose: number;
  keysToWin: number;
  quill: {
    /** advantage the marshal wants before trying something, in the morning and towards evening */
    marginMorning: number;
    marginEvening: number;
    inertia: number;
    /** how firmly a captured order is believed */
    belief: number;
    /** reports older than this many ticks are forgotten */
    memory: number;
    /** units sent to guard the target of a captured order, and for how many ticks */
    guards: number;
    guardTicks: number;
  };
  officers: {
    /** morale below which most officers send their own rider for help */
    alarmAt: number;
    trautzMin: number;
    trautzMax: number;
    lindqvistDelay: number;
    pellLossesHidden: number;
    /** odds Wren wants before acting alone, and how far away (in sections) a friend's fight is noticed */
    wrenOdds: number;
    wrenHears: number;
  };
  /** Measurements only: officers who write plainly instead of in character. */
  plainOfficers?: string[];
}

export const NORMAL: Balance = {
  dayStart: 9 * 60,
  turns: 18,
  riders: 6,
  enemyRiders: 6,
  woodsLossPerTurn: 0.25,
  openRoadShare: 0.05,
  riskByDistance: [2.2, 1.8, 0.9],
  lossAtEnemyPlace: 0.5,
  sight: { cavalry: 2, infantry: 1, artillery: 1 },
  dawn: { sight: 3, ticksAgo: 12, movedSince: 0.4 },
  speed: { rider: 100, hq: 60, cavalry: 45, infantry: 30, artillery: 26 },
  men: { cavalry: 400, infantry: 600, artillery: 200 },
  menSpread: 0.5,
  worth: { cavalry: 1.4, infantry: 1, artillery: 2.6 },
  combat: {
    moraleLoss: 1.3,
    moraleLossCap: 3.6,
    menLoss: 0.008,
    menLossCap: 0.022,
    luck: 0.1,
    breakAt: 25,
    minTicksToBreak: 12,
    recoverPerTick: 0.8,
    recoverUpTo: 85,
    victoryBonus: 8,
    dugIn: 1.2,
    hill: 1.2,
    crossing: 1.15,
    supportFire: 0.6,
    withdrawCost: 6,
  },
  mapMemory: 48,
  hqCaptureTicks: 6,
  routedUnitsToLose: 3,
  keysToWin: 2,
  quill: { marginMorning: 1.6, marginEvening: 0.8, inertia: 0.02, belief: 1, memory: 36, guards: 2, guardTicks: 30 },
  officers: {
    alarmAt: 65,
    trautzMin: 1.8,
    trautzMax: 2.3,
    lindqvistDelay: 6,
    pellLossesHidden: 0.1,
    wrenOdds: 1.1,
    wrenHears: 2,
  },
};

export const TICKS_PER_TURN = 6;
export const MINUTES_PER_TICK = 5;

export type UnitType = 'cavalry' | 'infantry' | 'artillery';
export type Terrain = 'open' | 'woods' | 'village' | 'hill' | 'crossing';

/** How well one type fights another, depending on the ground the fight is on. */
export function matchup(own: UnitType, other: UnitType, terrain: Terrain): number {
  const cover = terrain === 'woods' || terrain === 'village';
  if (own === other) return 1;
  if (own === 'cavalry') return other === 'artillery' ? 2.2 : cover ? 0.5 : 1.25;
  if (own === 'artillery') return other === 'cavalry' ? 0.45 : cover ? 0.65 : 1.8;
  return other === 'cavalry' ? (cover ? 1.8 : 0.85) : cover ? 1.4 : 0.6;
}
