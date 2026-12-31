import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import {
  BoxGeometry, type Camera, Color, DynamicDrawUsage, Float32BufferAttribute, InstancedMesh,
  type MeshBasicMaterial, SphereGeometry,
} from 'three';
import { CITY_FRAME_PRIORITY, useCityFrame } from '../cityFrame';
import { shadowCasterLayers } from '../citySunlight';
import { projectWind } from '../precipitationFrame';
import { createContactShadowGeometry, sideStreetIncline, vehicleShadow, walkerShadow } from './contactShadows';
import { DOG_PARTS } from './dogModel';
import { gardenBehindCamera } from './gardenModels';
import { residentAction, umbrellaOpening, type VisibleResident } from './residentMotion';
import { createPartPainter, type Actor } from './actorPainter';
import { feedingGesture } from './parkLife';
import { drawParkLife, PARK_BIRDS, PARK_PARTS, PARK_PEOPLE } from './parkModels';
import { drawSidewalkPuddles, PUDDLE_PARTS } from './sidewalkWeather';
import { drawWalker, WALKER_PARTS, type WalkerAction } from './walkerModel';
import type { getCityAppearance, Outfit, Season } from './appearance';
import { PARK_WALKERS, PARK_WALKWAY_Y, parkWalkerPose } from './parkRoutes';
import { PARK_VISITS } from './parkVisitors';
import { boulevardWalkingHeight } from './sideStreet';
import { SIDE_STREET_WALKS, sideStreetWalkerPose } from './sideStreetWalkers';
import { CROSSING_X, STREET_Y, WALKERS, streetDepth, streetHeading } from './street';
import { drawStreetServices, SERVICE_PEDESTRIANS, PARCEL_PARTS, MARKET_PARTS } from './streetServices';
import { createStreetPlayback, isStreetPaused, type StreetSimulation, type SunlightAt } from './streetSimulation';
import { CITY_VEHICLE_COUNT, getCarOnSideStreet, signalsTurn, vehiclePose } from './traffic';
import { occupiedApartments, preparingApartments } from './residents';
import { RESIDENT_COUNT } from './buildings';
import type { WindowLayer } from './windows';
import type { SnowConditions } from './snow';
import type { RoadWeather } from './roadWetness';
import { BICYCLE_PARTS } from './bicycleModel';
import { BUS_PARTS, CAR_PARTS, drawVehicle } from './vehicleModels';

const HEADLAMP_OFF = new Color('#a4b7c1');
const HEADLAMP_ON = new Color('#ffebbe');
const SIGNAL_BULB = {
  green: { offset: -0.045, paint: '#84c8a9' },
  amber: { offset: 0, paint: '#efb678' },
  red: { offset: 0.045, paint: '#e66c64' },
};
const MAX_PEDESTRIANS = WALKERS.length + PARK_WALKERS.length + SIDE_STREET_WALKS.length + RESIDENT_COUNT
  + SERVICE_PEDESTRIANS + PARK_VISITS.length + PARK_PEOPLE;
const MAX_VEHICLE_PARTS = (CITY_VEHICLE_COUNT - 1) * CAR_PARTS + BUS_PARTS;
const MAX_ACTOR_PARTS = MAX_PEDESTRIANS * WALKER_PARTS + BICYCLE_PARTS + PARCEL_PARTS + DOG_PARTS
  + PARK_PARTS + PUDDLE_PARTS + MARKET_PARTS + 6;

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
export type StreetSurfaces = Pick<StreetSimulation, 'snowCover' | 'roadWetness' | 'puddleRain' | 'trafficSeconds' | 'parkLife'>;

type StreetProps = Omit<ReturnType<typeof getCityAppearance>, 'winter' | 'minimumHeadlamps'> & {
  receiveLight: MeshBasicMaterial['onBeforeCompile'];
  vehicleBodiesRef: RefObject<InstancedMesh | null>;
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
  daylight: number;
  windDirection?: number;
  reducedMotion: boolean;
  speed: number;
};

