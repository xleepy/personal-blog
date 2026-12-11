import { useEffect, useState } from 'react';
import type { WeatherPerformance } from './canvas/weatherPerformance';
import { PerformanceMonitor } from './PerformanceMonitor';

const DISPLAY_INTERVAL_MS = 250;

export function WeatherPerformanceTab({ active, profiler }: { active: boolean; profiler: WeatherPerformance }) {
  const [snapshot, setSnapshot] = useState<ReturnType<WeatherPerformance['getSnapshot']> | null>(null);

  useEffect(() => {
    if (!active) {
      return;
    }

    profiler.setMonitoring(true);
    const timer = window.setInterval(() => setSnapshot(profiler.getSnapshot()), DISPLAY_INTERVAL_MS);
    return () => {
      window.clearInterval(timer);
      profiler.setMonitoring(false);
    };
  }, [active, profiler]);

  function startRecording() {
    profiler.startRecording();
    setSnapshot(profiler.getSnapshot());
  }

  function exportRecording() {
    const recording = profiler.getRecording();
    if (!recording) {
      return;
    }

    const data = new Blob([JSON.stringify(recording, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `weather-performance-${recording.startedAt.replaceAll(':', '-')}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  if (!snapshot) {
    return <p>Ожидаем замеры…</p>;
  }

  return (
    <PerformanceMonitor
      {...snapshot}
      onRecord={startRecording}
      onExport={exportRecording}
    />
  );
}
