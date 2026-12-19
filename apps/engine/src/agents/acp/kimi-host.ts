import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { kimiHomeDir } from '../../config/paths.js'
import { kimiConfigPath } from '../../connections/kimi-auth.js'
import { ensureKimiInstalled, kimiProcessEnv } from '../../runtime/kimi-cli.js'
import { BRIDGE_TOOL_TIMEOUT_SEC } from '../types.js'
import { acpHost, type AcpCliSpec, type AcpHost } from './cli-host.js'
import type { AcpConnection } from './client.js'

// What Rerun's bridge gives Kimi Code: an answer within 165 s (a longer call answers with an id and goes
// on), a wait of 150 s, 9,000 bytes of result. Antigravity's values, which agy's cut at 180 s set; Kimi's
// own client waits `tool_timeout_ms`, an hour, and its limits are not measured yet.
export const KIMI_BRIDGE_ANSWER_MS = 165_000
export const KIMI_BRIDGE_WAIT_MS = 150_000
export const KIMI_BRIDGE_RESULT_MAX_BYTES = 9_000

// The one agent Kimi Code runs every session as: `agent`, the CLI's own default, replaced whole
// (`override: true`). Its tools are the MCP servers the run hands over (Rerun's bridge, the coworker's
// relays), none of Kimi's own: no shell, no file tools, no search. Rerun's prompt changes with every
// run while one process serves every coworker of the connection, so it comes in the conversation
// itself (see `kimiPromptBlocks`), not here.
const KIMI_AGENT_FILE = [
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

// Kimi Code keeps its sessions under `sessions/` in a layout Rerun does not read: the folder is left to
// the CLI, which lists and deletes them over ACP. A session no thread of Rerun picks up again, untouched
// for a day, goes when a process starts. One whose last activity the CLI does not give is kept: it may
// be the one a turn just opened.
const SESSION_KEEP_MS = 24 * 60 * 60_000
const MAX_LIST_PAGES = 50

type ListedSession = { sessionId?: unknown; updatedAt?: unknown }

async function pruneKimiSessions(acp: AcpConnection, keep: ReadonlySet<string>, now = Date.now()): Promise<void> {
    let cursor: string | undefined
    let pages = 0
    do {
        const page = await acp.request<{ sessions?: ListedSession[]; nextCursor?: unknown }>('session/list', cursor ? { cursor } : {}, AbortSignal.timeout(30_000))
        for (const session of page.sessions ?? []) {
            if (typeof session.sessionId !== 'string' || keep.has(session.sessionId)) continue
            const touched = typeof session.updatedAt === 'string' ? Date.parse(session.updatedAt) : Number.NaN
            if (!Number.isFinite(touched) || now - touched < SESSION_KEEP_MS) continue
            await acp.request('session/delete', { sessionId: session.sessionId }, AbortSignal.timeout(10_000))
        }
        cursor = typeof page.nextCursor === 'string' && page.nextCursor ? page.nextCursor : undefined
    } while (cursor && ++pages < MAX_LIST_PAGES)
}

const noFolderPrune = async () => {}

type KimiAgent = 'agent'

const KIMI_SPEC: AcpCliSpec<KimiAgent> = {
    label: 'Kimi Code',
    home: kimiHomeDir,
    workDir: kimiWorkDir,
    ensureInstalled: ensureKimiInstalled,
    args: () => ['acp'],
    env: kimiProcessEnv,
    prepare,
    prune: noFolderPrune,
    pruneOverAcp: (acp, keep) => pruneKimiSessions(acp, keep),
    retiredMessage: 'This Kimi connection was removed or signed in again',
}

export type KimiHost = AcpHost<KimiAgent>

// One process per connection: every coworker and the Chief of Staff on it share it, a turn at a time.
export function kimiHost(connectionId: string): KimiHost {
    return acpHost(KIMI_SPEC, connectionId, 'agent')
}
