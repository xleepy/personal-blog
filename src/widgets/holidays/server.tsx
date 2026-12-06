import { SourceSnippet } from "@/shared/ui/source-snippet";

const sources = {
  holidays: "src/widgets/holidays/ui/Holidays.tsx",
  calendar: "src/widgets/holidays/api/calendar.ts",
};

export function HolidaysSource({ name }: { name: keyof typeof sources }) {
  return <SourceSnippet file={sources[name]} />;
}
