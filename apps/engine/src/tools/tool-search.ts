import { asSchema, jsonSchema, tool, type Tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { SEARCH_DEFAULT_LIMIT, SEARCH_MAX_LIMIT, queryPiecesOf, rankTools } from './held-search.js'
import { repairNullToolInput } from '../runtime/tool-repair.js'
import { canonicalBridgeName } from './builtin/hitl.js'
import { heldCallTool, type HeldWire } from './held-wire.js'
import { MCP_CALL_TOOL, MCP_SEARCH_TOOL, type McpCatalogEntry } from './mcp-search.js'
import { mcpToolNameFor } from './mcp.js'
import type { Logger } from '../lib/logger.js'
import { BRIDGE_SERVER_NAME } from '../agents/types.js'

// The agent's own tools that few runs use are not sent to the model either: it is told which groups
// it has and the names of their tools, reads the schema of the ones it needs in the result of a
// search, and runs them through one generic call, as it does for a heavy set of MCP tools. A group is
// held back whole: a model that sees `trigger_create` in its list and not `trigger_delete` takes the
// one it sees.

export const TOOL_SEARCH_TOOL = 'tool_search'
// The one tool every own tool held back is run through, see `held-wire.ts`.
export const TOOL_CALL_TOOL = 'tool_call'
// Azure OpenAI and OpenAI's own `/chat/completions`, which a custom endpoint speaks, refuse a request
// that carries more tools.
export const MAX_SENT_TOOLS = 128

// `description` and `inputSchema` are the ones the model would get with the tool in its list.
export type HeldTool = { name: string; description: string; inputSchema: unknown }
export type HeldGroup = { name: string; description: string; tools: HeldTool[] }

// Where a run writes what its model did with the tools held back: a search, a name that is no tool,
// arguments refused. Read in the box's journal, the only trace of a tool the model could not reach.
export type HeldLog = { logger: Pick<Logger, 'info' | 'warn'>; agent: string }

// The tools of the agent's MCP servers under the names the model is given, and whether they are held
// back behind `mcp_search` and `mcp_call`. A small model takes a server for a group of `tool_search`,
// or names a tool as its server does: both are pointed to the name to call (RER-1443).
// `cliSearch`: a CLI that holds the MCP tools back behind a search of its own (the Claude CLI's
// ToolSearch), which neither tool_search nor tool_call reaches. The engine knows only the servers
// there, the CLI lists their tools (RER-1473).
export type McpReach = { tools: Pick<McpCatalogEntry, 'name' | 'server' | 'tool'>[]; held: boolean; cliSearch?: { tool: string; servers: string[] } }
type McpToolRef = McpReach['tools'][number]
export const NO_MCP: McpReach = { tools: [], held: false }
const MCP_NAMES_SHOWN = 30

function serversOf(refs: McpToolRef[]): string[] {
    return [...new Set(refs.map(ref => ref.server))]
}

function serverNamesOf(mcp: McpReach): string[] {
    return mcp.cliSearch?.servers ?? serversOf(mcp.tools)
}

// Told to call ToolSearch, Haiku called mcp__rerun__ToolSearch, the way Rerun's own tools are named:
// 15 times in 10 runs of the RER-1473 bench.
export function cliSearchNamedAlone(tool: string): string {
    return `${tool} is the CLI's own tool: call it by that name alone, never as mcp__${BRIDGE_SERVER_NAME}__${tool}.`
}

// A tool named `mcp__<server>__<tool>` after a server of the run, when its CLI holds them back.
function cliHeldTool(mcp: McpReach, asked: string): McpToolRef | undefined {
    const name = asked.trim()
    const server = mcp.cliSearch?.servers.find(candidate => name.toLowerCase().startsWith(`mcp__${candidate.toLowerCase()}__`))
    const tool = server ? name.slice(`mcp__${server}__`.length) : ''
    return server && tool ? { name, server, tool } : undefined
}

// By its name or, given as a group, by the start of it when only one server begins so ("replient"):
// words of a query would too often begin the name of a server they are not about.
function mcpServerNamed(mcp: McpReach, asked: string, { orItsStart = false } = {}): string | undefined {
    const wanted = asked.trim().toLowerCase()
    if (!wanted) return undefined
    const servers = serverNamesOf(mcp)
    const exact = servers.find(server => server.toLowerCase() === wanted)
    if (exact || !orItsStart) return exact
    const starting = servers.filter(server => server.toLowerCase().startsWith(wanted))
    return starting.length === 1 ? starting[0] : undefined
}

// The name the model is given or the one a CLI gives, both naming one tool of one server. `wanted` is
// in lower case.
function isFullMcpName(ref: McpToolRef, wanted: string): boolean {
    return ref.name.toLowerCase() === wanted || mcpToolNameFor('claude', ref.server, ref.tool).toLowerCase() === wanted
}

// A tool asked for by the name the model is given, by its CLI name or by its name on its server.
function mcpToolsNamed(mcp: McpReach, asked: string): McpToolRef[] {
    if (mcp.cliSearch) {
        const held = cliHeldTool(mcp, asked)
        return held ? [held] : []
    }
    const wanted = asked.trim().toLowerCase()
    if (!wanted) return []
    const exact = mcp.tools.filter(ref => isFullMcpName(ref, wanted))
    return exact.length > 0 ? exact : mcp.tools.filter(ref => ref.tool.toLowerCase() === wanted)
}

function namesLine(refs: McpToolRef[]): string {
    const shown = refs.slice(0, MCP_NAMES_SHOWN).map(ref => ref.name)
    return refs.length > shown.length ? `${shown.join(', ')} and ${refs.length - shown.length} more` : shown.join(', ')
}

function mcpToolsNote(refs: McpToolRef[], mcp: McpReach): string {
    const servers = serversOf(refs)
    const whose = servers.length === 1 ? `your MCP server "${servers[0]}"` : `your MCP servers ${servers.map(server => `"${server}"`).join(', ')}`
    if (mcp.cliSearch) return `They are tools of ${whose}, which wait behind ${mcp.cliSearch.tool}, not behind ${TOOL_SEARCH_TOOL}: call ${mcp.cliSearch.tool} with "select:${refs.map(ref => ref.name).join(',')}" to load them, then call each one directly, by its name. ${cliSearchNamedAlone(mcp.cliSearch.tool)}`
    return mcp.held
        ? `They are tools of ${whose}, not in your tool list: get their input schema with ${MCP_SEARCH_TOOL} and run them with ${MCP_CALL_TOOL}, by these exact names: ${namesLine(refs)}.`
        : `They are tools of ${whose}, already in your tool list: call each one directly, as a tool of its own, with no search first. Their exact names: ${namesLine(refs)}.`
}

function mcpServerAnswer(mcp: McpReach, server: string): { answer: SearchAnswer; mcpTools: McpToolRef[] } {
    const cli = mcp.cliSearch
    if (cli) {
        const note = `"${server}" is one of your MCP servers, not a group of ${TOOL_SEARCH_TOOL}. Its tools are named mcp__${server}__<tool> and wait behind ${cli.tool}: call ${cli.tool} with a few words of what you need, or with "select:mcp__${server}__<tool>" for the ones you know, then call them directly. ${cliSearchNamedAlone(cli.tool)}`
        return { answer: { tools: [], note }, mcpTools: [] }
    }
    const refs = mcp.tools.filter(ref => ref.server === server)
    return {
        answer: { tools: [], note: `"${server}" is one of your MCP servers, not a group of ${TOOL_SEARCH_TOOL}. ${mcpToolsNote(refs, mcp)}` },
        mcpTools: refs,
    }
}

// Ends a note that found nothing, so that a server's name misspelt still leads to its tools.
function mcpServersLine(mcp: McpReach): string {
    const servers = serverNamesOf(mcp)
    if (servers.length === 0) return ''
    const listed = servers.map(server => `"${server}"`).join(', ')
    if (mcp.cliSearch) return ` Your MCP servers (${listed}) are not searched here: load their tools with ${mcp.cliSearch.tool} ("select:mcp__<server>__<tool>", or a few words), then call them directly. ${cliSearchNamedAlone(mcp.cliSearch.tool)}`
    return mcp.held
        ? ` Your MCP servers (${listed}) are not searched here: find their tools with ${MCP_SEARCH_TOOL}.`
        : ` Your MCP servers (${listed}) are not searched here: their tools are already in your tool list, named <server>_<tool>, and are called directly.`
}

export function heldToolOf(name: string, t: Tool): HeldTool {
    return { name, description: t.description ?? '', inputSchema: asSchema(t.inputSchema).jsonSchema }
}

export function heldGroup(name: string, description: string, tools: ToolSet): HeldGroup {
    return { name, description, tools: Object.entries(tools).map(([toolName, t]) => heldToolOf(toolName, t)) }
}

// A tool of the run's list asked for by its name, on the bridge of a CLI. The CLI may leave it out of
// the list it shows its model: Antigravity drops the heaviest tools of a long list (RER-1496).
export type ListedToolLookup = (name: string) => HeldTool | undefined

const listedNote = (found: HeldTool[]) =>
    `${found.map(listed => listed.name).join(', ')} ${found.length === 1 ? 'is' : 'are'} in your tool list. If your list does not show ${found.length === 1 ? 'it' : 'them'}, run ${found.length === 1 ? 'it' : 'them'} with ${TOOL_CALL_TOOL}, by ${found.length === 1 ? 'this name' : 'these names'}.`

// The rest of the answer stays: a tool of the list found leaves the other words of the query asked.
const withListed = (found: HeldTool[], note: string): string => (found.length > 0 ? `${listedNote(found)} ${note.trim()}` : note)

// A model that knows the name of a tool held back sometimes calls it before reading its schema. The
// tool then checks its arguments itself, and a refusal carries the schema the model did not have:
// its next call is the right one, where a bare validation error leaves it guessing field by field.
export function checkingItsArguments(name: string, held: Tool, log?: HeldLog): Tool {
    const execute = held.execute
    if (!execute) return held
    const schema = asSchema(held.inputSchema)
    const validate = async (input: unknown) => (schema.validate ? await schema.validate(input) : { success: true as const, value: input })
    return {
        ...held,
        inputSchema: jsonSchema(schema.jsonSchema),
        execute: async (input: unknown, options: Parameters<typeof execute>[1]) => {
            let checked = await validate(input)
            // An optional field sent as null is the field left out, as for a tool of the list.
            const withoutNulls = checked.success ? null : repairNullToolInput(JSON.stringify(input ?? {}))
            if (withoutNulls !== null) checked = await validate(JSON.parse(withoutNulls))
            if (!checked.success) {
                log?.logger.warn({ agent: log.agent, tool: name }, 'held tool arguments rejected')
                return { error: `These arguments do not fit ${name}: ${checked.error.message} Nothing was run.`, inputSchema: schema.jsonSchema }
            }
            return execute(checked.value as never, options)
        },
    } as Tool
}

export function heldToolsOf(groups: HeldGroup[]): HeldTool[] {
    return groups.flatMap(group => group.tools)
}

export function toolWire(groups: HeldGroup[], listed?: readonly string[]): HeldWire {
    return { callTool: TOOL_CALL_TOOL, names: heldToolsOf(groups).map(held => held.name), ...(listed?.length ? { listed } : {}) }
}

function groupNamed(groups: HeldGroup[], name: string): HeldGroup | undefined {
    const wanted = name.trim().toLowerCase()
    return groups.find(group => group.name.toLowerCase() === wanted)
}

const groupsLine = (groups: HeldGroup[]): string => groups.map(group => `${group.name} (${group.tools.map(held => held.name).join(', ')})`).join('; ')

// What the system prompt says of the tools held back: without their names a model does not look for
// a tool it cannot see.
export function toolsOnDemandNote(groups: HeldGroup[]): string {
    if (groups.length === 0) return ''
    const lines = groups.map(group => `- ${group.name}: ${group.description} Tools: ${group.tools.map(held => held.name).join(', ')}.`)
    return `Some of your tools are not in your tool list, to keep it short. They work in this run exactly like the ones in the list, and an instruction that names one of them means it. To use one, call ${TOOL_SEARCH_TOOL} with its name, or several names at once, to get its input schema, then run it with ${TOOL_CALL_TOOL}. Never tell the user you cannot do what one of them does, and never use another tool in its place. A schema you already got in this conversation still holds: search again only for a tool whose schema is no longer in it.\n\n${lines.join('\n')}`
}

export function toolSearchTool(groups: HeldGroup[], log?: HeldLog, mcp: McpReach = NO_MCP, listed?: ListedToolLookup): ToolSet {
    const all = heldToolsOf(groups)
    return {
        [TOOL_SEARCH_TOOL]: tool({
            description: `Get the input schema of the tools your instructions list under tools_on_demand: give exact names, several at once, or a few words of what you need, a group alone for its tools, nothing to list them. Run one with ${TOOL_CALL_TOOL}.`,
            inputSchema: z.object({
                query: z.string().optional().describe('Exact tool names ("trigger_create trigger_delete"), or words for the action you need ("recurring task").'),
                group: z.string().optional().describe('Name of a group, to search or list only its tools.'),
                limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).optional().describe(`How many tools to return at most, ${SEARCH_DEFAULT_LIMIT} by default.`),
            }),
            execute: async ({ query, group, limit }) => {
                const { answer, mcpTools } = searchAnswer(groups, all, mcp, { query, group, limit }, listed)
                const pointed = mcpTools ? { mcpTools: mcpTools.slice(0, MCP_NAMES_SHOWN).map(ref => ref.name), mcpToolsTotal: mcpTools.length } : {}
                log?.logger.info({ agent: log.agent, query: query?.trim() || undefined, group: group?.trim() || undefined, found: answer.tools?.map(found => found.name) ?? [], total: answer.total ?? 0, ...pointed }, 'held tool search')
                return answer
            },
        }),
    }
}

