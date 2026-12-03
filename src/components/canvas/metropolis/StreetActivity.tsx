import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { BoxGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, SphereGeometry } from 'three';
import { createPartPainter, type Actor, type AddPart, type Paint, type Position } from './actorPainter';
import type { Outfit } from './appearance';
import { PARK_WALKERS, PARK_WALKWAY_Y, parkWalkerPose } from './parkRoutes';
import { boulevardWalkingHeight } from './sideStreet';
import { SIDE_STREET_WALKS, sideStreetWalkerPose } from './sideStreetWalkers';
import { CROSSING_X, LANE_OFFSET, SIDEWALK_OFFSET, STREET_Y, WALKERS, streetDepth, streetHeading } from './street';
import { advanceStreetSimulation, createStreetSimulation, type StreetSimulation } from './streetSimulation';
import { CITY_VEHICLE_COUNT, getCarOnSideStreet, vehicleX } from './traffic';
import { BUS_STOP_PASSENGERS } from './transit';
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
const MAX_PEDESTRIANS = WALKERS.length + PARK_WALKERS.length + SIDE_STREET_WALKS.length + BUS_STOP_PASSENGERS.length;
const WALKER_PARTS = 14;
const MAX_PARTS = (CITY_VEHICLE_COUNT - 1) * CAR_PARTS + BUS_PARTS + MAX_PEDESTRIANS * WALKER_PARTS + 6;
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
  const simulation = useRef<StreetSimulation | null>(null);
  const showUmbrellas = outfit === 'raincoat';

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
    const previous = simulation.current ?? createStreetSimulation();
    const frame = advanceStreetSimulation(previous, { delta, reducedMotion, grip, daylight, parkActivity });
    simulation.current = frame;

    const { place, commit } = paintParts(mesh, tint);
    const umbrellaMesh = umbrellas.current;
    const canopies = showUmbrellas && umbrellaMesh ? paintParts(umbrellaMesh, tint) : undefined;
    lampPaint.copy(HEADLAMP_OFF).lerp(HEADLAMP_ON, headlamps);
    const blink = Math.floor(frame.trafficSeconds * 3) % 2 === 0;
    for (const lane of frame.traffic) {
      const { vehicles, turnId } = lane;
      for (const vehicle of vehicles) {
        const x = vehicleX(vehicle);
        const heading = streetHeading(x, vehicle.direction);
        const z = streetDepth(x) + vehicle.direction * LANE_OFFSET;
        drawVehicle(place({ x, z, heading, height: STREET_Y }), vehicle, headlamps, lampPaint, blink && vehicle.id === turnId);
      }
      const sideStreetCar = getCarOnSideStreet(lane);
      if (sideStreetCar) {
        const { pose, car, distance } = sideStreetCar;
        drawVehicle(place(pose), car, headlamps, lampPaint, blink && distance < 6);
      }
    }

    const pedestrian = (actor: Actor, pose: { phase: number; stride: number }, index: number) => {
      const umbrella = index % 3 !== 1 ? canopies?.place(actor) : undefined;
      drawWalker(place(actor), {
        phase: pose.phase, stride: reducedMotion ? 0 : pose.stride, index, outfit, umbrella,
      });
    };
    for (const { index, walker, pose } of frame.sidewalkWalkers) {
      const z = streetDepth(pose.x) + walker.sidewalk * SIDEWALK_OFFSET + walker.direction * WALKING_LANE_OFFSET;
      const heading = streetHeading(pose.x, walker.direction);
      pedestrian({ x: pose.x, z, heading, height: boulevardWalkingHeight(pose.x) }, pose, index);
    }
    for (const [index, walk] of PARK_WALKERS.slice(0, frame.parkWalkerCount).entries()) {
      const pose = parkWalkerPose(walk, frame.walkingSeconds);
      pedestrian({ x: pose.x, z: pose.z, heading: pose.heading, height: PARK_WALKWAY_Y }, pose, WALKERS.length + index);
    }
    const sideStreetIndex = WALKERS.length + PARK_WALKERS.length;
    for (let index = 0; index < frame.sideStreetWalkerCount; index++) {
      const pose = sideStreetWalkerPose(SIDE_STREET_WALKS[index], frame.walkingSeconds);
      pedestrian(pose, pose, sideStreetIndex + index);
    }
    for (const [index, pose] of BUS_STOP_PASSENGERS.entries()) {
      pedestrian(pose, pose, sideStreetIndex + SIDE_STREET_WALKS.length + index);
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
  });

  return (
    <>
      <instancedMesh ref={actors} name="street-actors" args={[geometry, undefined, MAX_PARTS]} count={0} frustumCulled={false}>
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
      <instancedMesh ref={umbrellas} name="pedestrian-umbrellas" args={[umbrellaGeometry, undefined, MAX_PEDESTRIANS]}
        visible={showUmbrellas} count={0} frustumCulled={false}>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </instancedMesh>
    </>
  );
}
