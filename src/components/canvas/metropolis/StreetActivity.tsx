import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { BoxGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, MathUtils, Object3D, SphereGeometry } from 'three';
import type { Outfit } from './appearance';
import { PARK_WALKERS, PARK_WALKWAY_Y, parkWalkerPose } from './parkRoutes';
import { cityStreet, parkStreet, type SideStreet } from './sideStreet';
import {
  CROSSING_X, LANE_OFFSET, SIDEWALK_OFFSET, STREET_Y, WALKERS,
  carX, streetDepth, streetHeading, streetSignal, walkerPose, type Car,
} from './street';
import { advanceCityTraffic, createCityTraffic, sideStreetCrossingTime } from './traffic';

type Position = [along: number, height: number, across: number];
type Paint = string | Color;
type Actor = { x: number; z: number; heading: number; height: number };
type AddPart = (position: Position, size: Position, paint: Paint, lean?: number, lamp?: boolean) => void;

const CAR_PAINT = ['#68878d', '#a16b62', '#aab4ba', '#747b9c', '#9d8d72', '#59747b'];
const CLOTHES: Record<Outfit, readonly string[]> = {
  shirt: ['#a56566', '#d2ba92', '#659991', '#9590aa', '#acc0be'],
  coat: ['#70494f', '#655c70', '#425e6e', '#665850', '#76848a'],
  raincoat: ['#a97b3d', '#48636f', '#67647d', '#956153', '#6b796b'],
};
const KNITWEAR = ['#a7786c', '#9ea7b8', '#b69f7c', '#805a6c'];
const UMBRELLA_COLORS = ['#cf735b', '#a8b7c9', '#547f9d', '#bc9770', '#996681'];
const SKIN = '#bc9883';
const TROUSERS = '#3a4958';
const HEADLAMP_OFF = new Color('#a4b7c1');
const HEADLAMP_ON = new Color('#ffebbe');
const SIGNAL_PAINT = { green: '#84c8a9', amber: '#efb678', red: '#e66c64' };
const MAX_PARTS = 420;
const WALKING_LANE_OFFSET = 0.18;

