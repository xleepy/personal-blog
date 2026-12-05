import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { BoxGeometry, type Camera, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, MathUtils, SphereGeometry } from 'three';
import { gestureFor } from './gestures';
import { createPartPainter, type Actor, type AddPart, type Paint, type Position } from './actorPainter';
import type { Outfit } from './appearance';
import { PARK_WALKERS, PARK_WALKWAY_Y, parkWalkerPose } from './parkRoutes';
import { boulevardWalkingHeight } from './sideStreet';
import { SIDE_STREET_WALKS, sideStreetWalkerPose } from './sideStreetWalkers';
import { CROSSING_X, STREET_Y, WALKERS, boulevardVehiclePose, streetDepth, streetHeading } from './street';
import { advanceStreetSimulation, createStreetSimulation, INITIAL_TRAFFIC_SECONDS, type StreetSimulation, type SunlightAt } from './streetSimulation';
import { CITY_VEHICLE_COUNT, getCarOnSideStreet, vehicleX } from './traffic';
import { occupiedApartments, preparingApartments } from './residents';
import { RESIDENT_COUNT } from './buildings';
import type { WindowLayer } from './windows';
import type { SnowConditions } from './snow';
import { BUS_PARTS, CAR_PARTS, drawVehicle } from './vehicleModels';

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
const SIGNAL_BULB = {
  green: { offset: -0.045, paint: '#84c8a9' },
  amber: { offset: 0, paint: '#efb678' },
  red: { offset: 0.045, paint: '#e66c64' },
};
const MAX_PEDESTRIANS = WALKERS.length + PARK_WALKERS.length + SIDE_STREET_WALKS.length + RESIDENT_COUNT;
// Allow a coat, scarf, hat, folding umbrella and a gesturing arm at the same time.
const WALKER_PARTS = 17;
const MAX_PARTS = (CITY_VEHICLE_COUNT - 1) * CAR_PARTS + BUS_PARTS + MAX_PEDESTRIANS * WALKER_PARTS + 6;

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

function drawLimb(part: AddPart, start: Position, end: Position, width: number, paint: Paint) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  part([(start[0] + end[0]) / 2, (start[1] + end[1]) / 2, start[2]],
    [width, Math.hypot(dx, dy), width], paint, Math.atan2(-dx, dy));
}

function drawWalker(part: AddPart, { phase, stride, index, outfit, umbrella, sit = 0, gesture }: {
  gesture?: ReturnType<typeof gestureFor>;
  sit?: number;
  phase: number;
  stride: number;
  index: number;
  outfit: Outfit;
  umbrella?: { paint: AddPart; opening: number };
}) {
  const height = 0.94 + (index % 4) * 0.06;
  const bob = (1 - Math.cos(phase * 2)) * 0.009 * stride - sit * 0.10 / height;
  const hips = (0.25 + bob) * height;
  const shoulder = (0.37 + bob) * height;
  const colors = CLOTHES[outfit];
  const clothing = colors[index % colors.length];
  const layers = outfit === 'shirt' ? 0 : 1;
  const hem = hips - layers * 0.053;
  const hand: Position = [0.105, shoulder - 0.034, 0.092];
  part([0, (shoulder + hem) / 2, 0], [0.082 + layers * 0.021, shoulder - hem + 0.036, 0.133 + layers * 0.031],
    clothing, -stride * 0.08);
  const nod = gesture?.nod ?? 0;
  const head = 0.015 + nod * 0.023;
  const headY = (0.446 + bob) * height - nod * 0.012;
  part([head, headY, 0], [0.087, 0.090 * height, 0.089], SKIN, -nod * 0.24);
  if (outfit === 'coat') {
    const knit = KNITWEAR[index % KNITWEAR.length];
    part([head - 0.009, headY + 0.044 * height, 0], [0.103, 0.051 * height, 0.108], knit);
    part([0.020, (0.392 + bob) * height, 0], [0.103, 0.027, 0.113], knit);
  } else if (outfit === 'raincoat' && !umbrella) {
    part([head - 0.041, headY + 0.010 * height, 0], [0.097, 0.116 * height, 0.111], clothing);
  } else {
    part([head - 0.020, headY + 0.034 * height, 0], [0.083, 0.032 * height, 0.086], '#4a3e45');
  }

  const gesturingSide = umbrella || (gesture && Math.cos(gesture.heading) < 0) ? -1 : 1;
  for (const side of [-1, 1]) {
    const swing = Math.sin(phase) * stride * side;
    const lift = Math.max(0, Math.cos(phase) * side) * 0.045 * stride;
    const foot: Position = [MathUtils.lerp(swing * 0.108 + 0.014, 0.17, sit), 0.024 + lift, side * 0.035];
    const knee: Position = [MathUtils.lerp(foot[0] * 0.54 + 0.024 + lift * 0.35, 0.13, sit),
      MathUtils.lerp((hips + foot[1]) * 0.50, hips, sit), foot[2]];
    drawLimb(part, [0, hips, foot[2]], knee, 0.046, TROUSERS);
    drawLimb(part, knee, foot, 0.038, TROUSERS);
    part([foot[0] + 0.021, foot[1] - 0.005, foot[2]], [0.069, 0.026, 0.042], '#2d3844');
    const sleeve = 0.035 + layers * 0.008;
    if (side === gesturingSide && gesture?.lift) {
      const across = side * (0.077 + layers * 0.013);
      const angle = gesture.lift * 2.3;
      const elbow: Position = [0.10 * Math.sin(angle), shoulder - 0.10 * Math.cos(angle), across];
      const forearm = angle + gesture.lift * 0.9;
      const palm: Position = [elbow[0] + 0.09 * Math.sin(forearm), elbow[1] - 0.09 * Math.cos(forearm), across];
      drawLimb(part, [0, shoulder, across], elbow, sleeve, clothing);
      drawLimb(part, elbow, palm, sleeve, clothing);
      part(palm, [0.042, 0.045, 0.042], SKIN);
      continue;
    }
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
    const width = 0.44 * umbrella.opening;
    umbrella.paint(canopy, [width, 0.24, width], UMBRELLA_COLORS[index % UMBRELLA_COLORS.length], 0.12);
  }
}

