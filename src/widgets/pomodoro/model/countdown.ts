export function remainingTime(deadline: number, now: number) {
  return Math.max(0, deadline - now);
}

export function formatTime(milliseconds: number) {
  const totalSeconds = Math.ceil(milliseconds / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  const minutesLabel = String(minutes).padStart(2, "0");
  const secondsLabel = String(seconds).padStart(2, "0");

  return `${minutesLabel}:${secondsLabel}`;
}
