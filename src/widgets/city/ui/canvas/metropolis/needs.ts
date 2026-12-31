import { MathUtils } from 'three';
import { preference } from './choices';
import { partnerOf, type SocialLife } from './interactions';
import type { Resident } from './residents';
import { shelterStatus } from './shelter';

// Each value measures an unmet need. Update once per whole city second, even
// when playback groups many ticks into one rendered frame.
export type Needs = {
  hunger: number;
  fatigue: number;
  company: number;
  discomfort: number;
};

export function initialNeeds(seed: number, id: number): Needs {
  return {
    hunger: 0.12 + preference(seed, id, 0, 'hunger') * 0.35,
    fatigue: preference(seed, id, 0, 'fatigue') * 0.26,
    company: 0.1 + preference(seed, id, 0, 'company') * 0.42,
    discomfort: 0,
  };
}

function change(value: number, rate: number) {
  return MathUtils.clamp(value + rate, 0, 1);
}

type Conditions = { social?: SocialLife; hot?: boolean; seekShelter?: boolean; parkActivity: number };

export function advanceNeeds(person: Resident, conditions: Conditions): Needs {
  const { activity, needs, routine } = person;
  const home = activity.kind === 'home';
  const sleeping = home && activity.asleep;
  const visiting = activity.kind === 'visit' && activity.phase === 'inside';
  const hosting = home && activity.receiving;
  const cafe = activity.kind === 'local' && activity.place === 'cafe' && activity.restUntil !== null;
  const shelter = shelterStatus(person);
  const seated = shelter?.seated || (activity.kind === 'park' && activity.restUntil !== null);
  const sheltered = home || visiting || cafe || shelter?.underRoof || activity.kind === 'away';
  const exposed = !sheltered && (conditions.hot || conditions.seekShelter || conditions.parkActivity < 0.6);
  const socializing = visiting || hosting || conditions.social?.active.some((event) =>
    event.kind !== 'wave' && partnerOf(event, person.id) !== undefined,
  );
  const sharingMeal = visiting && activity.bringingFruit;
  const eating = cafe || sharingMeal || (home && !sleeping && activity.hasFruit);
  const resting = home || visiting || cafe || seated;
  const tiredness = person.stride > 0 ? 0.006 : 0.002;
  const hunger = sleeping ? 0 : 0.004;
  const loneliness = sleeping ? 0 : 0.003 + routine.sociability * 0.002;
  return {
    hunger: change(needs.hunger, eating ? -0.07 : hunger),
    fatigue: change(needs.fatigue, resting ? -0.016 : tiredness),
    company: change(needs.company, socializing ? -0.085 : loneliness),
    discomfort: change(needs.discomfort, exposed ? 0.019 : -0.036),
  };
}

export function preferredStop({ needs, usualStop, routine }: Resident) {
  if (needs.hunger >= 0.72) {
    const habitual = routine.outdoors > 0.5 ? 'market' : 'cafe';
    return usualStop ?? habitual;
  }
  if (needs.company >= 0.76 || needs.discomfort >= 0.55) {
    return 'cafe';
  }
}
