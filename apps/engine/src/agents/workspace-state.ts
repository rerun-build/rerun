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
// The tag alone on its line: a memory or a skill may name it within a line of the state.
const STATE_BLOCK = /^<workspace_state>\n((?:(?!^<workspace_state>\n)[\s\S])*?)\n<\/workspace_state>/gm
const SECTION = /<([a-z_]+)>\n([\s\S]*?)\n<\/\1>/g
const GONE = '(none now)'

// A list one line per item, that grows by a line at a time: the memory index holds hundreds of
// memories and one of them changes on most turns, so it goes as the lines that moved (RER-1162).
const LINE_SECTIONS = new Set(['memory_index'])
const CHANGES_SUFFIX = '_changes'
const ADDED = 'Added or changed:'
const REMOVED = 'No longer listed:'

const NOT_THE_USER = "It is attached to the message for you, the user did not write it: its language, its time zone and the places it names never decide the language you answer in, the user's own words after it do."
const FIRST_LEAD = `The current state of your workspace. ${NOT_THE_USER}`
const UPDATE_LEAD = `What changed in your workspace since the state given earlier in this conversation: each section here replaces the earlier copy of the same name, except a section ending in "${CHANGES_SUFFIX}", which lists only the lines added to or gone from the list of that name. ${NOT_THE_USER}`

function sectionsOf(text: string): Map<string, string> {
    return new Map([...text.matchAll(SECTION)].map(match => [match[1], match[2]]))
}

const linesOf = (body: string) => body.split('\n').filter(line => line.trim())

type KnownState = { sections: Map<string, string>; lines: Map<string, Set<string>> }

function applyChanges(lines: Set<string>, changes: string): void {
    let target: 'added' | 'removed' | undefined
    for (const line of linesOf(changes)) {
        if (line === ADDED) target = 'added'
        else if (line === REMOVED) target = 'removed'
        else if (target === 'added') lines.add(line)
        else if (target === 'removed') lines.delete(line)
    }
}

function stateInHistory(history: ModelMessage[]): KnownState {
    const known: KnownState = { sections: new Map(), lines: new Map() }
    for (const message of history) {
        if (message.role !== 'user') continue
        for (const text of contextTexts(message.content))
            for (const block of text.matchAll(STATE_BLOCK))
                for (const [name, body] of sectionsOf(block[1])) {
                    const listName = name.slice(0, -CHANGES_SUFFIX.length)
                    if (name.endsWith(CHANGES_SUFFIX) && LINE_SECTIONS.has(listName)) {
                        const lines = known.lines.get(listName)
                        if (lines) applyChanges(lines, body)
                    } else {
                        known.sections.set(name, body)
                        if (LINE_SECTIONS.has(name)) known.lines.set(name, new Set(linesOf(body)))
                    }
                }
    }
    return known
}

const sectionText = (name: string, body: string) => `<${name}>\n${body}\n</${name}>`

// The lines that moved since the copy the conversation holds, or the whole list when they would say more.
function lineSectionUpdate(name: string, body: string, known: Set<string>): string | undefined {
    const now = new Set(linesOf(body))
    const added = [...now].filter(line => !known.has(line))
    const removed = [...known].filter(line => !now.has(line))
    if (added.length === 0 && removed.length === 0) return undefined
    const changes = [added.length ? [ADDED, ...added] : [], removed.length ? [REMOVED, ...removed] : []]
        .filter(list => list.length)
        .map(list => list.join('\n'))
        .join('\n\n')
    return changes.length < body.length ? sectionText(`${name}${CHANGES_SUFFIX}`, changes) : sectionText(name, body)
}

const block = (lead: string, sections: string[]) => `<workspace_state>\n${lead}\n\n${sections.join('\n\n')}\n</workspace_state>`

/** The whole state, for a conversation that holds none of it: a summary drops what came before it. */
export function wholeWorkspaceState(state: string): string {
    return state.trim() ? block(FIRST_LEAD, [state.trim()]) : ''
}

/** What the next turn has to carry so the conversation holds the state as it is now, or '' when it already does. */
export function workspaceStateUpdate(state: string, history: ModelMessage[]): string {
    const { sections: known, lines: knownLines } = stateInHistory(history)
    if (known.size === 0) return wholeWorkspaceState(state)
    const now = sectionsOf(state)
    const changed = [...now].flatMap(([name, body]) => {
        const lines = knownLines.get(name)
        if (lines) return lineSectionUpdate(name, body, lines) ?? []
        return known.get(name) !== body ? [sectionText(name, body)] : []
    })
    const gone = [...known].filter(([name, body]) => !now.has(name) && body !== GONE).map(([name]) => sectionText(name, GONE))
    return changed.length || gone.length ? block(UPDATE_LEAD, [...changed, ...gone]) : ''
}
