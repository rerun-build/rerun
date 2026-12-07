import { defineConfig, globalIgnores } from "eslint/config";
import { builtinRules } from "eslint/use-at-your-own-risk";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const MAX_LINES_WARN = 600;
const MAX_LINES_ERROR = 1000;
// The files already over MAX_LINES_ERROR, each held at its size of 07/12/2026: it may only shrink. Lower the
// number when a split makes it shorter, and drop the entry once the file is under MAX_LINES_ERROR.
const FROZEN_LONG_FILES = {
  "ee/services/billing.service.ts": 1761,
  "components/ai-elements/prompt-input.tsx": 1581,
  "lib/engine/client.ts": 1435,
  "components/chat/AgentChat.tsx": 1337,
  "stores/board.store.ts": 1324,
  "lib/apps/linkedin/tools.ts": 1296,
  "app/api/_services/mcp-account.service.ts": 1171,
  "app/api/_actions/agent.actions.ts": 1047,
};
const TEST_FILES = ["**/*.test.{ts,tsx,mts,mjs}"];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      'no-restricted-properties': [
        'error',
        {
          property: 'randomUUID',
          message: "crypto.randomUUID is undefined outside a secure context (a self-host opened over plain HTTP on a LAN IP). Use randomUuid() from '@/lib/random-uuid'.",
        },
      ],
    },
  },
  {
    files: ['lib/random-uuid.ts', 'lib/random-uuid.test.ts'],
    rules: { 'no-restricted-properties': 'off' },
  },
  {
    files: ['**/*actions.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ExportNamedDeclaration[exportKind="type"][declaration=null]',
          message: "Next's 'use server' transform registers `export type { X }` as a runtime server action, which throws ReferenceError on every request to the route. Import the type from its source module at the consumer instead.",
        },
        {
          selector: 'ExportNamedDeclaration > ExportSpecifier[exportKind="type"]',
          message: "Next's 'use server' transform may register `export { type X }` as a runtime server action. Import the type from its source module at the consumer instead.",
        },
      ],
    },
  },
  // The React Compiler rules of eslint-plugin-react-hooks 6 flag patterns the app relies on without the
  // compiler, and the vendored hairline kernel is checked by its own upstream. Reported, not blocking.
  {
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
      'react-hooks/use-memo': 'warn',
      'react/no-unescaped-entities': 'warn',
    },
  },
  // One rule holds one severity, so the error threshold runs as a second copy of `max-lines`.
  {
    ignores: TEST_FILES,
    plugins: { "file-size": { rules: { "max-lines": builtinRules.get("max-lines") } } },
    rules: {
      "max-lines": ["warn", { max: MAX_LINES_WARN }],
      "file-size/max-lines": ["error", { max: MAX_LINES_ERROR }],
    },
  },
  ...Object.entries(FROZEN_LONG_FILES).map(([file, max]) => ({
    files: [file],
    rules: { "file-size/max-lines": ["error", { max }] },
  })),
  globalIgnores(['lib/hairline/*.js']),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
