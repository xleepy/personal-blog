/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const compiled = new Map();

function compile(filename) {
  if (!compiled.has(filename)) {
    const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    compiled.set(filename, new vm.Script(`(function(exports, require) {\n${outputText}\n})`, { filename }));
  }
  return compiled.get(filename);
}

// Share compiled code only. Each test gets its own globals, overrides and module instances.
function loadSource(relativePath, overrides = {}, globals = {}) {
  const context = vm.createContext({ ...globals });
  const modules = new Map();

  function load(file) {
    const filename = [file, file + '.ts', file + '.tsx', path.join(file, 'index.ts')]
      .find((candidate) => fs.statSync(candidate, { throwIfNoEntry: false })?.isFile());
    if (!filename) {
      throw new Error(`Cannot find test module ${file}`);
    }
    if (modules.has(filename)) {
      return modules.get(filename);
    }
    const exports = {};
    modules.set(filename, exports);
    compile(filename).runInContext(context)(exports, (id) => {
      if (Object.hasOwn(overrides, id)) {
        return overrides[id];
      }
      if (id.startsWith('@/')) {
        return load(path.join(root, 'src', id.slice(2)));
      }
      if (id.startsWith('.')) {
        return load(path.resolve(path.dirname(filename), id));
      }
      return require(id);
    });
    return exports;
  }
  return load(path.resolve(root, relativePath));
}

function loadCanvas(name, overrides, globals) {
  return loadSource('src/widgets/city/ui/canvas/' + name, overrides, globals);
}

module.exports = { loadSource, loadCanvas };
