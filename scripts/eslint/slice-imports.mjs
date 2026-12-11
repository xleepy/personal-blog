import path from "node:path";

const layers = ["app", "_pages", "widgets", "features", "entities", "shared"];
const serverEntries = new Set(["holidays", "pomodoro"]);

export const sliceImports = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      direction: "Import from the same slice or a lower FSD layer.",
      entry: "Import through the slice's public entry point.",
      relative: "Use a relative path inside a slice.",
      alias: "Use the @/ alias when importing across layers.",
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
      if (typeof id !== "string") {
        return;
      }

      const usesSourceAlias = id.startsWith("@/");
      if (!usesSourceAlias && !id.startsWith(".")) {
        return;
      }

      const target = usesSourceAlias
        ? path.resolve(root, id.slice(2))
        : path.resolve(path.dirname(context.filename), id);
      const [to, name, ...rest] = path.relative(root, target).split(path.sep);
      if (!layers.includes(to)) {
        return;
      }

      const targetHasSlices = to !== "app" && to !== "shared";
      const staysInsideLayerBoundary = layer === to && (!targetHasSlices || slice === name);
      const usesAliasWithinSlice = staysInsideLayerBoundary && targetHasSlices && usesSourceAlias;
      if (usesAliasWithinSlice) {
        context.report({ node: source, messageId: "relative" });
        return;
      }
      if (staysInsideLayerBoundary) {
        return;
      }

      if (layers.indexOf(to) <= layers.indexOf(layer)) {
        context.report({ node: source, messageId: "direction" });
        return;
      }

      const usesServerEntry = to === "widgets" && serverEntries.has(name) && rest.join("/") === "server";
      const usesPublicEntry = Boolean(name) && (rest.length === 0 || usesServerEntry);
      if (targetHasSlices && !usesPublicEntry) {
        context.report({ node: source, messageId: "entry" });
        return;
      }
      if (!usesSourceAlias) {
        context.report({ node: source, messageId: "alias" });
      }
    }

    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      TSImportType: check,
    };
  },
};
