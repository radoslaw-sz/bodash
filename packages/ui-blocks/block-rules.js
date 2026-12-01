/**
 * What a catalog block (`src/blocks/**`) may do. Catalog blocks render on the
 * Portal's server, which has env, the file system and credentials — and a
 * promoted block started as AI-written sandbox code. So beyond rendering a
 * block can only use the imports below; no network, no globals, no dynamic
 * code. The one way to re-read data is `useInputQuery` (../use-input-query).
 *
 * Exempt: the sandbox host itself (`sandbox.block.tsx`, `sandbox-frame.tsx`),
 * trusted infrastructure that builds and talks to the isolated frame.
 */

import { createRequire } from "node:module"

// The shared config's Babel parser, with TSX on (the shared config lints only .js).
const require = createRequire(createRequire(import.meta.url).resolve("@bodash/eslint-config/base"))
const tsx = {
  parser: require("@babel/eslint-parser"),
  parserOptions: {
    requireConfigFile: false,
    babelOptions: { presets: [require.resolve("@babel/preset-typescript")], parserOpts: { plugins: ["jsx"] } },
  },
}

/** Module specifiers a block may import. */
export const ALLOWED_IMPORTS = [
  "react",
  "zod",
  "recharts",
  "@bodash/ui/components/<name>",
  "@bodash/ui/lib/utils",
  "@bodash/core (types only)",
  "../define, ../format, ../formatters, ../list-item, ../fixtures, ../use-input-query",
  "./<id>.block, ./<id>-view",
]

const ALLOWED =
  /^(react|zod|recharts|@bodash\/ui\/components\/[a-z0-9-]+|@bodash\/ui\/lib\/utils|@bodash\/core|\.\.\/(define|format|formatters|list-item|fixtures|use-input-query)|\.\/[a-z0-9-]+(\.block|-view))$/

const MSG = `catalog blocks may import only: ${ALLOWED_IMPORTS.join("; ")} (packages/ui-blocks/block-rules.js)`

const COMPONENT = /^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)*$/

/** `bodash/block-imports`: only ALLOWED module specifiers; @bodash/core only as types; only components from "use client" views. */
const blockImports = {
  meta: { type: "problem", schema: [] },
  create(context) {
    const check = (node, source) => {
      if (typeof source !== "string") return
      if (!ALLOWED.test(source)) context.report({ node, message: `"${source}": ${MSG}` })
    }
    return {
      ImportDeclaration(node) {
        check(node, node.source.value)
        // A "use client" file seen from the server is a client reference: its components render, its other values do not exist.
        if (/^\.\/[a-z0-9-]+-view$/.test(node.source.value) && node.importKind !== "type")
          for (const spec of node.specifiers)
            if (spec.type !== "ImportSpecifier" || (spec.importKind !== "type" && !COMPONENT.test(spec.imported.name)))
              context.report({
                node: spec,
                message: `"${spec.local.name}" from ${node.source.value}: import only components (PascalCase) and types from a "use client" file — on the server its other values are client references, not values (define them in the .block.tsx and pass them as props)`,
              })
        if (node.source.value === "@bodash/core" && node.importKind !== "type")
          for (const spec of node.specifiers)
            if (spec.type !== "ImportSpecifier" || spec.importKind !== "type")
              context.report({ node: spec, message: "catalog blocks import only types from @bodash/core (`import type { … }`)" })
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, node.source.value)
      },
      ExportAllDeclaration(node) {
        check(node, node.source.value)
      },
    }
  },
}

/** Globals that reach the network, the process, storage or other code. */
export const FORBIDDEN_GLOBALS = [
  "fetch",
  "XMLHttpRequest",
  "WebSocket",
  "EventSource",
  "process",
  "require",
  "module",
  "eval",
  "Function",
  "globalThis",
  "global",
  "window",
  "self",
  "document",
  "navigator",
  "location",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "caches",
  "Worker",
  "SharedWorker",
  "importScripts",
  "Buffer",
]

/** @type {import("eslint").Linter.Config[]} */
export const blockRules = [
  {
    files: ["src/blocks/**/*.{ts,tsx}"],
    ignores: ["src/blocks/sandbox.block.tsx", "src/blocks/sandbox-frame.tsx"],
    languageOptions: tsx,
    plugins: { bodash: { rules: { "block-imports": blockImports } } },
    rules: {
      // TypeScript checks these; the core rules do not see JSX or type positions.
      "no-unused-vars": "off",
      "no-undef": "off",
      "bodash/block-imports": "error",
      "no-restricted-globals": ["error", ...FORBIDDEN_GLOBALS.map((name) => ({ name, message: `catalog blocks render on the server: no "${name}"` }))],
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-restricted-syntax": [
        "error",
        { selector: "ImportExpression", message: "no dynamic import() in catalog blocks" },
        { selector: "CallExpression[callee.name='require']", message: "no require() in catalog blocks" },
        { selector: "MetaProperty[meta.name='import']", message: "no import.meta in catalog blocks" },
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: "no dangerouslySetInnerHTML in catalog blocks" },
      ],
    },
  },
]
