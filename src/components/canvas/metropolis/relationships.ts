import { APARTMENTS_PER_HOME, RESIDENT_COUNT } from './buildings';
import { preference } from './choices';

export function pairId(a: number, b: number) {
  return Math.min(a, b) * RESIDENT_COUNT + Math.max(a, b);
}

export function relationship(seed: number, a: number, b: number) {
  if (Math.floor(a / APARTMENTS_PER_HOME) === Math.floor(b / APARTMENTS_PER_HOME)) {
    return 'neighbors';
  }
  const familiarity = preference(seed, pairId(a, b), 0, 'relationship');
  if (familiarity < 0.16) {
    return 'friends';
  }
  return familiarity < 0.52 ? 'acquaintances' : 'strangers';
}
