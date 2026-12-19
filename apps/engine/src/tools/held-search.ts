import type { ToolSet } from 'ai'

// What the searches over the tools a run holds back share: how a query is read, how the tools are
// ranked, and which tools the model is still sent.

export const SEARCH_DEFAULT_LIMIT = 8
export const SEARCH_MAX_LIMIT = 20

// A word this short is only looked for whole: `in` is not found in `linear`, nor `an` in `channel`.
const PARTIAL_MATCH_MIN_CHARS = 4
const FILLER_WORDS = new Set(['an', 'the', 'to', 'of', 'in', 'on', 'for', 'and', 'or', 'with', 'from', 'by', 'at', 'my', 'me', 'is', 'are', 'it', 'its', 'that', 'into', 'as', 'be', 'all', 'any', 'some'])

const NAME_WORD_SCORE = 4
const NAME_PART_SCORE = 3
const DESCRIPTION_SCORE = 1

export type SearchableTool = { name: string; description: string }

// `listIssues` and `list_issues` are the same two words, and `issues` finds `issue`.
export function wordsOf(text: string): string[] {
    return text
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(word => word.length > 1)
        .map(word => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word))
}

function scoreOf(tool: SearchableTool, queryWords: string[]): number {
    const nameWords = wordsOf(tool.name)
    const descriptionWords = wordsOf(tool.description)
    let score = 0
    for (const word of queryWords) {
        const carries = (candidate: string) => candidate === word || (word.length >= PARTIAL_MATCH_MIN_CHARS && candidate.includes(word))
        if (nameWords.includes(word)) score += NAME_WORD_SCORE
        else if (nameWords.some(carries)) score += NAME_PART_SCORE
        else if (descriptionWords.some(carries)) score += DESCRIPTION_SCORE
    }
    return score
}

// "create an issue in linear" is asked with `create`, `issue` and `linear`. A query made of filler
// words only is kept as it is.
function queryWordsOf(text: string): string[] {
    const words = [...new Set(wordsOf(text))]
    const meaningful = words.filter(word => !FILLER_WORDS.has(word))
    return meaningful.length > 0 ? meaningful : words
}

function limitOf(limit: number | undefined): number {
    if (limit === undefined || !Number.isFinite(limit)) return SEARCH_DEFAULT_LIMIT
    return Math.min(Math.max(Math.trunc(limit), 1), SEARCH_MAX_LIMIT)
}

// The pieces keep their case: `getChannelMessages` is still three words once it is not a full name.
// Names come quoted, in backticks or as a JSON array too, or after the `select:` of the Claude CLI's
// ToolSearch, which a model carries over to tool_search and mcp_search.
export function queryPiecesOf(text: string): string[] {
    return text
        .trim()
        .split(/[\s,"'`[\]]+/)
        .map(piece => piece.replace(/^select:/i, ''))
        .filter(Boolean)
}

// Full names give exactly those tools. Otherwise the tools are ranked by the words of the query they
// carry, a word of the name weighing more than one of the description, the tool named like the query
// first. `shortName` is the other name a tool answers to, when it has one: it names the tool when the
// query is made of names only. `named` are the matches asked for by a name rather than found by words.
export function rankTools<T extends SearchableTool>(tools: T[], query: string, limit?: number, shortName: (tool: T) => string = tool => tool.name): { matches: T[]; total: number; named: T[] } {
    const asked = query.trim()
    if (!asked) return { matches: [], total: 0, named: [] }
    const pieces = queryPiecesOf(asked)
    if (pieces.length === 0) return { matches: [], total: 0, named: [] }
    const askedNames = new Set(pieces.map(piece => piece.toLowerCase()))
    const answersTo = (tool: T, name: string) => tool.name.toLowerCase() === name || shortName(tool).toLowerCase() === name
    const onlyNames = [...askedNames].every(name => tools.some(tool => answersTo(tool, name)))
    const fullyNamed = tools.filter(tool => askedNames.has(tool.name.toLowerCase()))
    const foundNames = new Set(fullyNamed.map(tool => tool.name.toLowerCase()))
    const words = pieces.filter(piece => !foundNames.has(piece.toLowerCase()))
    if (words.length === 0) {
        const matches = fullyNamed.slice(0, limitOf(limit))
        return { matches, total: fullyNamed.length, named: matches }
    }
    const queryWords = queryWordsOf(words.join(' '))
    const isNamed = (tool: T) => fullyNamed.includes(tool) || (onlyNames && askedNames.has(shortName(tool).toLowerCase()))
    const ranked = tools
        .map((tool, position) => ({ tool, position, score: isNamed(tool) ? Number.POSITIVE_INFINITY : scoreOf(tool, queryWords) }))
        .filter(candidate => candidate.score > 0)
        .sort((a, b) => (a.score === b.score ? a.position - b.position : b.score - a.score))
    const matches = ranked.slice(0, limitOf(limit)).map(candidate => candidate.tool)
    return { matches, total: ranked.length, named: matches.filter(isNamed) }
}

// The tools the model is sent, the same on every step of every run of the conversation: everything
// but the tools held back. Those stay in the set, so a call that names one still runs.
export function sentToolNames(tools: ToolSet, heldBack: ReadonlyArray<{ name: string }>): string[] {
    const held = new Set(heldBack.map(entry => entry.name))
    return Object.keys(tools).filter(name => !held.has(name))
}
