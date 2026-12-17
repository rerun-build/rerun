import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { agyGeminiDir, agyHomeDir, agyStateDir } from '../../config/paths.js'
import { writeFileAtomic } from '../../lib/atomic-write.js'
import { agyAcpArgs, agyProcessEnv, ensureAgyInstalled } from '../../runtime/agy-cli.js'
import { acpHost, acpRunHost, stopAllAcpHosts, type AcpCliSpec, type AcpHost } from './cli-host.js'

// The agent `agy` runs every session of a process as. Rerun's prompt and tools replace Antigravity's
// own (`excludeDefaultComponents`). `rerun` keeps `read_file`, the one way the model sees an image a
// Rerun tool returned, which Antigravity saves to a file instead of passing it on (measured on 1.5.32).
// It asks a permission to read outside its own folders, the coworker's workspace included, which the
// engine grants: it reads whatever the engine's user can, so only a run that already has the shell
// gets it (`keepsAgyFileReader`). `rerun-readonly` has none of Antigravity's tools: a read-only
// run, a coworker without the shell and every one-shot call read nothing beyond what Rerun's tools give.
export type AgyAgent = 'rerun' | 'rerun-readonly'

const AGENT_FILES: Record<AgyAgent, string> = {
    rerun: [
        '---',
        'name: rerun',
        'description: A coworker of Rerun.',
        'tools: [read_file]',
        'excludeDefaultComponents: true',
        '---',
        '# Rerun',
        'Follow the instructions that come after this section. When a tool result says it saved an image to a file, open that file with read_file to see it.',
        '',
    ].join('\n'),
    'rerun-readonly': ['---', 'name: rerun-readonly', 'description: A coworker of Rerun, with none of the tools of Antigravity.', 'tools: []', 'excludeDefaultComponents: true', '---', '# Rerun', 'Follow the instructions that come after this section.', ''].join('\n'),
}

// Sessions open in the same folder, empty: every `session/new` adds its folder to a list the process
// keeps (AG#2302), and an AGENTS.md or GEMINI.md found there would become a second prompt.
const agyWorkDir = (home: string) => resolve(home, 'work')

async function writeAgents(home: string): Promise<void> {
    const dir = resolve(agyGeminiDir(home), 'config', 'agents')
    await mkdir(dir, { recursive: true, mode: 0o700 })
    for (const [name, body] of Object.entries(AGENT_FILES)) await writeFileAtomic(resolve(dir, `${name}.md`), body, { mode: 0o600 })
    await mkdir(agyWorkDir(home), { recursive: true, mode: 0o700 })
}

// Antigravity keeps every session on disk, closed ones included: a database of 400 KB or more each
// (1.5.32), one for every chat thread, one-shot call and model probe. One no thread of Rerun resumes,
// left untouched a day, goes when a process starts; a session in use is written to all along.
const SESSION_KEEP_MS = 24 * 60 * 60_000
const SESSION_DB = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.db$/

export async function pruneAgySessions(home: string, keep: ReadonlySet<string>, now = Date.now()): Promise<void> {
    const state = agyStateDir(home)
    const conversations = resolve(state, 'conversations')
    for (const name of await readdir(conversations).catch(() => [])) {
        const id = SESSION_DB.exec(name)?.[1]
        if (!id || keep.has(id)) continue
        const touched = await stat(resolve(conversations, name)).then(
            info => info.mtimeMs,
            () => now,
        )
        if (now - touched < SESSION_KEEP_MS) continue
        await Promise.all([...['.db', '.db-wal', '.db-shm'].map(suffix => rm(resolve(conversations, `${id}${suffix}`), { force: true })), rm(resolve(state, 'brain', id), { recursive: true, force: true })])
    }
}

const AGY_SPEC: AcpCliSpec<AgyAgent> = {
    label: 'Antigravity',
    home: agyHomeDir,
    workDir: agyWorkDir,
    ensureInstalled: ensureAgyInstalled,
    args: (home, agent) => agyAcpArgs(home, ['--agent', agent]),
    env: home => agyProcessEnv(home),
    prepare: writeAgents,
    prune: (home, keep) => pruneAgySessions(home, keep),
    retiredMessage: 'This Google AI connection was removed or signed in again',
}

export type AgyHost = AcpHost<AgyAgent>

export function agyHost(connectionId: string, agent: AgyAgent): AgyHost {
    return acpHost(AGY_SPEC, connectionId, agent)
}

// A process given a server it already took under that name with another address keeps it for the new
// session as `<name>_<8 hex>` (1.5.32): the model then calls the plain name and is refused ("tool … is
// not enabled for server …"), and a resumed session calls the suffix of the turn before (RER-1363).
// Every run serves its MCP servers on a new port behind a new token, so a run that has any gets a
// process of its own, stopped with its session.
export function agyRunHost(connectionId: string, agent: AgyAgent): AgyHost {
    return acpRunHost(AGY_SPEC, connectionId, agent)
}

// What the Antigravity tests stop between two cases; the engine stops every ACP host at once (`stopAllAcpHosts`).
export const stopAllAgyHosts = stopAllAcpHosts
