import { CONVERSATION_KEY_MAX_LENGTH, isRecord, type TriggerFireInput } from '@rerun/contracts'
import { getSystemDb } from '../db/systemDb.js'
import { parseJsonOr } from '../lib/json.js'
import { nowIso } from '../lib/ids.js'

const FIELD_RE = /\{([^{}]+)\}/g

function valueAt(payload: unknown, path: string): string | null {
    let current = payload
    for (const step of path.split('.')) {
        if (Array.isArray(current) && /^\d+$/.test(step)) current = current[Number(step)]
        else if (isRecord(current)) current = current[step]
        else return null
    }
    if (typeof current === 'string') return current.trim() || null
    if (typeof current === 'number' && Number.isFinite(current)) return String(current)
    if (typeof current === 'boolean') return String(current)
    return null
}

function firstValue(payload: unknown, alternatives: string): string | null {
    for (const path of alternatives.split('|')) {
        const value = valueAt(payload, path.trim())
        if (value !== null) return value
    }
    return null
}

// `{repository.full_name}#{issue.number}` gives `acme/api#123`. A field the payload does not have
// gives no key at all: the call opens its own conversation rather than one shared by every call that
// lacks it.
export function conversationKeyOf(template: string, fire: TriggerFireInput): string | null {
    const payload = parseJsonOr(fire.body, null)
    if (!isRecord(payload) && !Array.isArray(payload)) return null
    let missing = false
    const key = template.replace(FIELD_RE, (_, alternatives: string) => {
        const value = firstValue(payload, alternatives)
        if (value === null) missing = true
        return value ?? ''
    })
    if (missing) return null
    return key.trim().slice(0, CONVERSATION_KEY_MAX_LENGTH) || null
}

export async function conversationSessionId(agentId: string, key: string): Promise<string | null> {
    const { client } = await getSystemDb(agentId)
    const found = await client.execute({ sql: 'SELECT session_id FROM trigger_conversations WHERE conversation_key = ?', args: [key] })
    const sessionId = found.rows[0]?.session_id
    return typeof sessionId === 'string' ? sessionId : null
}

export async function rememberConversation(agentId: string, key: string, sessionId: string): Promise<void> {
    const { client } = await getSystemDb(agentId)
    await client.execute({ sql: 'INSERT OR REPLACE INTO trigger_conversations (conversation_key, session_id, created_at) VALUES (?, ?, ?)', args: [key, sessionId, nowIso()] })
}
