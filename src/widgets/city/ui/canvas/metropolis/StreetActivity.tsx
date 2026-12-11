import { useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import { BoxGeometry, type Camera, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh, MathUtils, SphereGeometry } from 'three';
import { createContactShadowGeometry, sideStreetIncline, vehicleShadow, walkerShadow } from './contactShadows';
import { gestureFor } from './gestures';
import { createPartPainter, type Actor } from './actorPainter';
import { drawWalker, WALKER_PARTS } from './walkerModel';
import type { Outfit } from './appearance';
import { PARK_WALKERS, PARK_WALKWAY_Y, parkWalkerPose } from './parkRoutes';
import { boulevardWalkingHeight } from './sideStreet';
import { SIDE_STREET_WALKS, sideStreetWalkerPose } from './sideStreetWalkers';
import { CROSSING_X, STREET_Y, WALKERS, boulevardVehiclePose, streetDepth, streetHeading } from './street';
import { advanceStreetSimulation, createStreetSimulation, INITIAL_TRAFFIC_SECONDS, type StreetSimulation, type SunlightAt } from './streetSimulation';
import { CITY_VEHICLE_COUNT, getCarOnSideStreet, signalsTurn, vehicleX } from './traffic';
import { occupiedApartments, preparingApartments } from './residents';
import { RESIDENT_COUNT } from './buildings';
import type { WindowLayer } from './windows';
import type { SnowConditions } from './snow';
import type { RoadWeather } from './roadWetness';
import { BICYCLE_PARTS } from './bicycleModel';
import { BUS_PARTS, CAR_PARTS, CARGO_PARTS, drawDeliveryCargo, drawVehicle } from './vehicleModels';

const HEADLAMP_OFF = new Color('#a4b7c1');
const HEADLAMP_ON = new Color('#ffebbe');
const SIGNAL_BULB = {
  green: { offset: -0.045, paint: '#84c8a9' },
  amber: { offset: 0, paint: '#efb678' },
  red: { offset: 0.045, paint: '#e66c64' },
};
const MAX_PEDESTRIANS = WALKERS.length + PARK_WALKERS.length + SIDE_STREET_WALKS.length + RESIDENT_COUNT;
// One slot can hold a bicycle in place of a car. The bus has its own slot.
const MAX_VEHICLE_PARTS = (CITY_VEHICLE_COUNT - 2) * CAR_PARTS + BICYCLE_PARTS + BUS_PARTS + CARGO_PARTS;
const MAX_PARTS = MAX_VEHICLE_PARTS + MAX_PEDESTRIANS * WALKER_PARTS + 6;

// The unlit material keeps the city's time-of-day tint. Shade the faces of the
// shared box once so even small, single-colour parts have a readable silhouette.
function createActorGeometry() {
  const geometry = new BoxGeometry();
  const normals = geometry.attributes.normal;
  const colors: number[] = [];
  for (let index = 0; index < normals.count; index++) {
    const shade = 0.87 + normals.getY(index) * 0.21 + normals.getX(index) * 0.13;
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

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

export type StreetReading = { seconds: number; frame: StreetSimulation; mesh: InstancedMesh; camera: Camera };
export type StreetObserver = (elapsed: number, reading: StreetReading) => void;
export type StreetSurfaces = Pick<StreetSimulation, 'snowCover' | 'roadWetness' | 'puddleRain' | 'trafficSeconds'>;

type StreetProps = {
  seed?: number;
  steps: number;
  weekend: boolean;
  onSeconds?: StreetObserver;
  sunlightAt?: SunlightAt;
  snow: SnowConditions;
  roadWeather: RoadWeather;
  drawSurfaces: (frame: StreetSurfaces) => void;
  windows: ReturnType<WindowLayer['build']>;
  solarHour: number;
  localDay: number;
  localHour: number;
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
    seed, steps, speed, reducedMotion, onSeconds,
    sunlightAt, weekend, solarHour, localDay, localHour,
    tint, headlamps, daylight, windows,
    grip, outfit, raining, parkActivity, snow, roadWeather, drawSurfaces,
  } = props;

  const consumedSteps = useRef(steps);
  const simulation = useRef<StreetSimulation | null>(null);

  const actors = useRef<InstancedMesh>(null);
  const umbrellas = useRef<InstancedMesh>(null);
  const shadows = useRef<InstancedMesh>(null);

  const [shadowGeometry] = useState(createContactShadowGeometry);
  const [actorGeometry] = useState(createActorGeometry);
  const [umbrellaGeometry] = useState(createUmbrellaGeometry);
  const [paintParts] = useState(createPartPainter);
  const [lampPaint] = useState(() => new Color());

  const pausedFrame = useRef<{ props: StreetProps; width?: number; height?: number } | null>(null);
  const painted = useRef<{
    mesh: InstancedMesh;
    umbrellas: InstancedMesh | null;
    shadows: InstancedMesh;
    seconds: number;
    opening: number;
    tint: Color;
    headlamps: number;
    outfit: Outfit;
    reducedMotion: boolean;
  } | null>(null);

  useEffect(() => () => {
    actorGeometry.dispose();
    umbrellaGeometry.dispose();
    shadowGeometry.dispose();
  }, [actorGeometry, umbrellaGeometry, shadowGeometry]);

  useEffect(() => {
    shadows.current?.instanceMatrix.setUsage(DynamicDrawUsage);
    actors.current?.instanceMatrix.setUsage(DynamicDrawUsage);
    umbrellas.current?.instanceMatrix.setUsage(DynamicDrawUsage);
  }, []);

  useFrame((state, delta) => {
    const mesh = actors.current;
    const shadowMesh = shadows.current;
    const width = state?.size.width;
    const height = state?.size.height;
    const paused = speed === 0 || reducedMotion;

    // A committed prop change (including a manual step) gets a fresh draw.
    const previous = pausedFrame.current;
    const sameViewport = previous?.width === width && previous?.height === height;
    const samePausedFrame = paused && previous?.props === props && sameViewport;
    if (!mesh || !shadowMesh || samePausedFrame) {
      return;
    }
    pausedFrame.current = paused ? { props, width, height } : null;

    let frame = simulation.current ?? createStreetSimulation(
      seed ?? Math.floor(Math.random() * 1_000_000),
      { daylight, parkActivity, raining, localHour, weekend },
    );
    const conditions = {
      grip,
      daylight,
      parkActivity,
      solarHour,
      localDay,
      localHour,
      weekend,
      sunlightAt,
      snow,
      roadWeather,
      raining,
    };
    frame = advanceStreetSimulation(frame, { ...conditions, delta, speed, reducedMotion });
    while (consumedSteps.current < steps) {
      frame = advanceStreetSimulation(frame, { ...conditions, delta: 0.1, speed: 1, reducedMotion: false });
      consumedSteps.current++;
    }
    simulation.current = frame;

    const elapsed = frame.trafficSeconds - INITIAL_TRAFFIC_SECONDS;
    const clockInterval = sunlightAt ? 0.1 : 1;
    const sampledTime = Math.floor((elapsed + 1e-9) / clockInterval) * clockInterval;
    const displaySeconds = Number((paused ? elapsed : sampledTime).toFixed(3));
    onSeconds?.(elapsed, { seconds: displaySeconds, frame, mesh, camera: state.camera });
    drawSurfaces(frame);

    const occupied = occupiedApartments(frame.residents, frame.trafficSeconds, localHour, weekend);
    const preparing = preparingApartments(frame.residents, frame.trafficSeconds);
    windows.update({
      hour: solarHour,
      seconds: frame.trafficSeconds,
      occupied,
      preparing,
      weekend,
      darkness: 1 - daylight,
      tint,
    });

    const umbrellaMesh = umbrellas.current;
    const last = painted.current;
    const sameMeshes = last !== null
      && last.mesh === mesh
      && last.shadows === shadowMesh
      && last.umbrellas === umbrellaMesh;
    const sameAnimationState = sameMeshes
      && last.seconds === frame.trafficSeconds
      && last.opening === frame.umbrellaOpen;
    const canReuseActorPaint = sameAnimationState
      && last.tint.equals(tint)
      && last.headlamps === headlamps
      && last.outfit === outfit
      && last.reducedMotion === reducedMotion;
    if (canReuseActorPaint) {
      return;
    }

    const { place, commit } = paintParts(mesh, tint);
    const contacts = paintParts(shadowMesh, tint);
    const canopies = umbrellaMesh ? paintParts(umbrellaMesh, tint) : undefined;
    lampPaint.copy(HEADLAMP_OFF).lerp(HEADLAMP_ON, headlamps);

    const blink = Math.floor(frame.trafficSeconds * 3) % 2 === 0;
    for (const lane of frame.traffic) {
      const { vehicles } = lane;
      for (const vehicle of vehicles) {
        const pose = boulevardVehiclePose(vehicleX(vehicle), vehicle.direction);
        vehicleShadow(contacts.place(pose), vehicle);
        drawVehicle(place(pose), vehicle, headlamps, lampPaint, blink && signalsTurn(vehicle));
      }
      const sideStreetCar = getCarOnSideStreet(lane);
      if (sideStreetCar) {
        const { pose, car, distance, delivery } = sideStreetCar;
        vehicleShadow(contacts.place(pose), car, sideStreetIncline(lane.street, distance));
        const part = place(pose);
        drawVehicle(part, car, headlamps, lampPaint, blink && distance < 6);
        if (delivery?.phase === 'unloading') {
          drawDeliveryCargo(part);
        }
      }
    }

    const paintPedestrian = (
      actor: Actor,
      pose: { phase: number; stride: number; sit?: number },
      index: number,
      canopy = 1,
      gesture?: ReturnType<typeof gestureFor>,
    ) => {
      const delay = (index % 5) * 0.15;
      const opening = canopy * MathUtils.smoothstep(frame.umbrellaOpen, delay, delay + 0.4);
      const facing = gesture ? { ...actor, heading: gesture.heading } : actor;
      const carriesUmbrella = index % 3 !== 1;
      const showUmbrella = carriesUmbrella && opening > 0;
      const umbrella = showUmbrella && canopies
        ? { paint: canopies.place(facing), opening }
        : undefined;

      walkerShadow(contacts.place(facing), pose.sit);
      drawWalker(place(facing), {
        gesture,
        sit: pose.sit,
        phase: pose.phase,
        stride: reducedMotion ? 0 : pose.stride,
        index,
        outfit,
        umbrella,
      });
    };

    for (const { index, walker, pose, sidewalkOffset } of frame.sidewalkWalkers) {
      const z = streetDepth(pose.x) + sidewalkOffset;
      const heading = streetHeading(pose.x, walker.direction);
      paintPedestrian({ x: pose.x, z, heading, height: boulevardWalkingHeight(pose.x) }, pose, index);
    }

    for (const index of frame.parkWalkers) {
      const pose = parkWalkerPose(PARK_WALKERS[index], frame.walkingSeconds);
      paintPedestrian(
        { x: pose.x, z: pose.z, heading: pose.heading, height: PARK_WALKWAY_Y },
        pose,
        WALKERS.length + index,
      );
    }

    const sideStreetIndex = WALKERS.length + PARK_WALKERS.length;
    for (const index of frame.sideStreetWalkers) {
      const pose = sideStreetWalkerPose(SIDE_STREET_WALKS[index], frame.walkingSeconds);
      paintPedestrian(pose, pose, sideStreetIndex + index);
    }

    for (const walker of frame.walkingResidents) {
      const { id, pose } = walker;
      const gesture = gestureFor(walker, frame.walkingResidents, frame.social.active, frame.trafficSeconds, reducedMotion);
      paintPedestrian(pose, pose, sideStreetIndex + SIDE_STREET_WALKS.length + id, pose.umbrella, gesture);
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
    contacts.commit();
    painted.current = {
      mesh,
      umbrellas: umbrellaMesh,
      shadows: shadowMesh,
      seconds: frame.trafficSeconds,
      opening: frame.umbrellaOpen,
      tint,
      headlamps,
      outfit,
      reducedMotion,
    };
  });

  return (
    <>
      <instancedMesh
        ref={actors}
        name="street-actors"
        args={[actorGeometry, undefined, MAX_PARTS]}
        count={0}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} />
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
      <instancedMesh
        ref={shadows}
        name="street-contact-shadows"
        args={[shadowGeometry, undefined, CITY_VEHICLE_COUNT + MAX_PEDESTRIANS]}
        count={0}
        frustumCulled={false}
      >
        <meshBasicMaterial
          vertexColors
          transparent
          opacity={0.32}
          depthWrite={false}
          toneMapped={false}
        />
      </instancedMesh>
    </>
  );
}
