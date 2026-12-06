"use client";
import { useState } from "react";
import { Timer } from "./Timer";
import { Button } from "./Button";
import { SkipForward } from "react-feather";
// https://reactpractice.dev/exercise/build-a-pomodoro-app

const MAX_SESSIONS = 4;

const SESSION = [
  {
    label: "focus time",
    timeInMinutes: 25,
  },
  {
    label: "short break",
    timeInMinutes: 5,
  },
  {
    label: "long break",
    timeInMinutes: 20,
  },
];

const Pomodoro = () => {
  const [step, setStep] = useState(0);
  const currentSessionIdx = Math.floor(step / SESSION.length);
  const { label, timeInMinutes } = SESSION[step % SESSION.length];

  const moveToNextSession = () => {
    setStep((current) => (current + 1) % (MAX_SESSIONS * SESSION.length));
  };

  return (
    <section className="win98-panel flex flex-col items-center gap-y-2 p-4">
      <h1 className="text-[var(--text-primary)]">{`Session ${
        currentSessionIdx + 1
      } of ${MAX_SESSIONS} (${label})`}</h1>
      <Timer
        key={step}
        duration={timeInMinutes}
        onComplete={moveToNextSession}
        label={label}
        actionsAfter={
          <Button aria-label="Skip stage" onClick={moveToNextSession}>
            <SkipForward />
          </Button>
        }
      />
    </section>
  );
};

export default Pomodoro;
