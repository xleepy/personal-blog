import assert from "node:assert/strict";
import test from "node:test";
import { ESLint } from "eslint";

const check = new ESLint();
const fix = new ESLint({ fix: true });

async function expectFormatting(input, expected, filePath = "src/example.tsx") {
  const [before] = await check.lintText(input, { filePath });
  const errors = before.messages.filter(({ ruleId }) => ruleId === "blog/jsx-props");
  assert.equal(errors.length > 0, input !== expected);

  const [result] = await fix.lintText(input, { filePath });
  assert.deepEqual(result.messages, []);
  assert.equal(result.output ?? input, expected);

  const [again] = await fix.lintText(expected, { filePath });
  assert.equal(again.output, undefined);
  assert.deepEqual(again.messages, []);
}

test("keeps three short props inline and wraps four in JSX", async () => {
  const short = '<input id="name" disabled readOnly />';
  await expectFormatting(short, short, "src/example.jsx");
  await expectFormatting(
    '<input id="name" disabled readOnly required />',
    `<input
  id="name"
  disabled
  readOnly
  required
/>`,
    "src/example.jsx",
  );
});

test("wraps past column 100 including indentation but excluding children", async () => {
  const prefix = '  <span title="';
  const title = "x".repeat(100 - prefix.length - '">'.length);
  const exact = `${prefix}${title}">Keep this text</span>`;
  await expectFormatting(exact, exact);
  await expectFormatting(
    `${prefix}${title}x">Keep this text</span>`,
    `  <span\n    title="${title}x"\n  >Keep this text</span>`,
  );
});

test("splits packed multiline props and preserves type arguments, comments, spread order and CRLF", async () => {
  const imports = 'import { List } from "./list";\r\n';
  await expectFormatting(
    imports + "  <List<Item> /* first */ items={items} {...props} // last\r\n    selected />",
    imports + "  <List<Item> /* first */\r\n    items={items}\r\n    {...props} // last\r\n    selected\r\n  />",
  );
});

test("preserves blank lines, multiline values and spaces next to children", async () => {
  await expectFormatting(
    '<div\n title={`one\n  two`}\n\n hidden> Hello <b>world</b> </div>',
    '<div\n  title={`one\n  two`}\n\n  hidden\n> Hello <b>world</b> </div>',
  );
});

test("formats nested opening tags without rewriting the surrounding expression", async () => {
  await expectFormatting(
    '<menu-item icon={<svg width={16} height={16} fill="none" aria-hidden />} active />',
    `<menu-item
  icon={<svg
    width={16}
    height={16}
    fill="none"
    aria-hidden
  />}
  active
/>`,
  );
});

test("expands early returns with stable block indentation on save", async () => {
  for (const filePath of ["src/example.ts", "src/example.tsx"]) {
    const input = "export function weight(full: boolean) {\n  if (full) return 0;\n  return 1;\n}\n";
    const expected = input.replace("if (full) return 0;", "if (full) {\n    return 0;\n  }");
    const [result] = await fix.lintText(input, { filePath });
    assert.equal(result.output, expected);
    assert.deepEqual(result.messages, []);
    const [again] = await fix.lintText(expected, { filePath });
    assert.equal(again.output, undefined);
  }
});

test("indents early returns inside JSX callbacks without fighting prop formatting", async () => {
  await expectFormatting(
    `export function Example() {
  return <button onClick={() => {
    if (true) return;
  }} />;
}`,
    `export function Example() {
  return <button
    onClick={() => {
      if (true) {
        return;
      }
    }}
  />;
}`,
  );
});

test("rejects ternaries in rendered JSX, prop values and spreads", async () => {
  const [result] = await check.lintText(`
    export function Example({ active }: { active: boolean }) {
      return (
        <>
          <button title={active ? "Active" : "Idle"} />
          <button title={String(active ? 1 : 0)} />
          <button {...(active ? { title: "Active" } : {})} />
          {active ? <b /> : <i />}
        </>
      );
    }
  `, { filePath: "src/example.tsx" });

  const ternaries = result.messages.filter(({ ruleId }) => ruleId === "blog/jsx-conditionals");
  assert.deepEqual(ternaries.map(({ line }) => line), [5, 6, 7, 8]);
});

test("lets inline callbacks make choices but still checks the JSX they return", async () => {
  const [result] = await check.lintText(`
    export function Example({ items }: { items: { id: string; active: boolean }[] }) {
      return (
        <>
          {items.map(({ id, active }) => {
            const title = active ? "Active" : "Idle";
            return <button key={id} title={title}>{active ? "On" : "Off"}</button>;
          })}
          <button onClick={() => items.length ? 1 : 0} />
        </>
      );
    }
  `, { filePath: "src/example.tsx" });

  const ternaries = result.messages.filter(({ ruleId }) => ruleId === "blog/jsx-conditionals");
  assert.deepEqual(ternaries.map(({ line }) => line), [7]);
});
