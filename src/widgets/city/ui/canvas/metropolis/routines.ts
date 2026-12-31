import { RESIDENT_COUNT } from './buildings';
import { preference } from './choices';

// Rotate a mix of occupations between homes, keeping one overnight worker in every city.
const OCCUPATIONS = [
  'night', 'office', 'student', 'retired',
  'shopkeeper', 'office', 'student', 'office',
  'retired', 'office', 'shopkeeper', 'office',
] as const;

const SHIFTS = {
  office: { from: 7, until: 10, finish: 16 },
  student: { from: 8.25, until: 11.5, finish: 14 },
  shopkeeper: { from: 6, until: 9, finish: 17 },
  night: { from: 21, until: 5, finish: 29 },
} as const;

export function commuting(hour: number, weekend: boolean) {
  if (weekend) {
    return false;
  }

  const morningRush = hour >= 7 && hour < 10;
  return morningRush || (hour >= 16 && hour < 19);
}

export function residentRoutine(seed: number, id: number) {
  const occupationIndex = (id + RESIDENT_COUNT - seed % RESIDENT_COUNT) % RESIDENT_COUNT;
  const occupation = OCCUPATIONS[occupationIndex];
  const earlyRiser = occupation === 'shopkeeper' || occupation === 'retired';
  const wakeSpread = earlyRiser ? 1.4 : 3;
  const wakeStart = occupation === 'student' ? 7.1 : 5.4;
  const restStart = occupation === 'retired' ? 20 : 21;
  const sociability = preference(seed, id, 0, 'sociability');
  const outdoors = preference(seed, id, 0, 'outdoors');
  return {
    occupation,
    marketSeller: occupationIndex === OCCUPATIONS.indexOf('shopkeeper'),
    finishes: occupation === 'retired' ? 0 : SHIFTS[occupation].finish + preference(seed, id, 0, 'shiftEnd') * 1.5,
    wakes: wakeStart + preference(seed, id, 0, 'wake') * wakeSpread,
    sleeps: restStart + preference(seed, id, 0, 'sleep') * 5,
    sociability: occupation === 'student' ? 0.4 + 0.6 * sociability : sociability,
    friendliness: preference(seed, id, 0, 'friendliness'),
    patience: preference(seed, id, 0, 'patience'),
    transit: preference(seed, id, 0, 'transit'),
    outdoors: occupation === 'retired' ? 0.75 + 0.25 * outdoors : outdoors,
  };
}

// Shift dates use the local calendar. The night shift ends on the following day.
type Routine = ReturnType<typeof residentRoutine>;

export function isMarketShift(hour: number) {
  return hour >= 8 && hour < 18;
}

// Avoid starting a long visit in the last local hour before sleep or a shift.
export function freeForVisit(routine: Routine, hour: number, weekend: boolean, localDay?: number, lastWorkDay?: number) {
  if (!awakeAt(routine, hour, weekend) || !awakeAt(routine, hour + 1, weekend)) {
    return false;
  }
  if (routine.marketSeller && (isMarketShift(hour) || isMarketShift(hour + 1))) {
    return false;
  }
  const shift = workShiftDay(routine, hour, weekend, localDay) ?? workShiftDay(routine, hour + 1, weekend, localDay);
  return shift === null || (lastWorkDay !== undefined && lastWorkDay >= shift);
}

export function initialShift(routine: Routine, hour: number, weekend: boolean, localDay?: number) {
  const { occupation, marketSeller, finishes } = routine;
  if (localDay === undefined || marketSeller || occupation === 'retired') {
    return;
  }
  if (occupation === 'night') {
    if (hour >= 23) {
      return localDay;
    }
    return hour + 24 < finishes + 1 ? localDay - 1 : undefined;
  }
  if (weekend && occupation !== 'shopkeeper') {
    return;
  }
  // Also populate the evening bus with people whose shift has just ended.
  if (hour >= SHIFTS[occupation].until && hour < finishes + 1) {
    return localDay;
  }
}

export function shiftFinished(routine: Routine, shift: number, hour: number, localDay?: number) {
  let days = (localDay ?? shift) - shift;
  if (localDay === undefined && routine.occupation === 'night' && hour < SHIFTS.night.from) {
    days = 1;
  }
  return days * 24 + hour >= routine.finishes;
}

export function awakeAt(routine: Routine, hour: number, weekend: boolean) {
  if (routine.occupation === 'night') {
    return hour < 6 || hour >= 14;
  }
  const wakes = routine.wakes + Number(weekend && routine.occupation !== 'shopkeeper');
  return hour >= wakes ? hour < routine.sleeps : hour + 24 < routine.sleeps;
}

export function workShiftDay(routine: Routine, hour: number, weekend: boolean, localDay?: number) {
  const day = localDay ?? 0;
  if (routine.occupation === 'retired' || routine.marketSeller) {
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
