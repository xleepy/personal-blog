import { RESIDENT_COUNT } from './buildings';
import { preference } from './choices';
import type { Resident } from './residents';

// Rotate a mix of occupations between homes, keeping one overnight worker in every city.
const OCCUPATIONS = [
  'night', 'office', 'student', 'retired',
  'shopkeeper', 'office', 'student', 'office',
  'retired', 'office', 'shopkeeper', 'office',
] as const;

const SHIFTS = {
  office: { from: 7, until: 10, duration: 110 },
  student: { from: 8.25, until: 11.5, duration: 65 },
  shopkeeper: { from: 6, until: 9, duration: 125 },
  night: { from: 21, until: 5, duration: 115 },
} as const;

export function commuting(hour: number, weekend: boolean) {
  if (weekend) {
    return false;
  }

  const morningRush = hour >= 7 && hour < 10;
  return morningRush || (hour >= 16 && hour < 19);
}

export function residentRoutine(seed: number, id: number) {
  const occupation = OCCUPATIONS[(id + RESIDENT_COUNT - seed % RESIDENT_COUNT) % RESIDENT_COUNT];
  const earlyRiser = occupation === 'shopkeeper' || occupation === 'retired';
  const wakeSpread = earlyRiser ? 1.4 : 3;
  const wakeStart = occupation === 'student' ? 7.1 : 5.4;
  const restStart = occupation === 'retired' ? 20 : 21;
  const sociability = preference(seed, id, 0, 'sociability');
  const outdoors = preference(seed, id, 0, 'outdoors');
  return {
    occupation,
    wakes: wakeStart + preference(seed, id, 0, 'wake') * wakeSpread,
    sleeps: restStart + preference(seed, id, 0, 'sleep') * 5,
    sociability: occupation === 'student' ? 0.4 + 0.6 * sociability : sociability,
    friendliness: preference(seed, id, 0, 'friendliness'),
    patience: preference(seed, id, 0, 'patience'),
    transit: preference(seed, id, 0, 'transit'),
    outdoors: occupation === 'retired' ? 0.75 + 0.25 * outdoors : outdoors,
  };
}

export function timeAway({ routine, purpose }: Pick<Resident, 'routine' | 'purpose'>) {
  if (purpose !== 'work' || routine.occupation === 'retired') {
    return 20;
  }
  return SHIFTS[routine.occupation].duration;
}

export function awakeAt(routine: ReturnType<typeof residentRoutine>, hour: number, weekend: boolean) {
  if (routine.occupation === 'night') {
    return hour < 6 || hour >= 14;
  }
  const wakes = routine.wakes + Number(weekend && routine.occupation !== 'shopkeeper');
  return hour >= wakes ? hour < routine.sleeps : hour + 24 < routine.sleeps;
}

export function workShiftDay(routine: ReturnType<typeof residentRoutine>, hour: number, weekend: boolean, localDay?: number) {
  const day = localDay ?? 0;
  if (routine.occupation === 'retired') {
    return null;
  }
  const { from, until } = SHIFTS[routine.occupation];
  if (routine.occupation !== 'night') {
    const workingDay = !weekend || routine.occupation === 'shopkeeper';
    return workingDay && hour >= from && hour < until ? day : null;
  }
  if (hour >= from) {
    return day;
  }
  if (hour >= until) {
    return null;
  }
  return localDay === undefined ? day : day - 1;
}
