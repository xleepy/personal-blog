import assert from "node:assert/strict";
import test from "node:test";
import { ESLint } from "eslint";

const eslint = new ESLint();

async function violations(code, filePath = "src/widgets/city/ui/example.ts") {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter(({ ruleId }) => ruleId === "blog/slice-imports")
    .map(({ messageId }) => messageId);
}

test("allows local modules and public imports from lower layers", async () => {
  assert.deepEqual(await violations(`
    import "./canvas";
    import "@/entities/weather";
    import "@/shared/api/holidays";
  `), []);
  assert.deepEqual(await violations('import "@/widgets/pomodoro/server";', "src/_pages/desktop/index.ts"), []);
});

test("rejects upward imports, sibling slices and private entry points", async () => {
  assert.deepEqual(await violations(`
    import type { Page } from "@/_pages/desktop";
    export * from "../../holidays";
    import("@/entities/weather/model/useWeather");
  `), ["direction", "direction", "entry"]);
});

test("requires relative paths within a slice and the source alias across layers", async () => {
  assert.deepEqual(await violations(`
    import "@/widgets/city/ui/canvas";
    export * from "../../../entities/weather";
    import("../../../shared/api/holidays");
  `), ["relative", "alias", "alias"]);
});

test("preserves app, shared and Markdown import conventions", async () => {
  assert.deepEqual(await violations(`
    import "./globals.css";
    import "@/app/logo";
    import "@/markdown/about.mdx";
  `, "src/app/layout.tsx"), []);
  assert.deepEqual(await violations('import "@/shared/lib/date";', "src/shared/ui/example.ts"), []);
});

test("checks literal type imports and allows only the documented server entry points", async () => {
  assert.deepEqual(await violations(`
    type Weather = import("@/entities/weather").WeatherData;
    type Private = import("@/entities/weather/model/types").WeatherData;
    type Page = import("@/_pages/desktop").DesktopPage;
    import "@/entities/weather/server";
  `), ["entry", "direction", "entry"]);
  assert.deepEqual(await violations(`
    import "@/widgets/holidays/server";
    import "@/widgets/pomodoro/server";
    import "@/widgets/city/server";
  `, "src/_pages/desktop/index.ts"), ["entry"]);
});
