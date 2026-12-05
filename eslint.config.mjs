import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { jsxProps } from "./scripts/eslint/jsx-props.mjs";

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    files: ["**/*.{js,jsx,mjs,cjs,ts,tsx}"],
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
    files: ["**/*.{jsx,tsx}"],
    plugins: {
      blog: { rules: { "jsx-props": jsxProps } },
    },
    rules: {
      "blog/jsx-props": "error",
    },
  },
  {
    ignores: ["src/api/holidays/**"],
  },
];

export default eslintConfig;
