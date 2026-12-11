import { addAfterEffect, useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import type { WeatherPerformance } from './weatherPerformance';

export function WeatherPerformanceProbe({ profiler }: { profiler: WeatherPerformance }) {
  const renderer = useThree((state) => state.gl);

  useEffect(() => {
    const context = renderer.getContext();
    const canvas = renderer.domElement;
    const connect = () => profiler.setContext(context as WebGL2RenderingContext);
    const disconnect = () => profiler.setContext(null);
    const onVisibilityChange = () => profiler.resetFrameInterval();
    const removeAfterEffect = addAfterEffect(() => profiler.endFrame(renderer.info.render.frame));

    connect();
    canvas.addEventListener('webglcontextlost', disconnect);
    canvas.addEventListener('webglcontextrestored', connect);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      removeAfterEffect();
      canvas.removeEventListener('webglcontextlost', disconnect);
      canvas.removeEventListener('webglcontextrestored', connect);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      disconnect();
    };
  }, [profiler, renderer]);

  // Start before the sky's offscreen pass, leaving R3F in charge of the main render.
  useFrame(() => profiler.beginFrame(renderer.info.render.frame), -2);

  return null;
}
