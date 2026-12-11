"use client";

import { useState } from "react";
import { SkipForward } from "react-feather";
import { Button } from "./Button";
import { Timer } from "./Timer";

// https://reactpractice.dev/exercise/build-a-pomodoro-app
const focusTime = { label: "focus time", timeInMinutes: 25 };
const shortBreak = { label: "short break", timeInMinutes: 5 };
const longBreak = { label: "long break", timeInMinutes: 20 };

const sessions = [
  [focusTime, shortBreak],
  [focusTime, shortBreak],
  [focusTime, shortBreak],
  [focusTime, longBreak],
];
const stages = sessions.flatMap((session, index) =>
  session.map((stage) => ({ ...stage, sessionNumber: index + 1 })),
);

export default function Pomodoro() {
  const [step, setStep] = useState(0);
  const { label, timeInMinutes, sessionNumber } = stages[step];

  function advanceStage() {
    setStep((current) => (current + 1) % stages.length);
  }

  return (
    <section className="win98-panel flex flex-col items-center gap-y-2 p-4">
      <h1 className="text-[var(--text-primary)]">
        {`Session ${sessionNumber} of ${sessions.length} (${label})`}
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
