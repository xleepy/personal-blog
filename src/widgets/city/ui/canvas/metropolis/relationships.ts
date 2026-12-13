import { APARTMENTS_PER_HOME, RESIDENT_COUNT } from './buildings';
import { preference } from './choices';
import type { Interaction } from './interactions';

export function pairId(a: number, b: number) {
  return Math.min(a, b) * RESIDENT_COUNT + Math.max(a, b);
}

export type PairMemory = Readonly<Record<number, {
  encounters: number;
  conversations: number;
  lastMet: number;
}>>;

// Keep one shared history per pair, independent of the short list shown by the monitor.
export function rememberEncounter(memory: PairMemory, event: Interaction, time: number) {
  const pair = pairId(event.first, event.second);
  const previous = memory[pair];
  // A passing wave or an interruption before the second person can reply
  // counts as an encounter but cannot turn strangers into acquaintances.
  const conversation = event.kind !== 'wave' && time - event.start >= 1.5;
  return {
    ...memory,
    [pair]: {
      encounters: (previous?.encounters ?? 0) + 1,
      conversations: (previous?.conversations ?? 0) + Number(conversation),
      lastMet: time,
    },
  };
}

export function relationship(seed: number, a: number, b: number, memory?: PairMemory) {
  const pair = pairId(a, b);
  const conversations = memory?.[pair]?.conversations ?? 0;
  if (conversations >= 3) {
    return 'friends';
  }
  if (Math.floor(a / APARTMENTS_PER_HOME) === Math.floor(b / APARTMENTS_PER_HOME)) {
    return 'neighbors';
  }
  const familiarity = preference(seed, pair, 0, 'relationship');
  if (familiarity < 0.16) {
    return 'friends';
  }
  return familiarity < 0.52 || conversations > 0 ? 'acquaintances' : 'strangers';
}