type SearchAnswer = { tools?: { name: string; description: string; inputSchema: unknown }[]; total?: number; groups?: unknown[]; note?: string }

// `mcpTools`, for the journal: the MCP tools the answer pointed to.
function searchAnswer(groups: HeldGroup[], all: HeldTool[], mcp: McpReach, { query, group, limit }: { query?: string; group?: string; limit?: number }, listed?: ListedToolLookup): { answer: SearchAnswer; mcpTools?: McpToolRef[] } {
    const scoped = group?.trim() ? groupNamed(groups, group) : undefined
    if (group?.trim() && !scoped) {
        const server = mcpServerNamed(mcp, group, { orItsStart: true })
        if (server) return mcpServerAnswer(mcp, server)
        return { answer: { tools: [], note: `No group is named "${group.trim()}". Your groups and their tools: ${groupsLine(groups)}.${mcpServersLine(mcp)}` } }
    }
    if (!query?.trim() && !scoped) {
        return {
            answer: {
                groups: groups.map(listed => ({ group: listed.name, about: listed.description, tools: listed.tools.map(held => held.name) })),
                note: `Names only: call ${TOOL_SEARCH_TOOL} again with the names of the ones you need to get their input schema.${mcpServersLine(mcp)}`,
            },
        }
    }
    // A group asked for alone, by its field or as the query, gives its tools.
    const whole = query?.trim() ? (scoped ? undefined : groupNamed(groups, query)) : scoped
    let mcpNamed: McpToolRef[] = []
    let alsoMcp = ''
    let rankedQuery = query ?? ''
    let listedFound: HeldTool[] = []
    if (!whole && !scoped && query?.trim()) {
        const server = mcpServerNamed(mcp, query)
        if (server) return mcpServerAnswer(mcp, server)
        const allPieces = queryPiecesOf(query)
        const listedOf = (piece: string) => listed?.(canonicalBridgeName(piece))
        listedFound = [...new Map(allPieces.flatMap(piece => listedOf(piece) ?? []).map(found => [found.name, found])).values()]
        const pieces = allPieces.filter(piece => !listedOf(piece))
        if (listedFound.length > 0 && pieces.length === 0) return { answer: { tools: listedFound, note: listedNote(listedFound) } }
        const heldNames = new Set(all.map(held => held.name.toLowerCase()))
        const namedBy = pieces.map(piece => mcpToolsNamed(mcp, piece))
        mcpNamed = [...new Set(namedBy.flat())]
        // Only MCP tools named: ranked against the tools held back, their words would match unrelated ones.
        // A query with one word more ("search docs" beside a server's `search`) is still ranked.
        if (mcpNamed.length > 0 && pieces.every((piece, i) => namedBy[i]!.length > 0 && !heldNames.has(piece.toLowerCase()))) {
            return { answer: { tools: listedFound, note: withListed(listedFound, mcpToolsNote(mcpNamed, mcp)) }, mcpTools: mcpNamed }
        }
        if (mcpNamed.length > 0) alsoMcp = ` ${mcpToolsNote(mcpNamed, mcp)}`
        // The engine cannot list the tools a CLI holds back: any word that is not a tool held here
        // (`search_orders`, "gmail fetch emails") may be one of theirs, which ranking never finds.
        else if (mcp.cliSearch && pieces.some(piece => !heldNames.has(piece.toLowerCase()))) alsoMcp = mcpServersLine(mcp)
        // A full MCP name is no word to rank the tools held back by; a short one (`search`) still is.
        rankedQuery = pieces.filter(piece => heldNames.has(piece.toLowerCase()) || !(mcp.tools.some(ref => isFullMcpName(ref, piece.toLowerCase())) || cliHeldTool(mcp, piece))).join(' ')
    }
    const mcpTools = mcpNamed.length > 0 ? mcpNamed : undefined
    const ranked = whole ? { matches: whole.tools, total: whole.tools.length } : rankTools(scoped?.tools ?? all, rankedQuery, SEARCH_MAX_LIMIT)
    const alsoListed = listedFound.length > 0 ? ` ${listedNote(listedFound)}` : ''
    if (ranked.matches.length === 0) {
        const nothing = `No tool matches these words. Your groups and their tools: ${groupsLine(scoped ? [scoped] : groups)}.${alsoMcp || mcpServersLine(mcp)}`
        return { answer: { tools: listedFound, note: withListed(listedFound, nothing) }, mcpTools }
    }
    const shown = ranked.matches.slice(0, limit ?? SEARCH_DEFAULT_LIMIT)
    // Named, so a tool the limit cut is not taken for one that does not exist.
    const cut = ranked.matches.slice(shown.length).map(match => match.name)
    const note = (cut.length > 0 ? `Also match, not shown: ${cut.join(', ')}. Call ${TOOL_SEARCH_TOOL} with their exact names to get them.` : '') + alsoMcp + alsoListed
    return {
        answer: {
            tools: [...listedFound, ...shown.map(match => ({ name: match.name, description: match.description, inputSchema: match.inputSchema }))],
            total: ranked.total + listedFound.length,
            ...(note ? { note: note.trim() } : {}),
        },
        mcpTools,
    }
}

