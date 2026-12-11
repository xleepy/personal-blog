import type { Atmosphere, AtmosphericWeather } from './atmosphere';
import type { WeatherDebugSettings } from './debug';
import { createGpuFrameTimer } from './gpuFrameTimer';

const RECORDING_DURATION_MS = 10_000;
const LIVE_FRAME_LIMIT = 240;

type FrameWork = { drawCalls: number; triangles: number };

type FrameSample = FrameWork & {
  frameIntervalMs: number | null;
  cpuMs: number;
  gpuMs: number | null;
};

type RecordedFrame = FrameSample & { elapsedMs: number };
type GpuTimer = NonNullable<ReturnType<typeof createGpuFrameTimer>>;
type Dimensions = { width: number; height: number };

export type WeatherPerformanceSceneInputs = {
  weather: AtmosphericWeather | null;
  clouds: Pick<Atmosphere, 'cloudProfile' | 'cloudCover' | 'lowCloudCover' | 'highCloudCover'>;
  settings: WeatherDebugSettings;
  solarLocation: { latitude: number; longitude: number; utcOffsetSeconds: number };
  reducedMotion: boolean;
};

export type WeatherPerformanceSceneState = {
  instant: string;
  localDate: string;
  simulationSeconds: number;
  trafficSeconds: number | null;
  snowCover: number | null;
  roadWetness: number | null;
};

export type WeatherPerformanceScene = {
  inputs: WeatherPerformanceSceneInputs;
  state: WeatherPerformanceSceneState;
  viewport: Dimensions & { dpr: number };
  drawingBuffer: Dimensions;
  skyPass: Dimensions & { marchSteps: number };
  camera: { position: number[]; quaternion: number[]; projectionMatrix: number[] };
};

type SceneStart = {
  firstFrame: number;
  scene: WeatherPerformanceScene;
};

type RecordingSamples = {
  startedAt: string;
  durationMs: number;
  gpuTimerSupported: boolean;
  frames: RecordedFrame[];
};

type Recording = RecordingSamples & {
  drawingBuffer: Dimensions | null;
  summary: ReturnType<typeof summarizeFrames>;
  segments: (SceneStart & { summary: ReturnType<typeof summarizeFrames> })[];
};

type Capture = {
  recording: RecordingSamples;
  startedAt: number;
  endsAt: number;
  stop: ReturnType<typeof setTimeout>;
  gpuResults: Promise<void>[];
  sceneStarts: SceneStart[];
  sceneKey: string | null;
};

type CaptureStatus = 'idle' | 'recording' | 'empty' | 'ready';

function summarizeMetric(frames: FrameSample[], metric: keyof FrameSample) {
  const values = frames.map((frame) => frame[metric]).filter((value) => value !== null);
  if (!values.length) {
    return null;
  }

  values.sort((first, second) => first - second);
  return {
    mean: values.reduce((total, value) => total + value, 0) / values.length,
    p95: values[Math.ceil(values.length * 0.95) - 1],
    sampleCount: values.length,
  };
}

function summarizeTiming(frames: FrameSample[], metric: 'frameIntervalMs' | 'cpuMs' | 'gpuMs') {
  const result = summarizeMetric(frames, metric);
  if (!result) {
    return null;
  }

  return { meanMs: result.mean, p95Ms: result.p95, sampleCount: result.sampleCount };
}

function summarizeFrames(frames: FrameSample[]) {
  return {
    frameCount: frames.length,
    frameInterval: summarizeTiming(frames, 'frameIntervalMs'),
    cpu: summarizeTiming(frames, 'cpuMs'),
    gpu: summarizeTiming(frames, 'gpuMs'),
    drawCalls: summarizeMetric(frames, 'drawCalls'),
    triangles: summarizeMetric(frames, 'triangles'),
  };
}

function summarizeRecording({ recording, sceneStarts }: Capture): Recording {
  const { frames } = recording;
  const firstBuffer = sceneStarts[0]?.scene.drawingBuffer;
  const usesOneBufferSize = firstBuffer && sceneStarts.every(({ scene }) => (
    scene.drawingBuffer.width === firstBuffer.width && scene.drawingBuffer.height === firstBuffer.height
  ));

  return {
    ...recording,
    drawingBuffer: usesOneBufferSize ? firstBuffer : null,
    summary: summarizeFrames(frames),
    segments: sceneStarts.map((start, index) => {
      const nextFrame = sceneStarts[index + 1]?.firstFrame;
      return { ...start, summary: summarizeFrames(frames.slice(start.firstFrame, nextFrame)) };
    }),
  };
}

