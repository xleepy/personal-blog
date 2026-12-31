import { useThree } from '@react-three/fiber/legacy';
import { useEffect, useLayoutEffect, useState } from 'react';
import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';

const FRAME_INTERVAL = 1000 / 24;

type SkyPass = { skyScene: Scene; skyTarget: WebGLRenderTarget };
type FrameScheduleProps = SkyPass & { covered: boolean; reducedMotion: boolean };

// Keep the CSS sky visible until the GPU can draw the whole first frame.
// Poll the same completion flag as compileAsync, but cancel on context loss or unmount.
function preparePrograms(renderer: WebGLRenderer, camera: Camera, scene: Scene, { skyScene, skyTarget }: SkyPass) {
  const context = renderer.getContext();
  const parallel = context.getExtension('KHR_parallel_shader_compile');
  if (!parallel) {
    return () => true;
  }

  // The target's color space is part of Three's program cache key.
  const previous = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(skyTarget);
    renderer.compile(skyScene, camera);
  } finally {
    renderer.setRenderTarget(previous);
  }
  renderer.compile(scene, camera);

  return () => {
    const programs = renderer.info.programs ?? [];
    return programs.every(({ program }) =>
      context.getProgramParameter(program as WebGLProgram, parallel.COMPLETION_STATUS_KHR),
    );
  };
}

function hasVisibleInset() {
  const style = getComputedStyle(document.documentElement);
  // The taskbar covers the bottom inset, but the other three expose the sky.
  return ['top', 'left', 'right'].some((side) =>
    parseFloat(style.getPropertyValue(`--safe-area-${side}`)) > 0,
  );
}

export function CityFrameSchedule({ skyScene, skyTarget, covered, reducedMotion }: FrameScheduleProps) {
  const renderer = useThree((state) => state.renderer);
  const get = useThree((state) => state.get);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const { camera, scene } = get();
    const canvas = renderer.domElement;
    let pending = 0;
    function stop() {
      window.cancelAnimationFrame(pending);
      setReady(false);
    }
    function prepare() {
      const completed = preparePrograms(renderer, camera, scene, { skyScene, skyTarget });
      function poll() {
        if (completed()) {
          setReady(true);
          return;
        }
        pending = window.requestAnimationFrame(poll);
      }
      pending = window.requestAnimationFrame(poll);
    }

    canvas.addEventListener('webglcontextlost', stop);
    canvas.addEventListener('webglcontextrestored', prepare);
    prepare();
    return () => {
      window.cancelAnimationFrame(pending);
      canvas.removeEventListener('webglcontextlost', stop);
      canvas.removeEventListener('webglcontextrestored', prepare);
    };
  }, [get, renderer, skyScene, skyTarget]);

  useLayoutEffect(() => {
    const { invalidate, setFrameloop } = get();
    let timer: number | undefined;
    function schedule() {
      window.clearInterval(timer);
      if (!ready || document.hidden || (covered && !hasVisibleInset())) {
        setFrameloop('never');
        return;
      }

      setFrameloop('demand');
      invalidate();
      if (!reducedMotion) {
        timer = window.setInterval(() => invalidate(), FRAME_INTERVAL);
      }
    }

    schedule();
    document.addEventListener('visibilitychange', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      document.removeEventListener('visibilitychange', schedule);
      window.removeEventListener('resize', schedule);
      window.clearInterval(timer);
    };
  }, [get, ready, covered, reducedMotion]);

  // A paused canvas still needs a redraw when the weather or clock changes.
  useLayoutEffect(() => {
    if (reducedMotion) {
      get().invalidate();
    }
  });

  return null;
}