// The family a person switched off that holds a tool, or null.
export type SwitchedOffLookup = (name: string) => string | null

// `mcpName`: a tool of the MCP servers named as its server or a CLI names it, not as the run does.
// `cliDeferred`: a tool of the MCP servers its CLI holds back behind a search of its own.
type NotFoundReason = 'inList' | 'mcp' | 'mcpName' | 'cliDeferred' | 'switchedOff' | 'none'

function notFoundAnswer(asked: string, inList: (name: string) => boolean, mcp: McpReach, switchedOff: SwitchedOffLookup): { reason: NotFoundReason; text: string } {
    const name = asked.trim()
    const mcpNamed = mcpToolsNamed(mcp, name)
    const mcpTool = mcpNamed.find(ref => ref.name === name)
    if (inList(name) && mcpTool) {
        return { reason: 'inList', text: `"${name}" is the tool ${mcpTool.tool} of your MCP server "${mcpTool.server}", and it is in your tool list as a tool of its own: call ${name} itself, the way you called ${TOOL_CALL_TOOL}, with its arguments. Nothing was run.` }
    }
    if (inList(name)) return { reason: 'inList', text: `"${name}" is in your tool list: call it directly, not through ${TOOL_CALL_TOOL}. Nothing was run.` }
    if (mcp.cliSearch && mcpTool) {
        return { reason: 'cliDeferred', text: `"${name}" is a tool of your MCP server "${mcpTool.server}", not one ${TOOL_CALL_TOOL} runs: load it with ${mcp.cliSearch.tool} ("select:${name}"), then call ${name} directly. Nothing was run. ${cliSearchNamedAlone(mcp.cliSearch.tool)}` }
    }
    if (mcp.held && mcpTool) return { reason: 'mcp', text: `"${name}" is a tool of your MCP servers: run it with ${MCP_CALL_TOOL}, with the input schema ${MCP_SEARCH_TOOL} gives for it. Nothing was run.` }
    if (mcpNamed.length > 0) return { reason: 'mcpName', text: `"${name}" is not the name to call. ${mcpToolsNote(mcpNamed, mcp)} Nothing was run.` }
    const family = switchedOff(name)
    if (family) return { reason: 'switchedOff', text: `"${name}" belongs to ${family}, a capability a person switched off for you. Nothing was run. Tell the user, and that they can switch it back on in your Capabilities.` }
    return { reason: 'none', text: `None of your tools is named "${asked}". Nothing was run. Call ${TOOL_SEARCH_TOOL} with no argument to list the tools you can run this way.${mcp.cliSearch ? mcpServersLine(mcp) : ''}` }
}

