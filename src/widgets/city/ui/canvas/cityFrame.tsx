import { useFrame, type RootState } from '@react-three/fiber/legacy';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Timer } from 'three';

const CityTimer = createContext<Timer | null>(null);

// Higher priorities run first. Shadows and precipitation use the default priority (0).
export const CITY_FRAME_PRIORITY = {
  camera: 4,
  cityFraming: 3,
  skyPass: 2,
  streetActivity: 1,
} as const;

// We request 24 frames per second. Fiber can cap the delta when a demand frame wakes up.
// Sample once per draw so each animation can apply its own limit after a pause.
export function CityFrames({ children }: { children: ReactNode }) {
  const [timer] = useState(() => new Timer());
  useFrame(() => {
    timer.update();
  }, { phase: 'start' });
  return <CityTimer value={timer}>{children}</CityTimer>;
}

export function useCityFrame(
  update: (state: RootState, delta: number) => void,
  options?: { priority: number },
) {
  const timer = useContext(CityTimer);
  if (!timer) {
    throw new Error('useCityFrame requires CityFrames');
  }
  useFrame((state) => update(state, timer.getDelta()), options);
}
