import { APARTMENTS_PER_HOME, RESIDENT_COUNT } from './buildings';
import { preference } from './choices';
import type { Interaction, SocialLife } from './interactions';

export function pairId(a: number, b: number) {
  return Math.min(a, b) * RESIDENT_COUNT + Math.max(a, b);
}

export function waitingToTalk(availableAt: SocialLife['availableAt'], a: number, b: number, time: number) {
  return availableAt[a] > time || availableAt[b] > time;
}

export type PairMemory = Readonly<Record<number, {
  encounters: number;
  conversations: number;
  lastMet: number;
  lastKind: Interaction['kind'];
  lastCompanion?: number;
}>>;

export function metRecently(previous: PairMemory[number] | undefined, time: number) {
  return previous !== undefined && time - previous.lastMet < 24;
}

export function canResumeGreeting(previous: PairMemory[number] | undefined, place: Interaction['place'], time: number) {
  const seated = place === 'cafe' || place === 'bench';
  return seated && previous?.lastKind === 'wave' && metRecently(previous, time);
}

// Keep the same pair history when a conversation includes a third neighbour.
export function rememberEncounter(memory: PairMemory, event: Interaction, time: number) {
  const { first, second, third } = event;
  const updated = { ...memory };
  // An introduction only counts once both people have had time to speak.
  const heardThird = third !== undefined && time - event.start >= 2 * event.turnSeconds + 0.2;
  function rememberPair(a: number, b: number, hadTimeToReply: boolean, companion?: number) {
    const pair = pairId(a, b);
    const previous = memory[pair];
    const continuation = canResumeGreeting(previous, event.place, event.start);
    const conversation = event.kind !== 'wave' && hadTimeToReply;
    updated[pair] = {
      encounters: (previous?.encounters ?? 0) + Number(!continuation),
      conversations: (previous?.conversations ?? 0) + Number(conversation),
      lastMet: time,
      lastKind: event.kind,
      lastCompanion: heardThird ? companion : previous?.lastCompanion,
    };
  }
  rememberPair(first, second, time - event.start >= 1.5, third);
  if (third !== undefined) {
    rememberPair(first, third, heardThird, second);
    rememberPair(second, third, heardThird, first);
  }
  return updated;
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
