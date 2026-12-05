export function remainingTime(deadline: number, now: number) {
  return Math.max(0, deadline - now);
}

export function formatTime(milliseconds: number) {
  const seconds = Math.ceil(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}