function createUmbrellaGeometry() {
  const geometry = new SphereGeometry(0.5, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2);
  const vertices = geometry.attributes.position;
  const colors: number[] = [];
  for (let index = 0; index < vertices.count; index++) {
    const shade = 0.82 + vertices.getY(index) * 0.32 + vertices.getX(index) * 0.16 + vertices.getZ(index) * 0.12;
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

function createPartPainter() {
  const transform = new Object3D();
  const color = new Color();

  return (mesh: InstancedMesh, tint: Color) => {
    let count = 0;
    const place = ({ x, z, heading, height }: Actor): AddPart => {
      const cos = Math.cos(heading);
      const sin = Math.sin(heading);
      return ([along, y, across], [width, h, depth], paint, lean = 0, lamp = false) => {
        transform.position.set(x + along * cos + across * sin, height + y, z - along * sin + across * cos);
        transform.rotation.set(0, heading, lean, 'YXZ');
        transform.scale.set(width, h, depth);
        transform.updateMatrix();
        mesh.setMatrixAt(count, transform.matrix);
        color.set(paint);
        mesh.setColorAt(count, lamp ? color : color.multiply(tint));
        count += 1;
      };
    };

    return {
      place,
      commit() {
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      },
    };
  };
}

function drawCar(part: AddPart, car: Car, headlamps: number, lampPaint: Color, indicating = false) {
  const van = car.paint === 2;
  const bodyLength = van ? 1.28 : 1.10;
  const top = van ? 0.37 : 0.29;
  const paint = CAR_PAINT[car.paint];
  part([0, 0.154, 0], [bodyLength, 0.145, 0.48], paint);
  part([-0.04, top - 0.05, 0], [van ? 0.73 : 0.51, 0.16, 0.428], paint);
  part([van ? 0.32 : 0.238, top - 0.045, 0], [0.072, 0.103, 0.37], '#3c596c', -0.37);
  for (const side of [-1, 1]) {
    part([-0.01, top - 0.051, side * 0.216], [van ? 0.53 : 0.39, 0.078, 0.008], '#354b59');
    for (const axle of [-1, 1]) {
      part([axle * bodyLength * 0.31, 0.073, side * 0.228], [0.159, 0.146, 0.078], '#252f39');
    }
    const turnLight = indicating && side === 1;
    const front = turnLight ? '#ffb452' : lampPaint;
    part([bodyLength / 2 + 0.006, 0.166, side * 0.16], [0.016, 0.041, 0.085], front, 0, turnLight || headlamps > 0.2);
    const tail = turnLight ? '#ffb452' : car.braking ? '#ff725c' : '#9d5a58';
    part([-bodyLength / 2 - 0.006, 0.17, side * 0.17], [0.018, 0.042, 0.08], tail, 0, turnLight || car.braking || headlamps > 0.4);
  }
}

function drawLimb(part: AddPart, start: Position, end: Position, width: number, paint: Paint) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  part([(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, start[2]],
    [width, Math.hypot(dx, dy), width], paint, Math.atan2(-dx, dy));
}

function drawWalker(part: AddPart, { phase, stride, index, outfit, umbrella }: {
  phase: number;
  stride: number;
  index: number;
  outfit: Outfit;
  umbrella?: AddPart;
}) {
  const height = 0.94 + (index % 4) * 0.06;
  const bob = (1 - Math.cos(phase * 2)) * 0.009 * stride;
  const hips = (0.25 + bob) * height;
  const shoulder = (0.37 + bob) * height;
  const colors = CLOTHES[outfit];
  const clothing = colors[index % colors.length];
  const layers = outfit === 'shirt' ? 0 : 1;
  const hem = hips - layers * 0.053;
  const hand: Position = [0.105, shoulder - 0.034, 0.092];
  part([0, (shoulder + hem) / 2, 0], [0.082 + layers * 0.021, shoulder - hem + 0.036, 0.133 + layers * 0.031],
    clothing, -stride * 0.08);
  part([0.015, (0.446 + bob) * height, 0], [0.087, 0.090 * height, 0.089], SKIN);
  if (outfit === 'coat') {
    const knit = KNITWEAR[index % KNITWEAR.length];
    part([0.006, (0.49 + bob) * height, 0], [0.103, 0.051 * height, 0.108], knit);
    part([0.020, (0.392 + bob) * height, 0], [0.103, 0.027, 0.113], knit);
  } else if (outfit === 'raincoat' && !umbrella) {
    part([-0.026, (0.456 + bob) * height, 0], [0.097, 0.116 * height, 0.111], clothing);
  } else {
    part([-0.005, (0.48 + bob) * height, 0], [0.083, 0.032 * height, 0.086], '#4a3e45');
  }

  for (const side of [-1, 1]) {
    const swing = Math.sin(phase) * stride * side;
    const lift = Math.max(0, Math.cos(phase) * side) * 0.045 * stride;
    const foot: Position = [swing * 0.108 + 0.014, 0.024 + lift, side * 0.035];
    const knee: Position = [foot[0] * 0.54 + 0.024 + lift * 0.35, (hips + foot[1]) * 0.50, foot[2]];
    drawLimb(part, [0, hips, foot[2]], knee, 0.046, TROUSERS);
    drawLimb(part, knee, foot, 0.038, TROUSERS);
    part([foot[0] + 0.021, foot[1] - 0.005, foot[2]], [0.069, 0.026, 0.042], '#2d3844');
    const sleeve = 0.035 + layers * 0.008;
    if (umbrella && side === 1) {
      const elbow: Position = [-0.032, shoulder - 0.084, hand[2]];
      drawLimb(part, [0, shoulder, hand[2]], elbow, sleeve, clothing);
      drawLimb(part, elbow, hand, sleeve, clothing);
      part(hand, [0.033, 0.036, 0.038], SKIN);
    } else {
      const across = side * (0.077 + layers * 0.013);
      drawLimb(part, [0, shoulder, across], [-swing * 0.066 - 0.012, shoulder - 0.126, across], sleeve, clothing);
    }
  }

  if (umbrella) {
    const canopy: Position = [0.049 + Math.sin(phase) * stride * 0.024, (0.60 + bob) * height, hand[2]];
    drawLimb(part, hand, canopy, 0.017, '#3c4752');
    umbrella(canopy, [0.44, 0.24, 0.44], UMBRELLA_COLORS[index % UMBRELLA_COLORS.length], 0.12);
  }
}

export function StreetActivity({ tint, headlamps, grip, outfit, daylight, parkActivity, reducedMotion }: {
  tint: Color;
  headlamps: number;
  grip: number;
  outfit: Outfit;
  daylight: number;
  parkActivity: number;
  reducedMotion: boolean;
}) {
  const actors = useRef<InstancedMesh>(null);
  const umbrellas = useRef<InstancedMesh>(null);
  const [geometry] = useState(() => new BoxGeometry());
  const [umbrellaGeometry] = useState(createUmbrellaGeometry);
  const [paintParts] = useState(createPartPainter);
  const [lampPaint] = useState(() => new Color());
  const movement = useRef({ traffic: createCityTraffic(), seconds: 5, walkingSeconds: 0 });

  useEffect(() => () => {
    geometry.dispose();
    umbrellaGeometry.dispose();
  }, [geometry, umbrellaGeometry]);
  useEffect(() => {
    actors.current?.instanceMatrix.setUsage(DynamicDrawUsage);
    umbrellas.current?.instanceMatrix.setUsage(DynamicDrawUsage);
  }, []);

  useFrame((_, delta) => {
    const mesh = actors.current;
    if (!mesh) return;
    const motion = movement.current;
    // Keep motion tied to elapsed time, with a bound on resuming a hidden tab.
    const step = reducedMotion ? 0 : Math.min(Math.max(delta, 0), 0.10);
    const walkingRate = 0.7 + grip * 0.3;
    motion.seconds += step;
    motion.walkingSeconds += step * walkingRate;
    const signal = streetSignal(motion.seconds);
    const sidewalkCount = Math.round(WALKERS.length * MathUtils.lerp(0.65, 1, daylight) * MathUtils.lerp(0.90, 1, parkActivity));
    const walkers = WALKERS.slice(0, sidewalkCount).map((walker) => ({ walker, pose: walkerPose(walker, motion.walkingSeconds) }));
    if (step > 0) {
      function crossingIsBusy(street: SideStreet) {
        const crossingRadius = 1.12;
        const deadline = motion.walkingSeconds + sideStreetCrossingTime(street, grip) * walkingRate;
        return walkers.some(({ walker, pose }) => {
          if (walker.sidewalk !== street.direction) return false;
          const from = (pose.x - street.crossing.x) * walker.direction;
          if (Math.abs(from) <= crossingRadius) return true;
          if (from > 0) return false;
          const upcoming = walkerPose(walker, deadline);
          return (upcoming.x - street.crossing.x) * walker.direction >= -crossingRadius;
        });
      }

      motion.traffic = advanceCityTraffic(motion.traffic, {
        signal, delta: step, time: motion.seconds, grip, daylight,
        crossingBusy: { 1: crossingIsBusy(parkStreet), [-1]: crossingIsBusy(cityStreet) },
      });
    }

    const { place, commit } = paintParts(mesh, tint);
    const canopies = outfit === 'raincoat' && umbrellas.current ? paintParts(umbrellas.current, tint) : undefined;
    lampPaint.copy(HEADLAMP_OFF).lerp(HEADLAMP_ON, headlamps);
    const blink = Math.floor(motion.seconds * 3) % 2 === 0;
    for (const { street, cars, turning, turnId } of motion.traffic) {
      for (const car of cars) {
        const x = carX(car);
        const heading = streetHeading(x, car.direction);
        const z = streetDepth(x) + car.direction * LANE_OFFSET;
        drawCar(place({ x, z, heading, height: STREET_Y }), car, headlamps, lampPaint, blink && car.id === turnId);
      }
      if (turning && turning.distance < street.length - 1e-8) {
        drawCar(place(street.poseAt(turning.distance)), turning.car, headlamps, lampPaint, blink && turning.distance < 6);
      }
    }

    const pedestrian = (actor: Actor, pose: { phase: number; stride: number }, index: number) => {
      const umbrella = index % 3 !== 1 ? canopies?.place(actor) : undefined;
      drawWalker(place(actor), {
        phase: pose.phase, stride: reducedMotion ? 0 : pose.stride, index, outfit, umbrella,
      });
    };
    for (const [index, { walker, pose }] of walkers.entries()) {
      const z = streetDepth(pose.x) + walker.sidewalk * SIDEWALK_OFFSET + walker.direction * WALKING_LANE_OFFSET;
      const heading = streetHeading(pose.x, walker.direction);
      pedestrian({ x: pose.x, z, heading, height: STREET_Y + 0.034 }, pose, index);
    }
    const parkCount = Math.round(PARK_WALKERS.length * MathUtils.lerp(0.38, 1, daylight) * parkActivity);
    for (const [index, walk] of PARK_WALKERS.slice(0, parkCount).entries()) {
      const pose = parkWalkerPose(walk, motion.walkingSeconds);
      pedestrian({ x: pose.x, z: pose.z, heading: pose.heading, height: PARK_WALKWAY_Y }, pose, WALKERS.length + index);
    }

    for (const direction of [-1, 1]) {
      const x = CROSSING_X - direction * 0.90;
      const z = streetDepth(x) + direction * 0.97;
      const part = place({ x, z, heading: 0, height: STREET_Y });
      part([0, 0.32, 0], [0.038, 0.65, 0.039], '#3f5260');
      part([0, 0.65, 0], [0.088, 0.164, 0.095], '#334653');
      part([0, 0.65 + (signal === 'green' ? -0.045 : signal === 'red' ? 0.045 : 0), 0],
        [0.10, 0.043, 0.10], SIGNAL_PAINT[signal], 0, true);
    }
    commit();
    canopies?.commit();
  });

  return (
    <>
      <instancedMesh ref={actors} args={[geometry, undefined, MAX_PARTS]} count={0} frustumCulled={false}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={umbrellas} name="pedestrian-umbrellas" args={[umbrellaGeometry, undefined, WALKERS.length + PARK_WALKERS.length]}
        visible={outfit === 'raincoat'} count={0} frustumCulled={false}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
    </>
  );
}