function notFound(asked: string, inList: (name: string) => boolean, mcp: McpReach = NO_MCP, switchedOff: SwitchedOffLookup = () => null, log?: HeldLog): string {
    const { reason, text } = notFoundAnswer(asked, inList, mcp, switchedOff)
    log?.logger.warn({ agent: log.agent, asked, reason }, 'held tool not found')
    return text
}

const TOOL_CALL_DESCRIPTION = `Run one of your tools that is not in your tool list. Give its exact name, and its arguments as the input schema ${TOOL_SEARCH_TOOL} returned for it describes them.`
const TOOL_CALL_NAME_DESCRIPTION = 'Exact name of the tool, as your instructions list it under tools_on_demand.'

// `inList` tells a tool the model is sent from a name that is no tool at all, `mcp` the tools of the
// MCP servers (only `mcp_call` runs them when they are held back), and `switchedOff` a tool a person
// took away with its family.
export function toolCallTool(inList: (name: string) => boolean, mcp: McpReach, switchedOff?: SwitchedOffLookup, log?: HeldLog): ToolSet {
    return { [TOOL_CALL_TOOL]: heldCallTool({ description: TOOL_CALL_DESCRIPTION, nameDescription: TOOL_CALL_NAME_DESCRIPTION, notFound: asked => notFound(asked, inList, mcp, switchedOff, log) }) }
}

