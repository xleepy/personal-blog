const MAX_PENDING_QUERIES = 8;
const POLL_INTERVAL_MS = 50;
const QUERY_TIMEOUT_MS = 1000;
const NANOSECONDS_PER_MILLISECOND = 1_000_000;

type PendingQuery = {
  expiresAt: number;
  resolve: (milliseconds: number | null) => void;
};

export function createGpuFrameTimer(context: WebGL2RenderingContext) {
  const extension = context.getExtension('EXT_disjoint_timer_query_webgl2') as {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null;
  if (!extension) {
    return null;
  }

  const { TIME_ELAPSED_EXT, GPU_DISJOINT_EXT } = extension;
  const pending = new Map<WebGLQuery, PendingQuery>();
  let activeQuery: WebGLQuery | null = null;
  let pollTimeout: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  // Reading the flag clears disjoints that occurred before this timer existed.
  context.getParameter(GPU_DISJOINT_EXT);

  function finish(query: WebGLQuery, result: PendingQuery, milliseconds: number | null) {
    pending.delete(query);
    context.deleteQuery(query);
    result.resolve(milliseconds);
  }

  function discardPending() {
    for (const [query, result] of pending) {
      finish(query, result, null);
    }
  }

  function poll() {
    pollTimeout = undefined;
    if (context.isContextLost() || context.getParameter(GPU_DISJOINT_EXT)) {
      discardPending();
      return;
    }

    const now = performance.now();
    for (const [query, result] of pending) {
      if (context.getQueryParameter(query, context.QUERY_RESULT_AVAILABLE)) {
        const nanoseconds: unknown = context.getQueryParameter(query, context.QUERY_RESULT);
        const valid = typeof nanoseconds === 'number' && Number.isFinite(nanoseconds) && nanoseconds >= 0;
        const milliseconds = valid ? nanoseconds / NANOSECONDS_PER_MILLISECOND : null;
        finish(query, result, milliseconds);
        continue;
      }

      if (now >= result.expiresAt) {
        finish(query, result, null);
      }
    }

    if (pending.size > 0) {
      pollTimeout = setTimeout(poll, POLL_INTERVAL_MS);
    }
  }

  function begin() {
    if (disposed || activeQuery || pending.size >= MAX_PENDING_QUERIES || context.isContextLost()) {
      return null;
    }

    const query = context.createQuery();
    if (!query) {
      return null;
    }

    context.beginQuery(TIME_ELAPSED_EXT, query);
    activeQuery = query;
    return query;
  }

  function end(query: WebGLQuery): Promise<number | null> {
    if (activeQuery !== query) {
      return Promise.resolve(null);
    }

    activeQuery = null;
    context.endQuery(TIME_ELAPSED_EXT);
    return new Promise((resolve) => {
      pending.set(query, { expiresAt: performance.now() + QUERY_TIMEOUT_MS, resolve });
      pollTimeout ??= setTimeout(poll, POLL_INTERVAL_MS);
    });
  }

  function dispose() {
    disposed = true;
    clearTimeout(pollTimeout);
    if (activeQuery) {
      context.endQuery(TIME_ELAPSED_EXT);
      context.deleteQuery(activeQuery);
      activeQuery = null;
    }

    discardPending();
  }

  return { begin, end, dispose };
}
