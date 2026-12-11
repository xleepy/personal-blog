"use client";

import { useState } from "react";
import { SkipForward } from "react-feather";
import { Button } from "./Button";
import { Timer } from "./Timer";

// https://reactpractice.dev/exercise/build-a-pomodoro-app
const MAX_SESSIONS = 4;

const STAGES = [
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

export default function Pomodoro() {
  const [step, setStep] = useState(0);

  const sessionNumber = Math.floor(step / STAGES.length) + 1;
  const { label, timeInMinutes } = STAGES[step % STAGES.length];

  function advanceStage() {
    setStep((current) => (current + 1) % (MAX_SESSIONS * STAGES.length));
  }

  return (
    <section className="win98-panel flex flex-col items-center gap-y-2 p-4">
      <h1 className="text-[var(--text-primary)]">
        {`Session ${sessionNumber} of ${MAX_SESSIONS} (${label})`}
      </h1>
      <Timer
        key={step}
        duration={timeInMinutes}
        onComplete={advanceStage}
        label={label}
        actionsAfter={
          <Button aria-label="Skip stage" onClick={advanceStage}>
            <SkipForward />
          </Button>
        }
      />
    </section>
  );
}