// A CLI runs the engine's tools through its bridge, where no middleware stands between the model and
// the tool: there the call tool runs the tool it names itself. `heldTool` gives the tool held back
// under a name, as the run holds it: checking its own arguments, but for a card. A card is checked
// here, and refused by throwing: a thrown call is stored as a refused one, never as a card pending.
export function bridgedToolCallTool(heldTool: (name: string) => Tool | undefined, inList: (name: string) => boolean, switchedOff?: SwitchedOffLookup, log?: HeldLog, mcp: McpReach = NO_MCP): ToolSet {
    return {
        [TOOL_CALL_TOOL]: tool({
            description: TOOL_CALL_DESCRIPTION,
            inputSchema: z.object({
                tool: z.string().describe(TOOL_CALL_NAME_DESCRIPTION),
                arguments: z.record(z.string(), z.unknown()).optional().describe("The tool's arguments, following its input schema."),
            }),
            execute: async ({ tool: asked, arguments: given = {} }, options) => {
                const name = canonicalBridgeName(asked.trim())
                const held = heldTool(name)
                if (!held?.execute) return { error: notFound(asked, candidate => inList(canonicalBridgeName(candidate)), mcp, candidate => switchedOff?.(canonicalBridgeName(candidate)) ?? null, log) }
                const schema = asSchema(held.inputSchema)
                const checked = schema.validate ? await schema.validate(given) : { success: true as const, value: given }
                if (!checked.success) log?.logger.warn({ agent: log.agent, tool: name }, 'held tool arguments rejected')
                if (!checked.success) throw new Error(`These arguments do not fit ${name}: ${checked.error.message} Nothing was run.`)
                return held.execute(checked.value, options)
            },
        }),
    }
}
