const maxColumn = 100;
const maxInlineProps = 3;

function shouldWrap({ attributes, loc }) {
  if (!attributes.length) {
    return false;
  }
  return loc.start.line !== loc.end.line
    || attributes.length > maxInlineProps
    || loc.end.column > maxColumn;
}

export const jsxProps = {
  meta: {
    type: "layout",
    fixable: "whitespace",
    schema: [],
    messages: {
      wrap: "Put each JSX prop and the closing bracket on separate lines.",
    },
  },
  create(context) {
    const { sourceCode } = context;
    const newline = sourceCode.text.includes("\r\n") ? "\r\n" : "\n";

    return {
      JSXOpeningElement(node) {
        if (!shouldWrap(node)) {
          return;
        }

        const line = sourceCode.lines[node.loc.start.line - 1];
        const indent = line.match(/^\s*/)[0];
        const changes = [];

        function startLine(token, padding) {
          // Only edit whitespace after the last token or comment. Keep blank lines.
          const previous = sourceCode.getTokenBefore(token, { includeComments: true });
          const sameLine = previous.loc.end.line === token.loc.start.line;
          const end = token.range[0];
          const start = sameLine ? previous.range[1] : end - token.loc.start.column;
          const text = sameLine ? newline + padding : padding;
          if (sourceCode.text.slice(start, end) !== text) {
            changes.push({ range: [start, end], text });
          }
        }

        for (const prop of node.attributes) {
          startLine(prop, indent + "  ");
        }
        const closing = sourceCode.getLastToken(node, { skip: node.selfClosing ? 1 : 0 });
        startLine(closing, indent);

        if (!changes.length) {
          return;
        }
        context.report({
          node: node.name,
          messageId: "wrap",
          fix: (fixer) => changes.map(({ range, text }) => fixer.replaceTextRange(range, text)),
        });
      },
    };
  },
};
