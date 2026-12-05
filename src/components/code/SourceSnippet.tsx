import { readFile } from "node:fs/promises";
import Code from "./Code";

const sources = {
  holidays: "holidays/Holidays.tsx",
  calendar: "holidays/calendar.ts",
  pomodoro: "pomodoro-challenge/Pomodoro.tsx",
  timer: "pomodoro-challenge/Timer.tsx",
  countdown: "pomodoro-challenge/countdown.ts",
};

export default async function SourceSnippet({ name }: { name: keyof typeof sources }) {
  const source = await readFile(`src/components/${sources[name]}`, "utf8");
  return <Code lang="tsx">{source}</Code>;
}
