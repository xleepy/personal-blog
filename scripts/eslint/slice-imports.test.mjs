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
