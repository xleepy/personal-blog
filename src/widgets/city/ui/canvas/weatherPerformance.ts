import { createGpuFrameTimer } from './gpuFrameTimer';

const RECORDING_DURATION_MS = 10_000;
const LIVE_FRAME_LIMIT = 240;

type FrameTimings = {
  frameIntervalMs: number | null;
  cpuMs: number;
  gpuMs: number | null;
};

type RecordedFrame = FrameTimings & { elapsedMs: number };
type GpuTimer = NonNullable<ReturnType<typeof createGpuFrameTimer>>;

type Recording = {
  startedAt: string;
  durationMs: number;
  gpuTimerSupported: boolean;
  drawingBuffer: { width: number; height: number } | null;
  frames: RecordedFrame[];
};

type Capture = {
  recording: Recording;
  startedAt: number;
  endsAt: number;
  stop: ReturnType<typeof setTimeout>;
  gpuResults: Promise<void>[];
};

function summarizeTiming(frames: FrameTimings[], metric: keyof FrameTimings) {
  const values = frames.map((frame) => frame[metric]).filter((value) => value !== null);
  if (!values.length) {
    return null;
  }

  const sorted = values.sort((first, second) => first - second);
  return {
    meanMs: values.reduce((total, value) => total + value, 0) / values.length,
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    sampleCount: values.length,
  };
}

function summarizeFrames(frames: FrameTimings[]) {
  return {
    frameCount: frames.length,
    frameInterval: summarizeTiming(frames, 'frameIntervalMs'),
    cpu: summarizeTiming(frames, 'cpuMs'),
    gpu: summarizeTiming(frames, 'gpuMs'),
  };
}

export function createWeatherPerformance() {
  let context: WebGL2RenderingContext | null = null;
  let gpuTimer: GpuTimer | null = null;
  let monitoring = false;
  let lastFrameEnd: number | null = null;
  let frame: {
    renderSerial: number;
    startedAt: number;
    gpu: { timer: GpuTimer; query: WebGLQuery } | null;
  } | null = null;
  const liveFrames: FrameTimings[] = [];

  let capture: Capture | null = null;
  let recording: (Recording & { summary: ReturnType<typeof summarizeFrames> }) | null = null;

  function resetFrameInterval() {
    lastFrameEnd = null;
  }

  function setContext(nextContext: WebGL2RenderingContext | null) {
    gpuTimer?.dispose();
    context = nextContext;
    gpuTimer = context ? createGpuFrameTimer(context) : null;
    resetFrameInterval();
  }

  function setMonitoring(enabled: boolean) {
    monitoring = enabled;
    if (!enabled && !capture) {
      liveFrames.length = 0;
      resetFrameInterval();
    }
  }

  function beginFrame(renderSerial: number) {
    if (!monitoring && !capture) {
      return;
    }

    const query = gpuTimer?.begin();
    const gpu = gpuTimer && query ? { timer: gpuTimer, query } : null;
    frame = { renderSerial, startedAt: performance.now(), gpu };
  }

  function endFrame(renderSerial: number) {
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

    const sample: FrameTimings = {
      frameIntervalMs: lastFrameEnd === null ? null : endedAt - lastFrameEnd,
      cpuMs: endedAt - startedAt,
      gpuMs: null,
    };
    lastFrameEnd = endedAt;
    liveFrames.push(sample);
    if (liveFrames.length > LIVE_FRAME_LIMIT) {
      liveFrames.shift();
    }

    let recordedFrame: RecordedFrame | undefined;
    if (capture && startedAt >= capture.startedAt && endedAt < capture.endsAt) {
      const firstRecordedFrame = capture.recording.frames.length === 0;
      recordedFrame = {
        ...sample,
        elapsedMs: endedAt - capture.startedAt,
        frameIntervalMs: firstRecordedFrame ? null : sample.frameIntervalMs,
      };
      capture.recording.frames.push(recordedFrame);
    }

    if (gpuResult) {
      const updateSample = gpuResult.then((gpuMs) => {
        sample.gpuMs = gpuMs;
        if (recordedFrame) {
          recordedFrame.gpuMs = gpuMs;
        }
      });
      if (recordedFrame) {
        capture?.gpuResults.push(updateSample);
      }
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
        drawingBuffer: context && { width: context.drawingBufferWidth, height: context.drawingBufferHeight },
        frames: [],
      },
      startedAt,
      endsAt: startedAt + RECORDING_DURATION_MS,
      gpuResults: [],
      stop: setTimeout(() => {
        void Promise.all(pending.gpuResults).then(() => {
          if (capture !== pending) {
            return;
          }
          recording = { ...pending.recording, summary: summarizeFrames(pending.recording.frames) };
          capture = null;
          if (!monitoring) {
            liveFrames.length = 0;
            resetFrameInterval();
          }
        });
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

  return {
    beginFrame,
    cancelRecording,
    endFrame,
    getRecording: () => recording,
    getSnapshot: () => ({
      summary: summarizeFrames(liveFrames),
      gpuSupported: gpuTimer !== null,
      isRecording: capture !== null,
      hasRecording: recording !== null,
    }),
    resetFrameInterval,
    setContext,
    setMonitoring,
    startRecording,
  };
}

export type WeatherPerformance = ReturnType<typeof createWeatherPerformance>;
