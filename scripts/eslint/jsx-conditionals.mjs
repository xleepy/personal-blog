const jsxExpressions = new Set(["JSXExpressionContainer", "JSXSpreadAttribute", "JSXSpreadChild"]);
const functions = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

export const jsxConditionals = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      conditional: "Move the conditional out of the JSX expression or use && for optional markup.",
    },
  },
  create(context) {
    return {
      ConditionalExpression(node) {
        for (let parent = node.parent; parent; parent = parent.parent) {
          if (jsxExpressions.has(parent.type)) {
            context.report({ node, messageId: "conditional" });
            return;
          }
          if (functions.has(parent.type)) {
            return;
          }
        }
      },
    };
  },
};
