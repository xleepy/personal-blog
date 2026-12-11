"use client";

import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { RefreshCw } from "react-feather";
import { formatTime, remainingTime } from "../model/countdown";
import { Button } from "./Button";

export type TimerProps = {
  duration: number;
  label: string;
  actionsBefore?: ReactNode;
  actionsAfter?: ReactNode;
  onComplete?: () => void;
};

export function Timer({
  duration,
  actionsAfter,
  actionsBefore,
  label,
  onComplete,
}: TimerProps) {
  const durationMs = duration * 60_000;
  const [remainingMs, setRemainingMs] = useState(durationMs);
  const [deadline, setDeadline] = useState<number | null>(null);

  const isRunning = deadline !== null;

  function finishTimer() {
    restartTimer();
    onComplete?.();
  }
  const completeFromEffect = useEffectEvent(finishTimer);

  useEffect(() => {
    if (deadline === null) {
      return;
    }
    const updateCountdown = () => {
      const remaining = remainingTime(deadline, Date.now());
      if (remaining > 0) {
        setRemainingMs(remaining);
        return;
      }

      stopWatching();
      completeFromEffect();
    };

    const interval = window.setInterval(updateCountdown, 250);
    document.addEventListener("visibilitychange", updateCountdown);

    function stopWatching() {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", updateCountdown);
    }

    return stopWatching;
  }, [deadline]);

  function startTimer() {
    setDeadline(Date.now() + remainingMs);
  }

  function pauseTimer() {
    if (deadline === null) {
      return;
    }

    const remaining = remainingTime(deadline, Date.now());
    if (remaining === 0) {
      finishTimer();
      return;
    }

    setDeadline(null);
    setRemainingMs(remaining);
  }

  function restartTimer() {
    setDeadline(null);
    setRemainingMs(durationMs);
  }

  return (
    <section className="win98-panel flex max-w-md flex-1 flex-col items-center gap-y-2 p-4">
      <h2 className="text-[var(--text-primary)]">{formatTime(remainingMs)}</h2>

      <div className="flex gap-x-2">
        {isRunning && (
          <>
            {actionsBefore}
            <Button aria-label="restart" title="restart" onClick={restartTimer}>
              <RefreshCw />
            </Button>
            <Button onClick={pauseTimer}>Pause</Button>
            {actionsAfter}
          </>
        )}
        {!isRunning && <Button onClick={startTimer}>{`Start ${label}`}</Button>}
      </div>
    </section>
  );
}
