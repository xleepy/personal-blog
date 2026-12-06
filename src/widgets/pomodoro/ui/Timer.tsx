"use client";
import { useEffect, useEffectEvent, useState } from "react";
import { Button } from "./Button";
import { RefreshCw } from "react-feather";
import { formatTime, remainingTime } from "../model/countdown";

export type TimerProps = {
  duration: number;
  label: string;
  actionsBefore?: React.ReactNode;
  actionsAfter?: React.ReactNode;
  onComplete?: () => void;
};

export const Timer = ({
  duration,
  actionsAfter,
  actionsBefore,
  label,
  onComplete,
}: TimerProps) => {
  const durationMs = duration * 60_000;
  const [time, setTime] = useState(durationMs);
  const [deadline, setDeadline] = useState<number | null>(null);
  const isRunning = deadline !== null;

  function finishTimer() {
    restartTimer();
    onComplete?.();
  }
  const complete = useEffectEvent(finishTimer);

  useEffect(() => {
    if (deadline === null) {
      return;
    }
    const update = () => {
      const remaining = remainingTime(deadline, Date.now());
      if (remaining > 0) {
        setTime(remaining);
        return;
      }
      stop();
      complete();
    };
    const interval = window.setInterval(update, 250);
    document.addEventListener("visibilitychange", update);
    function stop() {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", update);
    }
    return stop;
  }, [deadline]);

  function startTimer() {
    setDeadline(Date.now() + time);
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
    setTime(remaining);
  }

  function restartTimer() {
    setDeadline(null);
    setTime(durationMs);
  }

  return (
    <section className="win98-panel flex max-w-md flex-1 flex-col items-center gap-y-2 p-4">
      <h2 className="text-[var(--text-primary)]">{formatTime(time)}</h2>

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
};
