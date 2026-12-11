import type { WeatherCoordinates } from './types';

const LOCATION_TIMEOUT_MS = 10_000;

// A new tab may ask once. Returning to "prompt" after a grant revokes that access.
export function observeLocationAccess(onAccess: (allowed: boolean) => void) {
  let permission: PermissionStatus | undefined;
  let disposed = false;

  function onChange() {
    onAccess(permission?.state === 'granted');
  }

  async function subscribe() {
    try {
      if (navigator.permissions?.query) {
        permission = await navigator.permissions.query({ name: 'geolocation' });
      }
    } catch {
      // Some browsers expose Permissions but do not support the geolocation descriptor.
    }
    if (disposed) {
      return;
    }
    permission?.addEventListener('change', onChange);
    onAccess(permission?.state !== 'denied');
  }

  void subscribe();
  return () => {
    disposed = true;
    permission?.removeEventListener('change', onChange);
  };
}

// A permission prompt can outlive the browser's position timeout. Allow Prague
// to load in the meantime, then deliver a late position only to this refresh.
export function requestDeviceLocation(signal: AbortSignal, {
  onLocation,
  onDenied,
}: {
  onLocation: (location: WeatherCoordinates | null) => void;
  onDenied: () => void;
}) {
  if (!navigator.geolocation) {
    onLocation(null);
    return;
  }

  let timedOut = false;
  const timeout = window.setTimeout(() => {
    cleanup();
    timedOut = true;
    onLocation(null);
  }, LOCATION_TIMEOUT_MS);

  function cleanup() {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', cleanup);
  }

  function unavailable(error?: GeolocationPositionError) {
    cleanup();
    if (signal.aborted) {
      return;
    }
    if (error?.code === 1) { // GeolocationPositionError.PERMISSION_DENIED
      onDenied();
      return;
    }
    if (!timedOut) {
      onLocation(null);
    }
  }

  signal.addEventListener('abort', cleanup, { once: true });
  try {
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      cleanup();
      if (signal.aborted) {
        return;
      }

      // Round before storing or sending device coordinates.
      const latitude = Number(coords.latitude.toFixed(2));
      const longitude = Number(coords.longitude.toFixed(2));
      onLocation({ latitude, longitude });
    }, unavailable, { timeout: LOCATION_TIMEOUT_MS, maximumAge: 0 });
  } catch {
    unavailable();
  }
}