export function createWeatherPerformance() {
  let gpuTimer: GpuTimer | null = null;
  let monitoring = false;
  let lastFrameEnd: number | null = null;
  let frame: {
    renderSerial: number;
    startedAt: number;
    gpu: { timer: GpuTimer; query: WebGLQuery } | null;
  } | null = null;
  const liveFrames: FrameSample[] = [];

  let capture: Capture | null = null;
  let captureStatus: Exclude<CaptureStatus, 'recording'> = 'idle';
  let recording: Recording | null = null;

  function resetFrameInterval() {
    lastFrameEnd = null;
  }

  function setContext(context: WebGL2RenderingContext | null) {
    gpuTimer?.dispose();
    gpuTimer = context ? createGpuFrameTimer(context) : null;
    resetFrameInterval();
  }

  function clearLiveFrames() {
    liveFrames.length = 0;
    resetFrameInterval();
  }

  function setMonitoring(enabled: boolean) {
    monitoring = enabled;
    if (!enabled && !capture) {
      clearLiveFrames();
    }
  }

  function beginFrame(renderSerial: number) {
    if (!monitoring && !capture) {
      return false;
    }

    const query = gpuTimer?.begin();
    const gpu = gpuTimer && query ? { timer: gpuTimer, query } : null;
    frame = { renderSerial, startedAt: performance.now(), gpu };
    return true;
  }

  function endFrame(
    renderSerial: number,
    work: FrameWork,
    readScene?: () => { key: string; read: () => WeatherPerformanceScene },
  ) {
    if (!frame) {
      return;
    }

    const endedAt = performance.now();
    const { gpu, startedAt, renderSerial: previousRenderSerial } = frame;
    frame = null;
    const gpuResult = gpu?.timer.end(gpu.query);
    if (renderSerial === previousRenderSerial) {
      return;
    }

    const sample: FrameSample = {
      ...work,
      frameIntervalMs: lastFrameEnd === null ? null : endedAt - lastFrameEnd,
      cpuMs: endedAt - startedAt,
      gpuMs: null,
    };
    lastFrameEnd = endedAt;
    liveFrames.push(sample);
    if (liveFrames.length > LIVE_FRAME_LIMIT) {
      liveFrames.shift();
    }

    const activeCapture = capture;
    let recordedFrame: RecordedFrame | undefined;
    if (activeCapture && startedAt >= activeCapture.startedAt && endedAt < activeCapture.endsAt) {
      const firstFrame = activeCapture.recording.frames.length;
      const scene = readScene?.();
      const sceneChanged = scene && scene.key !== activeCapture.sceneKey;
      if (sceneChanged) {
        activeCapture.sceneKey = scene.key;
        activeCapture.sceneStarts.push({ firstFrame, scene: scene.read() });
      }

      recordedFrame = {
        ...sample,
        elapsedMs: endedAt - activeCapture.startedAt,
        frameIntervalMs: firstFrame === 0 || sceneChanged ? null : sample.frameIntervalMs,
      };
      activeCapture.recording.frames.push(recordedFrame);
    }

    if (gpuResult) {
      const updateSample = gpuResult.then((gpuMs) => {
        sample.gpuMs = gpuMs;
        if (recordedFrame) {
          recordedFrame.gpuMs = gpuMs;
        }
      });
      if (recordedFrame) {
        activeCapture?.gpuResults.push(updateSample);
      }
    }
  }

  function finishCapture(pending: Capture) {
    if (capture !== pending) {
      return;
    }

    capture = null;
    if (pending.recording.frames.length) {
      recording = summarizeRecording(pending);
      captureStatus = 'ready';
    } else {
      captureStatus = 'empty';
    }

    if (!monitoring) {
      clearLiveFrames();
    }
  }

  function startRecording() {
    if (capture) {
      return;
    }

    const startedAt = performance.now();
    const pending: Capture = {
      recording: {
        startedAt: new Date().toISOString(),
        durationMs: RECORDING_DURATION_MS,
        gpuTimerSupported: gpuTimer !== null,
        frames: [],
      },
      startedAt,
      endsAt: startedAt + RECORDING_DURATION_MS,
      gpuResults: [],
      sceneStarts: [],
      sceneKey: null,
      stop: setTimeout(() => {
        void Promise.all(pending.gpuResults).then(() => finishCapture(pending));
      }, RECORDING_DURATION_MS),
    };
    capture = pending;
  }

  function cancelRecording() {
    if (capture) {
      clearTimeout(capture.stop);
      capture = null;
    }
  }

  function getSnapshot() {
    const status: CaptureStatus = capture ? 'recording' : captureStatus;
    return {
      summary: summarizeFrames(liveFrames),
      gpuSupported: gpuTimer !== null,
      captureStatus: status,
      hasRecording: recording !== null,
    };
  }

  return {
    beginFrame,
    cancelRecording,
    endFrame,
    getRecording: () => recording,
    getSnapshot,
    resetFrameInterval,
    setContext,
    setMonitoring,
    startRecording,
  };
}

export type WeatherPerformance = ReturnType<typeof createWeatherPerformance>;
