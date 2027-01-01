import 'server-only'
import { sleep } from '@rerun/contracts'
import type { Database } from '@/app/api/database.types'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { wakeIfAsleep } from '@/app/api/_services/workspace-sleep.service'
import { agentPublishedBase, EngineUnreachableError, fetchRawFile } from '@/lib/engine/client'
import { discardBody } from '@/lib/net/discard-body'
import type { PublishedEntry } from '@/lib/published/gate'
import { engineAgentIdOf } from '@/lib/published/machine'
import { PUBLISHED_BUCKET } from '@/lib/services/publish-storage'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// Where the bytes of a published link are read, whatever they are for: the page, its viewer, its
// thumbnail. They sit on the machine of the workspace that published them, and in the private bucket
// for the links apps/ui/scripts/published-to-engine.ts has not brought over yet. The caller has already
// checked who is asking.

// An update of the engine takes the machine away for 5 to 16 s: waited out, it reads as a slow page.
const VISIT_RETRY_MS = 15_000
const RETRY_PAUSE_MS = 1_000
// For the headers only: the body of a video goes on for as long as it plays.
const ANSWER_TIMEOUT_MS = 5_000
const SIGNED_URL_TTL_SECONDS = 60
const MACHINE_AWAY = new Set([502, 503, 504])

export type StoredLink = Pick<PublishedEntry, 'workspace_id' | 'agent_id' | 'stored_on'>

// `response` carries the bytes (200, 206, or 416 with none), under headers that are not to be trusted:
// the hub names the type itself. `waiting`: the machine is restarting or waking up. `unavailable`: there
// is nothing to wait for.
export type PublishedRead = { state: 'ok'; response: Response } | { state: 'waiting' } | { state: 'unavailable' }
export type Unserved = Exclude<PublishedRead['state'], 'ok'>

type Answer = Response | 'silent' | 'absent'

async function askMachine(workspaceId: number, base: string, key: string, range: string | null): Promise<Answer> {
    const engine = await findWorkspaceEngine(workspaceId)
    if (!engine) return 'absent'
    const answering = new AbortController()
    const timer = setTimeout(() => answering.abort(new DOMException('The machine did not answer in time', 'TimeoutError')), ANSWER_TIMEOUT_MS)
    try {
        const response = await fetchRawFile(engine.conn, base, key, range, answering.signal)
        if (response.ok || response.status === 416) return response
        discardBody(response)
        return MACHINE_AWAY.has(response.status) ? 'silent' : 'absent'
    } catch (err) {
        if (err instanceof EngineUnreachableError) return 'silent'
        throw err
    } finally {
        clearTimeout(timer)
    }
}

async function readFromMachine(link: StoredLink, key: string, range: string | null, visit: boolean): Promise<PublishedRead> {
    const engineAgentId = await engineAgentIdOf(link.agent_id)
    if (!engineAgentId) return { state: 'unavailable' }
    const base = agentPublishedBase(engineAgentId)
    const deadline = Date.now() + (visit ? VISIT_RETRY_MS : 0)
    for (;;) {
        const answer = await askMachine(link.workspace_id, base, key, range)
        if (answer instanceof Response) return { state: 'ok', response: answer }
        // A workspace asleep has no machine, and an empty one while its data comes back.
        if (answer === 'absent') return { state: visit && (await wakeIfAsleep(link.workspace_id)) ? 'waiting' : 'unavailable' }
        if (Date.now() + RETRY_PAUSE_MS > deadline) return { state: 'waiting' }
        await sleep(RETRY_PAUSE_MS)
    }
}

async function readFromBucket(key: string, range: string | null): Promise<PublishedRead> {
    const { data } = await createServiceRoleClient().storage.from(PUBLISHED_BUCKET).createSignedUrl(key, SIGNED_URL_TTL_SECONDS)
    if (!data?.signedUrl) return { state: 'unavailable' }
    const response = await fetch(data.signedUrl, { headers: range ? { Range: range } : undefined })
    if (response.ok || response.status === 416) return { state: 'ok', response }
    discardBody(response)
    return { state: 'unavailable' }
}

function read(link: StoredLink, key: string, range: string | null, visit: boolean): Promise<PublishedRead> {
    return link.stored_on === 'machine' ? readFromMachine(link, key, range, visit) : readFromBucket(key, range)
}

const today = () => new Date().toISOString().slice(0, 10)

// A page people open keeps its workspace awake (`workspaces_last_activity`). Once a day per link is
// enough to say so, and `updated_at` stays the date of the publish.
async function noteVisit(entry: Pick<PublishedEntry, 'id' | 'last_visited_on'>): Promise<void> {
    if (entry.last_visited_on === today()) return
    const { error } = await createServiceRoleClient().from('published_files').update<Database['public']['Tables']['published_files']['Update']>({ last_visited_on: today() }).eq('id', entry.id)
    if (error) console.warn('[published] visit not noted', entry.id, error.message)
}

// For someone who opens the link, once let through: it waits out a restart and wakes a workspace asleep.
export async function readForVisitor(entry: StoredLink & Pick<PublishedEntry, 'id' | 'last_visited_on'>, key: string, range: string | null = null): Promise<PublishedRead> {
    const [answer] = await Promise.all([read(entry, key, range, true), noteVisit(entry)])
    return answer
}

// For a list, a preview card or a capture: nobody is waiting for the page, so nothing wakes and a
// machine that does not answer is asked once.
export async function readInPassing(link: StoredLink, key: string): Promise<Buffer | null> {
    const answer = await read(link, key, null, false)
    return answer.state === 'ok' ? Buffer.from(await answer.response.arrayBuffer()) : null
}
