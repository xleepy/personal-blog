/* eslint-disable @typescript-eslint/no-require-imports -- Exercise social plans through the production frame step. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadCanvas } = require('./load-source.cjs');
const { SOCIAL_DEMO_SEED } = loadCanvas('debug');
const { createStreetSimulation, advanceStreetSimulation, INITIAL_TRAFFIC_SECONDS } = loadCanvas('metropolis/streetSimulation');
const { pairId, relationship } = loadCanvas('metropolis/relationships');
const { homeRoutes, reservedParkSeat } = loadCanvas('metropolis/residents');
const { PARK_ROUTES } = loadCanvas('metropolis/residentRoutes');
const { speaker } = loadCanvas('metropolis/gestures');

const saturday = {
  delta: 0.1, daylight: 1, solarHour: 12, localHour: 12, localDay: Date.UTC(2026, 5, 20) / 86_400_000,
  reducedMotion: false, grip: 1, parkActivity: 1, raining: false, weekend: true,
};
const rain = { ...saturday, grip: 0.78, parkActivity: 0.52, raining: true, seekShelter: true };

function assertPersonalSpace(frame, ids) {
  const walkers = frame.walkingResidents.filter(({ id }) => ids.includes(id));
  for (const [index, { pose }] of walkers.entries()) {
    for (const { pose: other } of walkers.slice(index + 1)) {
      assert.ok(Math.hypot(pose.x - other.x, pose.z - other.z) > 0.28);
    }
  }
}

test('a shy neighbour answers a wave with a delayed nod, then continues the encounter at the café', () => {
  // Replay residents №2 and №3 just before their greeting in the original rainy city.
  const initial = createStreetSimulation(42, rain);
  const residents = initial.residents.slice(1, 3).map((person, index) => ({
    ...person, purpose: 'cafe', trip: index === 0 ? 4 : 1, distance: index === 0 ? 1.8 : 1.2,
    activity: { kind: 'local', place: 'cafe', seat: 1 - index, restUntil: null },
  }));
  let frame = { ...initial, residents, trafficSeconds: INITIAL_TRAFFIC_SECONDS + 245.4 };
  let sharedTableAt;
  let leftAt;
  const tick = { ...rain, delta: 1 / 60 };
  for (let i = 0; i < 60 * 18; i++) {
    frame = advanceStreetSimulation(frame, tick);
    const time = frame.trafficSeconds - INITIAL_TRAFFIC_SECONDS;
    if (i === 11) {
      assert.equal(frame.social.active[0].kind, 'wave');
      assert.ok(frame.walkingResidents[0].gesture.lift > 0);
      assert.equal(frame.walkingResidents[1].gesture, undefined);
    }
    if (i === 41) {
      assert.equal(frame.walkingResidents[1].gesture.lift, 0);
      assert.ok(frame.walkingResidents[1].gesture.nod > 0);
    }
    const seated = frame.walkingResidents.every(({ pose }) => pose.sit === 1);
    if (seated) {
      sharedTableAt ??= time;
    } else if (sharedTableAt) {
      leftAt ??= time;
    }
  }
  assert.ok(Math.abs(sharedTableAt - 253.67) < tick.delta);
  assert.ok(Math.abs(leftAt - 262.1) < tick.delta);
  assert.deepEqual(Array.from(frame.social.recent, (event) => event.place), ['cafe', 'street']);
  const [talk, wave] = frame.social.recent;
  assert.equal(talk.kind, 'talk');
  assert.ok(talk.start - wave.end < 8, 'they need not wait for another chance meeting');
  assert.ok(talk.end < leftAt + INITIAL_TRAFFIC_SECONDS);
  const memory = frame.social.memory[pairId(1, 2)];
  assert.equal(memory.encounters, 1);
  assert.equal(memory.conversations, 1);
});

test('an outgoing neighbour starts a three-way conversation and all three remember one another', () => {
  let frame = createStreetSimulation(SOCIAL_DEMO_SEED, saturday);
  const speakers = new Set();
  let group;
  for (let i = 0; i < 100; i++) {
    frame = advanceStreetSimulation(frame, saturday);
    group ??= frame.social.active.find((event) => event.third !== undefined);
    if (!group) {
      continue;
    }
    if (!frame.social.active.includes(group)) {
      break;
    }
    assertPersonalSpace(frame, [group.first, group.second, group.third]);
    speakers.add(speaker(group, frame.trafficSeconds));
  }
  const { first, second, third } = group;
  assert.deepEqual(speakers, new Set([first, second, third]));
  assert.ok(first > Math.min(second, third), 'the resident with the lowest number need not speak first');
  assert.ok(frame.residents[first].routine.sociability > frame.residents[third].routine.sociability);
  for (const [a, b] of [[first, second], [second, third], [first, third]]) {
    const record = frame.social.memory[pairId(a, b)];
    assert.equal(record.encounters, 1);
    assert.equal(record.conversations, 1);
  }
});

test('friends arrange a walk at the café, wait at their bench, walk together and go home', () => {
  let frame = createStreetSimulation(SOCIAL_DEMO_SEED, saturday);
  let plan;
  let waited = false;
  let sharedWalk = false;
  const crossed = new Set();
  const returned = new Set();
  const encounters = new Set();
  for (let i = 0; i < 1700; i++) {
    frame = advanceStreetSimulation(frame, saturday);
    if (!plan && frame.social.outings.length) {
      [plan] = frame.social.outings;
      assert.equal(frame.social.recent[0].place, 'cafe');
      assert.equal(relationship(frame.seed, plan.first, plan.second, frame.social.memory), 'friends');
      const wet = advanceStreetSimulation(frame, rain);
      assert.equal(wet.social.outings.length, 0, 'a shower releases both reservations');
    }
    if (!plan) {
      continue;
    }
    const ids = [plan.first, plan.second];
    assertPersonalSpace(frame, ids);
    const friends = ids.map((id) => frame.residents[id]);
    const stillMeeting = frame.social.outings.some((outing) => outing.first === plan.first && !outing.returning);
    if (stillMeeting) {
      for (const person of frame.residents) {
        const seat = reservedParkSeat(person);
        if (seat !== undefined && PARK_ROUTES[seat].bench === plan.bench) {
          assert.ok(ids.includes(person.id), 'the two reserved seats stay free for the pair');
        }
      }
    }
    for (const { id, activity, distance } of friends) {
      const { out } = homeRoutes(id);
      if (activity.kind === 'out' && distance >= out.gate && distance <= out.clear) {
        crossed.add(id);
      }
      if (activity.kind === 'park') {
        assert.ok(crossed.has(id), 'each friend uses the crossing');
        assert.equal(PARK_ROUTES[activity.seat].bench, plan.bench);
      }
      if (activity.kind === 'back') {
        returned.add(id);
      }
    }
    const early = friends.find(({ activity }) => activity.kind === 'park'
      && activity.restUntil !== null && activity.restUntil <= frame.trafficSeconds);
    if (!waited && early && friends.some(({ activity }) => activity.restUntil === null)) {
      const wet = advanceStreetSimulation(frame, rain);
      assert.equal(wet.residents[early.id].activity.restUntil, null);
      waited = true;
    }
    for (const event of frame.social.active) {
      if (event.first === plan.first && event.second === plan.second) {
        encounters.add(event.kind);
      }
    }
    sharedWalk ||= friends.every(({ activity }) => Math.abs(activity.alongside) > 0.15);
    if (returned.size === 2 && friends.every(({ activity }) => activity.kind === 'home')) {
      assert.deepEqual(encounters, new Set(['talk', 'walk']));
      assert.ok(waited && sharedWalk);
      assert.equal(frame.social.outings.length, 0);
      return;
    }
  }
  assert.fail('both friends should finish their walk and head home');
});
