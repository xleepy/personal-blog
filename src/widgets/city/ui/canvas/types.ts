export type CloudProfile = 'cumulus' | 'stratus' | 'stratus-fractus' | 'stratus-undulatus'
  | 'stratus-translucidus' | 'stratocumulus' | 'cirrus' | 'mixed';

export type Precipitation = 'none' | 'rain' | 'snow';

export type TimeOfDay = 'night' | 'sunrise' | 'morning' | 'midday' | 'afternoon' | 'sunset' | 'dusk';

export type TimeVisuals = {
  skyColor: string;
  zenithColor: string;
  horizonColor: string;
  sunGlowColor: string;
  sunPosition: [number, number, number];
  ambientIntensity: number;
  cloudTint: string;
};
