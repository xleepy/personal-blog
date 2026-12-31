const choices = {
  route: 1, impatience: 2, stay: 3, outdoors: 4, destination: 5, afterPark: 6, bench: 7, pace: 8,
  rest: 9, initialQueue: 10, departure: 11, initialWalk: 12, patience: 13, tripDuration: 14,
  board: 15, wake: 16, sleep: 17, transit: 18, purpose: 19,
  sociability: 20, friendliness: 21, relationship: 22, meet: 23, talk: 24, duration: 25,
  localVisit: 26, localStay: 27, shiftEnd: 28,
  hunger: 29, fatigue: 30, company: 31, hospitality: 32, visitDuration: 33,
};

// A trip keeps the same preferences across frames and can be replayed with the same city seed.
export function preference(seed: number, id: number, trip: number, choice: keyof typeof choices) {
  const value = Math.sin(seed * 0.37 + id * 92.681 + trip * 43.71 + choices[choice] * 17.93) * 43758.545;
  return value - Math.floor(value);
}
