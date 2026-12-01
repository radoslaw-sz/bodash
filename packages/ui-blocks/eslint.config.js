import { config } from "@bodash/eslint-config/react-internal"
import { blockRules } from "./block-rules.js"

/**
 * `pnpm lint` fails on any warning here (`--max-warnings 0`): the shared
 * config reports everything as a warning, and the block rules
 * (./block-rules.js) are the boundary for code that renders on the server.
 */
/** @type {import("eslint").Linter.Config[]} */
export default [...config, ...blockRules, { files: ["scripts/**", "*.js"], languageOptions: { globals: { process: "readonly", console: "readonly" } } }, { ignores: ["src/__lint-fixtures__/**"] }]
