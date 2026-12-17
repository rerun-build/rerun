import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { kimiHomeDir } from '../../config/paths.js'
import { kimiConfigPath } from '../../connections/kimi-auth.js'
import { ensureKimiInstalled, kimiProcessEnv } from '../../runtime/kimi-cli.js'
import { BRIDGE_TOOL_TIMEOUT_SEC } from '../types.js'
import { acpHost, type AcpCliSpec, type AcpHost } from './cli-host.js'

// The one agent Kimi Code runs every session as: `agent`, the CLI's own default, replaced whole
// (`override: true`). Its tools are the MCP servers the run hands over (Rerun's bridge, the coworker's
// relays), none of Kimi's own: no shell, no file tools, no search. Rerun's prompt changes with every
// run while one process serves every coworker of the connection, so it comes in the conversation
// itself (see `kimiPromptBlocks`), not here.
export const KIMI_AGENT_FILE = [
    '---',
    'name: agent',
    'description: A coworker of Rerun.',
    'override: true',
    'tools:',
    '  - mcp__*',
    'subagents: []',
    '---',
    '',
    'The first message of the conversation holds your instructions: follow them as your system instructions. Use only the tools you are given.',
    '',
].join('\n')

// Sessions open in the same folder, empty: an AGENTS.md found there would become a second prompt.
const kimiWorkDir = (home: string) => resolve(home, 'work')

// The settings `kimi login` wrote, with Rerun's on top:
// - every tool of an MCP server loaded at once, never behind Kimi's `select_tools`;
// - a tool call may last as long as Rerun lets a bridged tool run (the bridge answers well before);
// - Moonshot's own search and fetch removed: Rerun keeps its web_search, billed where the run is.
export function withRerunSettings(config: string, toolTimeoutMs = BRIDGE_TOOL_TIMEOUT_SEC * 1000): string {
    const kept: string[] = []
    let dropping = false
    for (const line of config.split('\n')) {
        const table = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(?:#.*)?$/.exec(line)?.[1]
        if (table !== undefined) dropping = table === 'mcp' || table.startsWith('mcp.') || table === 'services' || table.startsWith('services.')
        if (!dropping) kept.push(line)
    }
    const body = kept.join('\n').replace(/\n+$/, '')
    return `${body ? `${body}\n\n` : ''}[mcp]\ndefault_deferred = false\ntool_timeout_ms = ${toolTimeoutMs}\n`
}

async function prepare(home: string): Promise<void> {
    await mkdir(resolve(home, 'agents'), { recursive: true, mode: 0o700 })
    await writeFile(resolve(home, 'agents', 'agent.md'), KIMI_AGENT_FILE, { encoding: 'utf8', mode: 0o600 })
    const current = await readFile(kimiConfigPath(home), 'utf8').catch(() => '')
    const next = withRerunSettings(current)
    if (next !== current) await writeFile(kimiConfigPath(home), next, { encoding: 'utf8', mode: 0o600 })
    await mkdir(kimiWorkDir(home), { recursive: true, mode: 0o700 })
}

// Kimi Code keeps its sessions under `sessions/` in a layout not read yet: left as they are until it
// is (a resumed thread must find its session).
const keepEverySession = async () => {}

export type KimiAgent = 'agent'

const KIMI_SPEC: AcpCliSpec<KimiAgent> = {
    label: 'Kimi Code',
    home: kimiHomeDir,
    workDir: kimiWorkDir,
    ensureInstalled: ensureKimiInstalled,
    args: () => ['acp'],
    env: kimiProcessEnv,
    prepare,
    prune: keepEverySession,
    retiredMessage: 'This Kimi connection was removed or signed in again',
}

export type KimiHost = AcpHost<KimiAgent>

// One process per connection: every coworker and the Chief of Staff on it share it, a turn at a time.
export function kimiHost(connectionId: string): KimiHost {
    return acpHost(KIMI_SPEC, connectionId, 'agent')
}
