export type WeatherCoordinates = {
  latitude: number;
  longitude: number;
};

export type WeatherCondition =
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'snow'
  | 'thunderstorm';

export type WeatherData = WeatherCoordinates & {
  condition: WeatherCondition;
  temperature: number;
  utcOffsetSeconds?: number;
  humidity: number;
  windSpeed: number;
  weatherCode: number;
  cloudCover?: number;
  cloudCoverLow?: number;
  cloudCoverMid?: number;
  cloudCoverHigh?: number;
  precipitation?: number; // mm/hour equivalent
  windDirection?: number;
};

export type WeatherState = {
  weather: WeatherData | null;
  location: WeatherCoordinates | null;
  status: 'loading' | 'ready' | 'refreshing' | 'stale' | 'unavailable';
  source: 'location' | 'prague' | null;
  updatedAt: number | null;
};
