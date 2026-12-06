import path from "node:path";

const layers = ["app", "_pages", "widgets", "features", "entities", "shared"];

export const sliceImports = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      direction: "Import from the same slice or a lower FSD layer.",
      entry: "Import through the slice's public entry point.",
    },
  },
  create(context) {
    const root = path.join(context.cwd, "src");
    const [layer, slice] = path.relative(root, context.filename).split(path.sep);
    if (!layers.includes(layer)) {
      return {};
    }

    function check({ source }) {
      const id = source?.value;
      if (!id || !(id.startsWith("@/") || id.startsWith("."))) {
        return;
      }
      const target = id.startsWith("@/")
        ? path.resolve(root, id.slice(2))
        : path.resolve(path.dirname(context.filename), id);
      const [to, name, ...rest] = path.relative(root, target).split(path.sep);
      if (!layers.includes(to)) {
        return;
      }
      const segmented = to === "app" || to === "shared";
      if (layer === to && (segmented || slice === name)) {
        return;
      }
      if (layers.indexOf(to) <= layers.indexOf(layer)) {
        context.report({ node: source, messageId: "direction" });
        return;
      }
      if (!segmented && (!name || (rest.length && rest.join("/") !== "server"))) {
        context.report({ node: source, messageId: "entry" });
      }
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    };
  },
};
