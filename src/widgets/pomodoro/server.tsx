import { SourceSnippet } from "@/shared/ui/source-snippet";

const sources = {
  pomodoro: "src/widgets/pomodoro/ui/Pomodoro.tsx",
  timer: "src/widgets/pomodoro/ui/Timer.tsx",
  countdown: "src/widgets/pomodoro/model/countdown.ts",
};

export function PomodoroSource({ name }: { name: keyof typeof sources }) {
  return <SourceSnippet file={sources[name]} />;
}
