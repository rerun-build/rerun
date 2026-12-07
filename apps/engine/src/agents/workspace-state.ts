import type { ModelMessage } from 'ai'
import { contextTexts } from '@rerun/contracts'

/**
 * What moves in a coworker's workspace between two turns (its skills, routines, memory index, the
 * brain, its databases, services, the day) rides in the conversation, never in the system prompt: a
 * memory written or a table created would otherwise change the start of every request, and the
 * provider would read the whole conversation again at the price of a cache write. It goes whole the
 * first time a conversation needs it (a new session, after a summary), then only the sections that
 * changed, each one replacing the earlier copy of the same name.
 */
const STATE_BLOCK = /<workspace_state>\n([\s\S]*?)\n<\/workspace_state>/g
const SECTION = /<([a-z_]+)>\n([\s\S]*?)\n<\/\1>/g
const GONE = '(none now)'

const NOT_THE_USER = "It is attached to the message for you, the user did not write it: its language, its time zone and the places it names never decide the language you answer in, the user's own words after it do."
const FIRST_LEAD = `The current state of your workspace. ${NOT_THE_USER}`
const UPDATE_LEAD = `What changed in your workspace since the state given earlier in this conversation: each section here replaces the earlier copy of the same name. ${NOT_THE_USER}`

function sectionsOf(text: string): Map<string, string> {
    return new Map([...text.matchAll(SECTION)].map(match => [match[1], match[2]]))
}

function stateInHistory(history: ModelMessage[]): Map<string, string> {
    const known = new Map<string, string>()
    for (const message of history) {
        if (message.role !== 'user') continue
        for (const text of contextTexts(message.content)) for (const block of text.matchAll(STATE_BLOCK)) for (const [name, body] of sectionsOf(block[1])) known.set(name, body)
    }
    return known
}

const block = (lead: string, sections: string[]) => `<workspace_state>\n${lead}\n\n${sections.join('\n\n')}\n</workspace_state>`

/** The whole state, for a conversation that holds none of it: a summary drops what came before it. */
export function wholeWorkspaceState(state: string): string {
    return state.trim() ? block(FIRST_LEAD, [state.trim()]) : ''
}

/** What the next turn has to carry so the conversation holds the state as it is now, or '' when it already does. */
export function workspaceStateUpdate(state: string, history: ModelMessage[]): string {
    const known = stateInHistory(history)
    if (known.size === 0) return wholeWorkspaceState(state)
    const now = sectionsOf(state)
    const changed = [...now].filter(([name, body]) => known.get(name) !== body).map(([name, body]) => `<${name}>\n${body}\n</${name}>`)
    const gone = [...known].filter(([name, body]) => !now.has(name) && body !== GONE).map(([name]) => `<${name}>\n${GONE}\n</${name}>`)
    return changed.length || gone.length ? block(UPDATE_LEAD, [...changed, ...gone]) : ''
}
