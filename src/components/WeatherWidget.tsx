'use client';
import {
  Cloud,
  CloudDrizzle,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Sun,
  Wind,
  type Icon as FeatherIcon,
} from 'react-feather';
import { useWeather, type WeatherCondition } from '@/hooks/useWeather';

const ICON_MAP: Record<WeatherCondition, FeatherIcon> = {
  clear: Sun,
  'partly-cloudy': Cloud,
  overcast: Cloud,
  fog: Wind,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  thunderstorm: CloudLightning,
};

const LABEL_MAP: Record<WeatherCondition, string> = {
  clear: 'Clear',
  'partly-cloudy': 'Partly cloudy',
  overcast: 'Overcast',
  fog: 'Fog',
  drizzle: 'Drizzle',
  rain: 'Rain',
  snow: 'Snow',
  thunderstorm: 'Thunderstorm',
};

function weatherLabel({ weather, status, source }: ReturnType<typeof useWeather>) {
  if (!weather) {
    return status === 'unavailable' ? 'Weather unavailable' : 'Loading weather…';
  }

  const parts = [LABEL_MAP[weather.condition]];
  if (status === 'stale') {
    parts.push('Stale');
  }
  if (status === 'refreshing') {
    parts.push('Refreshing…');
  }
  if (source === 'prague') {
    parts.push('Prague fallback');
  }
  return parts.join(' · ');
}

export default function WeatherWidget() {
  const forecast = useWeather();
  const { weather, status } = forecast;
  const Icon = weather ? ICON_MAP[weather.condition] : Cloud;
  const label = weatherLabel(forecast);
  const temperature = weather ? Math.round(weather.temperature) : null;
  const staleMark = status === 'stale' ? '*' : '';
  const reading = temperature === null ? '—°' : `${temperature}°C${staleMark}`;

  return (
    <div
      className="win98-weather-tray"
      role="status"
      title={label}
      aria-label={`${temperature !== null ? `${temperature}°C · ` : ''}${label}`}
    >
      <Icon aria-hidden="true" size={18} />
      <span className="font-bold">{reading}</span>
      <span className="hidden truncate sm:inline">{label}</span>
    </div>
  );
}
