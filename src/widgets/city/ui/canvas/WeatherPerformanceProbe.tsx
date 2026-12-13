import { addAfterEffect, useFrame, useThree, type RootState } from '@react-three/fiber';
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import type { WebGLRenderer } from 'three';
import { getSkyMarchSteps, getSkyTargetDimension, getSkyTargetScale } from './skyPass';
import type {
  WeatherPerformance,
  WeatherPerformanceScene,
  WeatherPerformanceSceneInputs,
  WeatherPerformanceSceneState,
} from './weatherPerformance';

type Props = {
  profiler: WeatherPerformance;
  skyPixelBudget: number;
  sceneInputs: WeatherPerformanceSceneInputs;
  readSceneState: () => WeatherPerformanceSceneState;
};

type MeasuredFrame = {
  restoreCounters: () => void;
  skyPixelBudget: number;
  renderSerial: number;
  root: RootState;
  sceneInputs: WeatherPerformanceSceneInputs;
  inputsKey: string;
  readSceneState: Props['readSceneState'];
};

// The renderer owns this mutable counter API across all passes.
function startFrameCounters(info: WebGLRenderer['info']) {
  const previousAutoReset = info.autoReset;
  info.autoReset = false;
  info.reset();

  return () => {
    info.autoReset = previousAutoReset;
  };
}

function getSceneReader(frame: MeasuredFrame) {
  const { camera, gl, size } = frame.root;
  const { width, height } = size;
  const context = gl.getContext();
  const dpr = gl.getPixelRatio();
  const drawingBuffer = { width: context.drawingBufferWidth, height: context.drawingBufferHeight };

  return {
    key: JSON.stringify([frame.inputsKey, width, height, dpr, drawingBuffer.width, drawingBuffer.height]),
    read: (): WeatherPerformanceScene => {
      const scale = getSkyTargetScale(width, height, frame.skyPixelBudget);
      return {
        inputs: frame.sceneInputs,
        state: frame.readSceneState(),
        viewport: { width, height, dpr },
        drawingBuffer,
        skyPass: {
          width: getSkyTargetDimension(width, scale),
          height: getSkyTargetDimension(height, scale),
          marchSteps: getSkyMarchSteps(width),
        },
        camera: {
          position: camera.position.toArray(),
          quaternion: camera.quaternion.toArray(),
          projectionMatrix: camera.projectionMatrix.toArray(),
        },
      };
    },
  };
}

export function WeatherPerformanceProbe({ profiler, skyPixelBudget, sceneInputs, readSceneState }: Props) {
  const renderer = useThree((state) => state.gl);
  const measuredFrame = useRef<MeasuredFrame | null>(null);
  const inputsKey = useMemo(() => JSON.stringify([sceneInputs, skyPixelBudget]), [sceneInputs, skyPixelBudget]);

  const restoreCounters = useCallback(() => {
    const frame = measuredFrame.current;
    if (frame) {
      measuredFrame.current = null;
      frame.restoreCounters();
    }
    return frame;
  }, []);

  const discardFrame = useCallback(() => {
    const frame = restoreCounters();
    if (frame) {
      profiler.endFrame(frame.renderSerial, { drawCalls: 0, triangles: 0 });
    }
  }, [profiler, restoreCounters]);

  useLayoutEffect(() => {
    const context = renderer.getContext();
    const canvas = renderer.domElement;
    const connect = () => profiler.setContext(context as WebGL2RenderingContext);
    const disconnect = () => {
      discardFrame();
      profiler.setContext(null);
    };
    const onVisibilityChange = () => profiler.resetFrameInterval();
    const removeAfterEffect = addAfterEffect(() => {
      const measured = restoreCounters();
      if (!measured) {
        return;
      }

      const { calls, triangles, frame } = renderer.info.render;
      profiler.endFrame(frame, { drawCalls: calls, triangles }, () => getSceneReader(measured));
    });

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
  }, [discardFrame, profiler, renderer, restoreCounters]);

  // A render exception can skip the after-effect. Close that sample before the next frame.
  useFrame((root) => {
    if (measuredFrame.current) {
      discardFrame();
    }

    const { info } = renderer;
    const renderSerial = info.render.frame;
    if (!profiler.beginFrame(renderSerial)) {
      return;
    }

    // Include the optional sky and shadow passes in the main frame's totals.
    measuredFrame.current = {
      restoreCounters: startFrameCounters(info),
      skyPixelBudget,
      renderSerial,
      root,
      sceneInputs,
      inputsKey,
      readSceneState,
    };
  }, -2);

  return null;
}
