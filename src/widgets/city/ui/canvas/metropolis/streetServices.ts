import type { Actor, AddPart } from './actorPainter';
import type { Outfit } from './appearance';
import { walkerShadow } from './contactShadows';
import { courierPose, deliveryLanding } from './courier';
import { taxiPassengerPose } from './taxi';
import type { LaneTraffic } from './traffic';
import { drawWalker } from './walkerModel';

export const SERVICE_PEDESTRIANS = 2;
// Landing, receiving hatch and lintel, plus the parcel, tape and label.
export const PARCEL_PARTS = 6;

type ServicePaint = {
  place: (actor: Actor) => AddPart;
  shadow: (actor: Actor) => AddPart;
  outfit: Outfit;
  reducedMotion: boolean;
};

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
