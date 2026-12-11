import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { sliceImports } from "./scripts/eslint/slice-imports.mjs";
import { jsxProps } from "./scripts/eslint/jsx-props.mjs";

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    plugins: {
      blog: { rules: { "jsx-props": jsxProps, "slice-imports": sliceImports } },
    },
    rules: {
      indent: ["error", 2, {
        SwitchCase: 1,
        // blog/jsx-props owns JSX alignment. Keep multiline expressions aligned by the author.
        ignoredNodes: [
          "JSXElement", "JSXFragment", "JSXOpeningElement", "JSXAttribute", "JSXText", "JSXClosingElement",
          "TSUnionType", "TSIntersectionType",
          "ConditionalExpression", "BinaryExpression", "LogicalExpression", "MemberExpression",
        ],
      }],
      curly: ["error", "all"],
      "brace-style": ["error", "1tbs"],
      "no-else-return": ["error", { allowElseIf: false }],
      "no-nested-ternary": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: { "blog/slice-imports": "error" },
  },
  {
    files: ["**/*.{jsx,tsx}"],
    rules: {
      "blog/jsx-props": "error",
      "no-restricted-syntax": ["error", {
        selector: ":matches(JSXExpressionContainer, JSXSpreadAttribute, JSXSpreadChild) ConditionalExpression",
        message: "Move the conditional out of JSX into a named value or handler, or use && for optional markup.",
      }],
    },
  },
  {
    ignores: ["src/shared/api/holidays/**"],
  },
];

export default eslintConfig;
