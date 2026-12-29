// Lets `node --test` run this repository's TypeScript without a bundler:
// transpiles .ts/.tsx on load, resolves extensionless imports, and swaps the
// native modules (React Native, Expo) for the stand-ins in tests/stubs.
import { registerHooks } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const slash = (p) => p.replace(/\\/g, '/');
const TESTS = slash(path.dirname(fileURLToPath(import.meta.url)));
const REPO = slash(path.dirname(TESTS));
// TypeScript sources inside node_modules that tests load as they are.
const TS_PACKAGES = [`${REPO}/node_modules/expo-file-system/src/pathUtilities/`];
const isFile = (p) => fs.existsSync(p) && fs.statSync(p).isFile();

/** Repo modules a test replaced: 'stores/toastStore' -> file URL. Filled by support/harness.mjs. */
const state = (globalThis.__yuTest ??= { local: new Map() });

function ours(file) {
  if (!file.startsWith(`${REPO}/`)) return false;
  return !file.includes('/node_modules/') || TS_PACKAGES.some((dir) => file.startsWith(dir));
}

registerHooks({
  resolve(spec, ctx, next) {
    const parent = ctx.parentURL?.startsWith('file:') ? slash(fileURLToPath(ctx.parentURL)) : '';
    if (!ours(parent)) return next(spec, ctx);
    // A module loaded by `restart()` brings up its own copy of everything it imports from this repository.
    const run = ctx.parentURL.match(/\?run=\d+$/)?.[0] ?? '';
    if (spec.startsWith('.')) {
      const base = slash(path.resolve(path.dirname(parent), spec));
      // 'stores/toastStore', with or without the extension in the import.
      const replaced = state.local.get(base.slice(REPO.length + 1).replace(/\.tsx?$/, ''));
      if (replaced) return { url: replaced, shortCircuit: true };
      const found = [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`, base].find(isFile);
      return found ? { url: pathToFileURL(found).href + run, shortCircuit: true } : next(spec, ctx);
    }
    if (!spec.startsWith('node:') && !spec.includes(':')) {
      const stub = `${TESTS}/stubs/${spec.replace(/[\/@]/g, '_')}.mjs`;
      if (isFile(stub)) return { url: pathToFileURL(stub).href, shortCircuit: true };
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith('file:') || !/\.tsx?(\?|$)/.test(url)) return next(url, ctx);
    const file = fileURLToPath(url);
    if (!ours(slash(file))) return next(url, ctx);
    const out = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: 'module', source: out.outputText, shortCircuit: true };
  },
});
