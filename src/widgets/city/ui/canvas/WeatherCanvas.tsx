import { useEffect, useRef, useState } from 'react';
import type { CityRoot, CitySceneProps } from './CityScene';

const CONTEXT_ATTRIBUTES = {
  alpha: true,
  antialias: true,
  failIfMajorPerformanceCaveat: true,
  powerPreference: 'low-power',
} as const;

export function WeatherCanvas(props: CitySceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<CityRoot | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    // Own the actual render surface so failure can fall back to the enclosing CSS sky.
    const canvas = document.createElement('canvas');
    // Fiber sizes the drawing buffer in device pixels. Keep the canvas in CSS pixels.
    canvas.className = 'block h-full w-full';
    container.append(canvas);

    let disposed = false;
    let context: WebGL2RenderingContext | null = null;
    let city: CityRoot | undefined;
    let observer: ResizeObserver | undefined;
    let resize: (() => void) | undefined;

    // Let the browser restore a context lost while the renderer chunk is in flight.
    const allowRestore = (event: Event) => event.preventDefault();
    const dispose = () => {
      if (disposed) {
        return;
      }
      disposed = true;
      canvas.removeEventListener('webglcontextlost', allowRestore);
      canvas.removeEventListener('webglcontextrestored', initialize);
      observer?.disconnect();
      if (resize) {
        window.removeEventListener('resize', resize);
      }
      city?.dispose();
      // Fiber leaves the context of a caller-supplied renderer to its owner.
      context?.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    };

    const measure = () => {
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);
      return {
        size: { width, height, top: 0, left: 0 },
        dpr: window.devicePixelRatio || 1,
      };
    };

    const initialize = async () => {
      try {
        const workingContext = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES);
        if (!workingContext || !('createVertexArray' in workingContext)) {
          dispose();
          return;
        }

        context = workingContext;
        canvas.addEventListener('webglcontextlost', allowRestore);
        // Keep Three.js and the simulation out of the desktop and CSS fallback bundles.
        const { createCityRoot } = await import('./CityScene');
        if (disposed) {
          return;
        }
        if (context.isContextLost()) {
          canvas.addEventListener('webglcontextrestored', initialize, { once: true });
          return;
        }

        city = createCityRoot(canvas, context);
        canvas.removeEventListener('webglcontextlost', allowRestore);
        await city.surface.configure({
          ...measure(),
          gl: city.renderer,
          // No draws until the offscreen sky program is ready.
          frameloop: 'never',
          camera: { position: [0, 0, 0], fov: 60 },
        });
        if (disposed) {
          return;
        }

        const store = city.surface.render(null);
        resize = () => {
          const { size, dpr } = measure();
          store.getState().setDpr(dpr);
          store.getState().setSize(size.width, size.height);
        };
        observer = new ResizeObserver(resize);
        observer.observe(container);
        window.addEventListener('resize', resize);
        setRoot(city);
      } catch (error) {
        dispose();
        console.warn('Weather canvas initialization failed', error);
      }
    };

    const frame = window.requestAnimationFrame(() => void initialize());
    return () => {
      window.cancelAnimationFrame(frame);
      dispose();
    };
  }, []);

  useEffect(() => {
    root?.render(props);
  }, [root, props]);

  return <div className="absolute inset-0" ref={containerRef} />;
}
