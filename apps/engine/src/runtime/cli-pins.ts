import pins from './cli-pins.json' with { type: 'json' }

// The versions of the CLIs a box runs, in one file `scripts/cli-pins.mjs` moves. The Dockerfile and
// Rerun Cloud's installer read it from the release (`dist/runtime/cli-pins.json`).
export type CliPins = {
    codex: { version: string }
    kimi: { version: string; sha256: Record<string, { archive: string; binary: string }> }
    antigravity: { version: string; sha256: Record<string, string> }
    claudeAgentSdk: { version: string }
}

export const CLI_PINS: CliPins = pins
