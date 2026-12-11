import { RESIDENT_COUNT } from './buildings';
import { preference } from './choices';

export function commuting(hour: number, weekend: boolean) {
  if (weekend) {
    return false;
  }

  const morningRush = hour >= 7 && hour < 10;
  return morningRush || (hour >= 16 && hour < 19);
}

export function residentRoutine(seed: number, id: number) {
  return {
    nightShift: id === seed % RESIDENT_COUNT,
    wakes: 5.4 + preference(seed, id, 0, 'wake') * 3,
    sleeps: 21 + preference(seed, id, 0, 'sleep') * 5,
    sociability: preference(seed, id, 0, 'sociability'),
    friendliness: preference(seed, id, 0, 'friendliness'),
    patience: preference(seed, id, 0, 'patience'),
    transit: preference(seed, id, 0, 'transit'),
    outdoors: preference(seed, id, 0, 'outdoors'),
  };
}

export function awakeAt(routine: ReturnType<typeof residentRoutine>, hour: number, weekend: boolean) {
  if (routine.nightShift) {
    return hour < 6 || hour >= 14;
  }
  const wakes = routine.wakes + Number(weekend);
  return hour >= wakes ? hour < routine.sleeps : hour + 24 < routine.sleeps;
}

export function workShiftDay(routine: ReturnType<typeof residentRoutine>, hour: number, weekend: boolean, localDay?: number) {
  const day = localDay ?? 0;
  if (!routine.nightShift) {
    return !weekend && hour >= 7 && hour < 10 ? day : null;
  }
  if (hour >= 21) {
    return day;
  }
  if (hour >= 5) {
    return null;
  }
  return localDay === undefined ? day : day - 1;
}