export function StreetActivity(props: StreetProps) {
  const {
    vehicleBodiesRef, seed, steps, speed, reducedMotion, onSeconds,
    sunlightAt, weekend, solarHour, localDay, localHour,
    tint, headlamps, daylight, windows,
    grip, outfit, raining, parkActivity, snow, roadWeather, drawSurfaces,
  } = props;

  const { season, holidaySeason, snowing, downpour, hot, wind = 0 } = props;
  const [advancePlayback] = useState(() => createStreetPlayback(steps));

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
    vehicleBodies: InstancedMesh;
    umbrellas: InstancedMesh | null;
    shadows: InstancedMesh;
    seconds: number;
    opening: number;
    season: Season;
    snowing: boolean;
    holidaySeason: boolean;
    daylight: number;
    cover: number | null;
    wetness: number;
    wind: number;
    windX: number;
    windZ: number;
    tint: Color;
    headlamps: number;
    outfit: Outfit;
    reducedMotion: boolean;
    hideGardenPath: boolean;
  } | null>(null);

  useEffect(() => () => {
    actorGeometry.dispose();
    umbrellaGeometry.dispose();
    shadowGeometry.dispose();
  }, [actorGeometry, umbrellaGeometry, shadowGeometry]);

  useLayoutEffect(() => {
    // Allocate colors before shader preparation so it compiles the instanced-color variant.
    for (const { current: mesh } of [actors, vehicleBodiesRef, umbrellas, shadows]) {
      if (!mesh) {
        continue;
      }
      if (!mesh.instanceColor) {
        mesh.setColorAt(0, new Color());
      }
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.instanceColor?.setUsage(DynamicDrawUsage);
    }
  }, [vehicleBodiesRef]);

  useCityFrame((state, delta) => {
    const mesh = actors.current;
    const vehicleBodies = vehicleBodiesRef.current;
    const shadowMesh = shadows.current;
    const hideGardenPath = mesh?.parent ? gardenBehindCamera(mesh.parent.matrix) : false;
    const width = state?.size.width;
    const height = state?.size.height;
    const paused = isStreetPaused(props);

    // A committed prop change (including a manual step) gets a fresh draw.
    const previous = pausedFrame.current;
    const sameViewport = previous?.width === width && previous?.height === height;
    const samePausedFrame = paused && previous?.props === props && sameViewport
      && painted.current?.hideGardenPath === hideGardenPath;
    if (!mesh || !vehicleBodies || !shadowMesh || samePausedFrame) {
      return;
    }
    pausedFrame.current = paused ? { props, width, height } : null;

    const { frame, elapsed, displaySeconds } = advancePlayback({
      seed,
      steps,
      delta,
      speed,
      reducedMotion,
      grip,
      daylight,
      parkActivity,
      seekShelter: props.seekShelter,
      season,
      holidaySeason,
      snowing,
      downpour,
      hot,
      solarHour,
      localDay,
      localHour,
      weekend,
      sunlightAt,
      snow,
      roadWeather,
      raining,
    });
    onSeconds?.(elapsed, { seconds: displaySeconds, frame, mesh, camera: state.camera });
    drawSurfaces(frame);

    const occupied = occupiedApartments(frame.residents, frame.trafficSeconds, localHour, weekend);
    const preparing = preparingApartments(frame.residents, frame.trafficSeconds);
    windows.update({
      hour: localHour,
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
      && last.vehicleBodies === vehicleBodies
      && last.shadows === shadowMesh
      && last.umbrellas === umbrellaMesh;
    const sameAnimationState = sameMeshes
      && last.seconds === frame.trafficSeconds
      && last.opening === frame.umbrellaOpen;
    const wetness = frame.roadWetness?.amount ?? 0;
    const yaw = wind ? state.camera.rotation.y : 0;
    const drift = projectWind(1, props.windDirection ?? 0, yaw, wind);
    const canReuseActorPaint = sameAnimationState
      && last.hideGardenPath === hideGardenPath
      && last.wind === wind
      && last.windX === drift.x
      && last.windZ === drift.z
      && last.wetness === wetness
      && last.season === season
      && last.snowing === snowing
      && last.holidaySeason === holidaySeason
      && last.daylight === daylight
      && last.cover === frame.snowCover
      && last.tint.equals(tint)
      && last.headlamps === headlamps
      && last.outfit === outfit
      && last.reducedMotion === reducedMotion;
    if (canReuseActorPaint) {
      return;
    }

    const { place, commit } = paintParts(mesh, tint);
    const vehicleParts = paintParts(vehicleBodies, tint);
    const contacts = paintParts(shadowMesh, tint);
    const canopies = umbrellaMesh ? paintParts(umbrellaMesh, tint) : undefined;
    lampPaint.copy(HEADLAMP_OFF).lerp(HEADLAMP_ON, headlamps);

    const blink = Math.floor(frame.trafficSeconds * 3) % 2 === 0;
    for (const lane of frame.traffic) {
      const { vehicles } = lane;
      for (const vehicle of vehicles) {
        const pose = vehiclePose(vehicle);
        vehicleShadow(contacts.place(pose), vehicle);
        const parts = vehicle.kind === 'bicycle' ? place(pose) : vehicleParts.place(pose);
        drawVehicle(parts, vehicle, headlamps, lampPaint, blink && signalsTurn(vehicle));
      }
      const sideStreetCar = getCarOnSideStreet(lane);
      if (!sideStreetCar) {
        continue;
      }

      const { pose, car, distance } = sideStreetCar;
      vehicleShadow(contacts.place(pose), car, sideStreetIncline(lane.street, distance));
      const part = vehicleParts.place(pose);
      drawVehicle(part, car, headlamps, lampPaint, blink && distance < 6);
    }
    const paint = { place, shadow: contacts.place, outfit, reducedMotion };
    drawStreetServices(frame.traffic, frame.trafficSeconds, { ...paint, market: frame.market });
    drawSidewalkPuddles(place, wetness);

    const paintPedestrian = (
      actor: Actor,
      pose: { phase: number; stride: number; sit?: number },
      index: number,
      canopy = 1,
      gesture?: VisibleResident['gesture'],
      action?: WalkerAction,
    ) => {
      const opening = umbrellaOpening(index, frame.umbrellaOpen, canopy);
      const umbrella = opening > 0 && canopies
        ? { paint: canopies.place(actor), opening }
        : undefined;

      walkerShadow(contacts.place(actor), pose.sit);
      drawWalker(place(actor), {
        ...action,
        wind,
        windAlong: drift.x * Math.cos(actor.heading) - drift.z * Math.sin(actor.heading),
        gesture,
        sit: pose.sit,
        phase: pose.phase,
        stride: reducedMotion ? 0 : pose.stride,
        index,
        outfit,
        umbrella,
      });
    };

    for (const { index, walker, pose, sidewalkOffset, shelterUntil } of frame.sidewalkWalkers) {
      const z = streetDepth(pose.x) + sidewalkOffset;
      const heading = streetHeading(pose.x, walker.direction);
      const underRoof = shelterUntil !== undefined && frame.walkingSeconds < shelterUntil;
      const canopy = underRoof ? 0 : 1;
      paintPedestrian({ x: pose.x, z, heading, height: boulevardWalkingHeight(pose.x) }, pose, index, canopy);
    }

    if (!hideGardenPath) {
      for (const index of frame.parkWalkers) {
        const pose = parkWalkerPose(PARK_WALKERS[index], frame.walkingSeconds);
        paintPedestrian(
          { x: pose.x, z: pose.z, heading: pose.heading, height: PARK_WALKWAY_Y },
          pose,
          WALKERS.length + index,
        );
      }
    }

    const sideStreetIndex = WALKERS.length + PARK_WALKERS.length;
    for (const index of frame.sideStreetWalkers) {
      const pose = sideStreetWalkerPose(SIDE_STREET_WALKS[index], frame.walkingSeconds);
      paintPedestrian(pose, pose, sideStreetIndex + index);
    }

    for (const { id, lookIndex, pose, facing, gesture } of frame.walkingResidents) {
      const action = residentAction(frame.residents[id], frame.trafficSeconds);
      const movement = gesture ?? feedingGesture(frame.parkLife, id);
      paintPedestrian({ ...pose, heading: facing }, pose, lookIndex, pose.umbrella, movement, action);
    }

    drawParkLife(frame.parkLife, frame.parkVisitors, { ...paint, hideGardenPath });

    const { offset, paint: bulbPaint } = SIGNAL_BULB[frame.signal];
    for (const direction of [-1, 1]) {
      const x = CROSSING_X - direction * 0.90;
      const z = streetDepth(x) + direction * 0.97;
      const part = place({ x, z, heading: 0, height: STREET_Y });
      part([0, 0.32, 0], [0.038, 0.65, 0.039], '#3f5260');
      part([0, 0.65, 0], [0.088, 0.164, 0.095], '#334653');
      part([0, 0.65 + offset, 0], [0.10, 0.043, 0.10], bulbPaint, 0, true);
    }

    commit();
    vehicleParts.commit();
    canopies?.commit();
    contacts.commit();
    painted.current = {
      mesh,
      vehicleBodies,
      umbrellas: umbrellaMesh,
      shadows: shadowMesh,
      seconds: frame.trafficSeconds,
      opening: frame.umbrellaOpen,
      season,
      snowing,
      holidaySeason,
      daylight,
      cover: frame.snowCover,
      wind,
      windX: drift.x,
      windZ: drift.z,
      wetness,
      tint,
      headlamps,
      outfit,
      reducedMotion,
      hideGardenPath,
    };
  }, { priority: CITY_FRAME_PRIORITY.streetActivity });

  return (
    <>
      <instancedMesh
        ref={actors}
        name="street-actors"
        layers={shadowCasterLayers}
        args={[actorGeometry, undefined, MAX_ACTOR_PARTS]}
        count={0}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} onBeforeCompile={props.receiveLight} />
      </instancedMesh>
      <instancedMesh
        ref={vehicleBodiesRef}
        name="street-vehicle-bodies"
        layers={shadowCasterLayers}
        args={[actorGeometry, undefined, MAX_VEHICLE_PARTS]}
        count={0}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} onBeforeCompile={props.receiveLight} />
      </instancedMesh>
      <instancedMesh
        ref={umbrellas}
        name="pedestrian-umbrellas"
        layers={shadowCasterLayers}
        args={[umbrellaGeometry, undefined, MAX_PEDESTRIANS]}
        count={0}
        frustumCulled={false}
      >
        <meshBasicMaterial vertexColors toneMapped={false} onBeforeCompile={props.receiveLight} />
      </instancedMesh>
      <instancedMesh
        ref={shadows}
        name="street-contact-shadows"
        args={[shadowGeometry, undefined, CITY_VEHICLE_COUNT + MAX_PEDESTRIANS + PARK_BIRDS + 2]}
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