export type StreetReading = { seconds: number; frame: StreetSimulation; mesh: InstancedMesh; camera: Camera };
export type StreetObserver = (elapsed: number, reading: StreetReading) => void;

type StreetProps = {
  seed?: number;
  steps: number;
  weekend: boolean;
  onSeconds?: StreetObserver;
  sunlightAt?: SunlightAt;
  snow: SnowConditions;
  drawSnow: (cover: number) => void;
  windows: ReturnType<WindowLayer['build']>;
  solarHour: number;
  tint: Color;
  headlamps: number;
  grip: number;
  outfit: Outfit;
  raining: boolean;
  daylight: number;
  parkActivity: number;
  reducedMotion: boolean;
  speed: number;
};

export function StreetActivity(props: StreetProps) {
  const {
    seed, steps, onSeconds, sunlightAt, weekend, windows, solarHour, tint, headlamps, grip, outfit,
    raining, daylight, parkActivity, reducedMotion, speed, snow, drawSnow,
  } = props;
  const pausedFrame = useRef<{ props: StreetProps; width?: number; height?: number } | null>(null);
  const actors = useRef<InstancedMesh>(null);
  const umbrellas = useRef<InstancedMesh>(null);
  const [geometry] = useState(() => new BoxGeometry());
  const [umbrellaGeometry] = useState(createUmbrellaGeometry);
  const [paintParts] = useState(createPartPainter);
  const [lampPaint] = useState(() => new Color());
  const painted = useRef<{
    mesh: InstancedMesh; umbrellas: InstancedMesh | null; seconds: number; opening: number;
    tint: Color; headlamps: number; outfit: Outfit; reducedMotion: boolean;
  } | null>(null);
  const consumedSteps = useRef(steps);
  const simulation = useRef<StreetSimulation | null>(null);

  useEffect(() => () => {
    geometry.dispose();
    umbrellaGeometry.dispose();
  }, [geometry, umbrellaGeometry]);
  useEffect(() => {
    actors.current?.instanceMatrix.setUsage(DynamicDrawUsage);
    umbrellas.current?.instanceMatrix.setUsage(DynamicDrawUsage);
  }, []);

  useFrame((state, delta) => {
    const mesh = actors.current;
    const paused = speed === 0 || reducedMotion;
    // A committed prop change (including a manual step) gets a fresh draw.
    const previous = pausedFrame.current;
    const sameViewport = previous?.width === state?.size.width && previous?.height === state?.size.height;
    if (!mesh || (paused && previous?.props === props && sameViewport)) {
      return;
    }
    pausedFrame.current = paused ? { props, width: state?.size.width, height: state?.size.height } : null;
    let frame = simulation.current ?? createStreetSimulation(seed ?? Math.floor(Math.random() * 1_000_000), {
      daylight, parkActivity, raining, solarHour, weekend,
    });
    const conditions = { grip, daylight, parkActivity, solarHour, weekend, sunlightAt, snow, raining };
    frame = advanceStreetSimulation(frame, { ...conditions, delta, speed, reducedMotion });
    while (consumedSteps.current < steps) {
      frame = advanceStreetSimulation(frame, { ...conditions, delta: 0.1, speed: 1, reducedMotion: false });
      consumedSteps.current++;
    }
    simulation.current = frame;
    const elapsed = frame.trafficSeconds - INITIAL_TRAFFIC_SECONDS;
    const interval = sunlightAt ? 0.1 : 1;
    const sampled = Math.floor((elapsed + 1e-9) / interval) * interval;
    const display = Number((paused ? elapsed : sampled).toFixed(3));
    onSeconds?.(elapsed, { seconds: display, frame, mesh, camera: state.camera });
    drawSnow(frame.snowCover ?? 0);
    const occupied = occupiedApartments(frame.residents, frame.trafficSeconds, solarHour, weekend);
    const preparing = preparingApartments(frame.residents, frame.trafficSeconds);
    windows.update({ hour: solarHour, seconds: frame.trafficSeconds, occupied, preparing, weekend, darkness: 1 - daylight, tint });

    const umbrellaMesh = umbrellas.current;
    const last = painted.current;
    if (last && last.mesh === mesh && last.umbrellas === umbrellaMesh && last.seconds === frame.trafficSeconds
      && last.opening === frame.umbrellaOpen && last.tint.equals(tint) && last.headlamps === headlamps
      && last.outfit === outfit && last.reducedMotion === reducedMotion) {
      return;
    }
    const { place, commit } = paintParts(mesh, tint);
    const canopies = umbrellaMesh ? paintParts(umbrellaMesh, tint) : undefined;
    lampPaint.copy(HEADLAMP_OFF).lerp(HEADLAMP_ON, headlamps);
    const blink = Math.floor(frame.trafficSeconds * 3) % 2 === 0;
    for (const lane of frame.traffic) {
      const { vehicles } = lane;
      for (const vehicle of vehicles) {
        const pose = boulevardVehiclePose(vehicleX(vehicle), vehicle.direction);
        drawVehicle(place(pose), vehicle, headlamps, lampPaint, blink && vehicle.kind === 'car' && vehicle.route === 'turn');
      }
      const sideStreetCar = getCarOnSideStreet(lane);
      if (sideStreetCar) {
        const { pose, car, distance } = sideStreetCar;
        drawVehicle(place(pose), car, headlamps, lampPaint, blink && distance < 6);
      }
    }

    const pedestrian = (
      actor: Actor, pose: { phase: number; stride: number; sit?: number }, index: number, canopy = 1,
      gesture?: ReturnType<typeof gestureFor>,
    ) => {
      const delay = (index % 5) * 0.15;
      const opening = canopy * MathUtils.smoothstep(frame.umbrellaOpen, delay, delay + 0.4);
      const umbrella = index % 3 !== 1 && opening > 0 && canopies
        ? { paint: canopies.place(actor), opening }
        : undefined;
      drawWalker(place(gesture ? { ...actor, heading: gesture.heading } : actor), {
        gesture,
        sit: pose.sit, phase: pose.phase, stride: reducedMotion ? 0 : pose.stride, index, outfit, umbrella,
      });
    };
    for (const { index, walker, pose, sidewalkOffset } of frame.sidewalkWalkers) {
      const z = streetDepth(pose.x) + sidewalkOffset;
      const heading = streetHeading(pose.x, walker.direction);
      pedestrian({ x: pose.x, z, heading, height: boulevardWalkingHeight(pose.x) }, pose, index);
    }
    for (const index of frame.parkWalkers) {
      const pose = parkWalkerPose(PARK_WALKERS[index], frame.walkingSeconds);
      pedestrian({ x: pose.x, z: pose.z, heading: pose.heading, height: PARK_WALKWAY_Y }, pose, WALKERS.length + index);
    }
    const sideStreetIndex = WALKERS.length + PARK_WALKERS.length;
    for (const index of frame.sideStreetWalkers) {
      const pose = sideStreetWalkerPose(SIDE_STREET_WALKS[index], frame.walkingSeconds);
      pedestrian(pose, pose, sideStreetIndex + index);
    }
    for (const walker of frame.walkingResidents) {
      const { id, pose } = walker;
      const gesture = gestureFor(walker, frame.walkingResidents, frame.social.active, frame.trafficSeconds, reducedMotion);
      pedestrian(pose, pose, sideStreetIndex + SIDE_STREET_WALKS.length + id, pose.umbrella, gesture);
    }

    const { offset, paint } = SIGNAL_BULB[frame.signal];
    for (const direction of [-1, 1]) {
      const x = CROSSING_X - direction * 0.90;
      const z = streetDepth(x) + direction * 0.97;
      const part = place({ x, z, heading: 0, height: STREET_Y });
      part([0, 0.32, 0], [0.038, 0.65, 0.039], '#3f5260');
      part([0, 0.65, 0], [0.088, 0.164, 0.095], '#334653');
      part([0, 0.65 + offset, 0], [0.10, 0.043, 0.10], paint, 0, true);
    }
    commit();
    canopies?.commit();
    painted.current = {
      mesh, umbrellas: umbrellaMesh, seconds: frame.trafficSeconds, opening: frame.umbrellaOpen,
      tint, headlamps, outfit, reducedMotion,
    };
  });

  return (
    <>
      <instancedMesh
        ref={actors}
        name="street-actors"
        args={[geometry, undefined, MAX_PARTS]}
        count={0}
        frustumCulled={false}
      >
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh
        ref={umbrellas}
        name="pedestrian-umbrellas"
        args={[umbrellaGeometry, undefined, MAX_PEDESTRIANS]}
        count={0}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
    </>
  );
}
