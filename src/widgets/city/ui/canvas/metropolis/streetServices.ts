import { MathUtils } from 'three';
import type { Actor, AddPart } from './actorPainter';
import type { Outfit } from './appearance';
import { walkerShadow } from './contactShadows';
import { courierPose, deliveryLanding } from './courier';
import { FRUIT_TRAYS, type MarketState } from './market';
import { market as marketSite } from './residentRoutes';
import { SIDEWALK_Y } from './street';
import { taxiPassengerPose } from './taxi';
import type { LaneTraffic } from './traffic';
import { drawWalker } from './walkerModel';

export const SERVICE_PEDESTRIANS = 2;
// Landing, receiving hatch and lintel, plus the parcel, tape and label.
export const PARCEL_PARTS = 6;
// The shutter and its handle roll up before the first tray is displayed.
const FRUIT_PER_TRAY = 4;
export const MARKET_PARTS = FRUIT_TRAYS.length * (1 + FRUIT_PER_TRAY);

type ServicePaint = {
  place: (actor: Actor) => AddPart;
  shadow: (actor: Actor) => AddPart;
  outfit: Outfit;
  reducedMotion: boolean;
  market?: MarketState;
};

function drawStall(part: AddPart, { opening, display, supply }: MarketState) {
  const { shopSpan: span } = marketSite;
  if (opening < 1) {
    const height = 0.43 * (1 - opening);
    part([0, 0.60 - height / 2, 0.065], [span * 0.89, height, 0.03], '#4c7771');
    part([0, 0.60 - height, 0.085], [span * 0.90, 0.025, 0.052], '#e6c894');
    return;
  }
  if (supply === 0) {
    // Hang a sold-out sign from the awning until the next delivery.
    part([0, 0.48, 0.26], [0.55, 0.26, 0.032], '#bb4030');
    part([0, 0.48, 0.28], [0.35, 0.056, 0.013], '#fff0d3');
    return;
  }
  for (let i = 0; i < display; i++) {
    const placed = MathUtils.smoothstep(display - i, 0, 1);
    const x = MathUtils.lerp(0.10, (i - 1) * 0.26, placed) * span;
    const height = MathUtils.lerp(0.31, 0.205, placed);
    const z = MathUtils.lerp(0.36, 0.14, placed);
    part([x, height - 0.014, z], [span * 0.22, 0.042, 0.16], '#b77f44');
    for (let fruit = 0; fruit < FRUIT_PER_TRAY; fruit++) {
      const along = x + (fruit - 1.5) * 0.069;
      const back = fruit % 2 === 0;
      const depth = back ? z - 0.024 : z + 0.024;
      const tilt = back ? 0.25 : -0.22;
      part([along, height + 0.034, depth], [0.058, 0.06, 0.064], FRUIT_TRAYS[i], tilt);
    }
  }
}

function drawLanding(part: AddPart) {
  const { width } = deliveryLanding;
  part([0, -0.05, 0], [width, 0.1, 0.56], '#96938a');
  part([width / 2, 0.29, 0], [0.029, 0.58, 0.45], '#475968');
  part([width / 2 - 0.045, 0.6, 0], [0.12, 0.045, 0.49], '#eca94a');
}

function drawParcel(part: AddPart) {
  part([0, 0, 0], [0.16, 0.134, 0.152], '#c98c4d');
  part([0, 0, 0], [0.036, 0.136, 0.154], '#edba79');
  part([-0.04, 0.009, 0.078], [0.041, 0.05, 0.004], '#f7e9be');
}

export function drawStreetServices(traffic: readonly LaneTraffic[], time: number, paint: ServicePaint) {
  const { place, shadow, outfit, reducedMotion } = paint;
  drawLanding(place({ ...deliveryLanding, heading: 0 }));
  if (paint.market) {
    const stall = { x: marketSite.shopCenter, z: marketSite.front, height: SIDEWALK_Y, heading: 0 };
    drawStall(place(stall), paint.market);
  }
  for (const { vehicles, turning } of traffic) {
    for (const car of vehicles) {
      if (car.kind !== 'car' || !car.taxi) {
        continue;
      }
      const pose = taxiPassengerPose(car.taxi, time);
      if (pose) {
        walkerShadow(shadow(pose), pose.sit);
        drawWalker(place(pose), {
          ...pose, index: 6, outfit, stride: reducedMotion ? 0 : pose.stride,
        });
      }
    }

    if (turning?.delivery?.phase !== 'unloading') {
      continue;
    }
    const pose = courierPose(turning.delivery.elapsed);
    walkerShadow(shadow(pose), pose.sit);
    drawWalker(place(pose), {
      ...pose, index: 3, outfit, stride: reducedMotion ? 0 : pose.stride,
    });
    drawParcel(place(pose.parcel));
  }
}
