import { Color, MathUtils } from 'three';
import { APARTMENTS_PER_HOME, HOMES, TOWERS, seed } from './buildings';
import { MeshBuilder } from './meshBuilder';

type Lighting = { hour: number; seconds: number; occupied: number; preparing?: number; weekend?: boolean; darkness: number; tint: Color };

type WindowFace = {
  building: number; floor: number; column: number; columns: number;
  x: number; y: number; z: number; halfWindow: number; height?: number;
  glass: Color; light: Color;
};

function roomSchedule({ building, floor, column, columns }: WindowFace) {
  const home = HOMES.findIndex(({ block }) => block + TOWERS.length === building);
  const apartment = Math.floor(column * 2 / columns);
  const resident = home >= 0 && floor < 2 ? home * APARTMENTS_PER_HOME + floor * 2 + apartment : null;
  const office = building < TOWERS.length && building % 3 !== 0;
  const room = building * 997 + floor * 23 + column;
  const unit = office ? 0 : apartment;
  const household = building * 997 + floor * 23 + unit;
  const wakes = 5.4 + seed(household + 1) * 3;
  const sleeps = 21 + seed(household + 2) * 5;
  const shiftEnd = 17 + seed(household + 3) * 5;
  const nightShift = seed(household + 4) < 0.065;
  const firstColumn = Math.ceil(apartment * columns / 2);
  const roomCount = Math.ceil((apartment + 1) * columns / 2) - firstColumn;
  const roomIndex = column - firstColumn;
  const switchInterval = 38 + seed(room + 5) * 110;
  const threshold = seed(room + 6) * 0.65;
  return (hour: number, seconds: number, occupied: number, preparing: number, weekend: boolean) => {
    const awake = hour >= wakes ? hour < sleeps : hour + 24 < sleeps;
    if (resident !== null) {
      if (!(occupied & (1 << resident))) {
        return false;
      }
      // The hallway lights up while someone gets ready or has just come home.
      if ((preparing & (1 << resident)) && roomIndex === 0) {
        return true;
      }
      const visit = (seconds + household) / 34;
      const current = Math.floor(visit);
      const inCurrentRoom = roomIndex === current % roomCount;
      if (inCurrentRoom) {
        return true;
      }

      const justChangedRooms = visit - current < 0.1;
      return justChangedRooms && roomIndex === (current + roomCount - 1) % roomCount;
    }
    const working = !weekend && hour >= wakes && hour < shiftEnd;
    const active = office ? working : awake;
    if (!nightShift && !active) {
      return false;
    }
    // Occupants move between rooms on independent schedules.
    const interval = Math.floor(seconds / switchInterval + seed(room));
    return seed(room + interval * 37) > 0.22 + threshold;
  };
}

export class WindowLayer {
  private readonly mesh = new MeshBuilder();
  private readonly rooms: { glass: Color; light: Color; lit: ReturnType<typeof roomSchedule> }[] = [];

  add(face: WindowFace) {
    const { x, y, z, halfWindow, height = 0.13, glass, light } = face;
    this.mesh.quad([x - halfWindow, y, z], [x + halfWindow, y, z],
      [x + halfWindow, y + height, z], [x - halfWindow, y + height, z], glass);
    this.rooms.push({ glass, light, lit: roomSchedule(face) });
  }

  build() {
    const geometry = this.mesh.build();
    const colors = geometry.getAttribute('color');
    const rooms = this.rooms;
    const color = new Color();
    // MeshBuilder emits two triangles per pane. Darken the lower edge of
    // the glass to suggest sky reflections without a reflection pass.
    const shade = [0.57, 0.57, 1, 0.57, 1, 1];
    const lastTint = new Color();
    let lastSecond = -1;
    let lastHour = -1;
    let lastOccupied = -1;
    let lastPreparing = -1;
    let lastWeekend = false;
    let lastGlow = -1;
    return {
      geometry,
      update({ hour, seconds, occupied, preparing = 0, weekend = false, darkness, tint }: Lighting) {
        const second = Math.floor(seconds);
        const glow = MathUtils.smoothstep(darkness, 0.05, 0.92) * 0.88;
        const roomScheduleUnchanged = second === lastSecond
          && hour === lastHour
          && occupied === lastOccupied
          && preparing === lastPreparing
          && weekend === lastWeekend;
        const lightingUnchanged = glow === lastGlow
          && (glow === 0 || roomScheduleUnchanged)
          && tint.equals(lastTint);
        if (lightingUnchanged) {
          return;
        }
        lastSecond = second;
        lastHour = hour;
        lastOccupied = occupied;
        lastPreparing = preparing;
        lastWeekend = weekend;
        lastGlow = glow;
        lastTint.copy(tint);
        rooms.forEach(({ glass, light, lit }, index) => {
          color.copy(glass).multiply(tint);
          if (glow && lit(hour, second, occupied, preparing, weekend)) {
            color.lerp(light, glow);
          }
          for (let corner = 0; corner < shade.length; corner++) {
            const lightness = shade[corner];
            colors.setXYZ(index * 6 + corner, color.r * lightness, color.g * lightness, color.b * lightness);
          }
        });
        colors.needsUpdate = true;
      },
    };
  }
}
