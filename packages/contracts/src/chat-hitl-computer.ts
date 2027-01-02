import { coerceJsonArray } from './json-input.js'
import { mcpLaunchSchema, type McpLaunch } from './remote-mcp-launch.js'
import { unwrapToolOutputEnvelope } from './tool-output.js'

// What the engine adds to the card it delivered: the computer it named, what "Always allow" would
// keep there: a program or a folder (null where the owner's rules are not kept, a command that hides
// what it runs, or a place where secrets live), and for the screen the window it found open.
export type ComputerAlways = { rule: 'program' | 'folder'; value: string; interpreter: boolean }
// `window.id` is the window the computer listed: the session opens on that one, not on whichever
// window of the app is in front once the person said yes. `lasting` is set by an engine that keeps a
// yes to that window for longer: for which coworker, and whether its routines may use it there.
export type ComputerCardLasting = { agentId: string; agentName: string; routines: boolean }
// `mcpLaunch`: the exact launch of an MCP server the card asks to start, as the engine built it, never
// as the coworker wrote it. `admin`: a command runs sudo, which waits for the person who linked the
// computer to turn on Admin commands there.
export type ComputerCardFacts = { computerId: string | null; always: ComputerAlways | null; window: { id: string | null; app: string; title: string } | null; lasting: ComputerCardLasting | null; mcpLaunch: McpLaunch | null; admin: boolean }

function cardLasting(value: { agentId?: unknown; agentName?: unknown; routines?: unknown } | null | undefined): ComputerCardLasting | null {
    if (typeof value?.agentId !== 'string' || !value.agentId) return null
    return { agentId: value.agentId, agentName: typeof value.agentName === 'string' ? value.agentName : '', routines: value.routines === true }
}

// Live from the stream, or reloaded from the history behind its `{ type: 'json', value }` envelope.
export function computerCardFacts(output: unknown): ComputerCardFacts {
    const card = (unwrapToolOutputEnvelope(output) as { card?: { computerId?: unknown; always?: { rule?: unknown; value?: unknown; program?: unknown; interpreter?: unknown } | null; window?: { id?: unknown; app?: unknown; title?: unknown } | null; lasting?: { agentId?: unknown; agentName?: unknown; routines?: unknown } | null; mcpLaunch?: unknown; admin?: unknown } } | null)?.card
    const always = card?.always
    const rule = always?.rule === 'folder' ? 'folder' : 'program'
    const value = typeof always?.value === 'string' && always.value ? always.value : null
    const window = typeof card?.window?.app === 'string' && card.window.app ? { id: typeof card.window.id === 'string' && card.window.id ? card.window.id : null, app: card.window.app, title: typeof card.window.title === 'string' ? card.window.title : '' } : null
    const mcpLaunch = mcpLaunchSchema.safeParse(card?.mcpLaunch)
    return { computerId: typeof card?.computerId === 'string' ? card.computerId : null, always: value ? { rule, value, interpreter: always?.interpreter === true } : null, window, lasting: window ? cardLasting(card?.lasting) : null, mcpLaunch: mcpLaunch.success ? mcpLaunch.data : null, admin: card?.admin === true }
}

// The coworker asking to do something on a computer linked to the workspace (`#studio-pc`): run
// commands, reach paths outside the working folder, or use one window of its screen. `cwd` is the
// folder the commands run in, null for the computer's working folder: the yes is for the commands
// there. `window` is the window the coworker named for the screen, by its app and part of its title.
// `mcp`: the name of an MCP server the card asks to start, alone on its card.
export type ComputerAccessRequest = { computer: string; reason: string; commands: string[]; cwd: string | null; paths: string[]; screen: boolean; window: ScreenWindowName | null; mcp?: string | null }

export type ScreenWindowName = { app: string; title: string | null }

// `always` is the rule the person kept with their yes, already written to the computer's settings.
export type ComputerAccessDecision = { computer: string; decision: 'approved' | 'declined'; always?: string }

// The coworker asking the person to link their own computer, when the work needs it and none is
// linked to the workspace yet. `handle` is the computer the reply says was linked.
export type ComputerLinkRequest = { reason: string }

export type ComputerLinked = { handle: string }

const stringList = (value: unknown): string[] => {
    const list = coerceJsonArray(value)
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : []
}

// A handle as the coworker wrote it, `#studio-pc` or `studio-pc`, the way the card and the reply name it.
export const computerHandleOf = (value: unknown): string => (typeof value === 'string' ? value.trim().replace(/^#/, '').toLowerCase() : '')

// `{ app: "Google Chrome", window: "ChatGPT" }`, as the coworker names the window it asks for.
export function screenWindowNameOf(value: unknown): ScreenWindowName | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const { app, window } = value as { app?: unknown; window?: unknown }
    if (typeof app !== 'string' || !app.trim()) return null
    return { app: app.trim(), title: typeof window === 'string' && window.trim() ? window.trim() : null }
}

// A card asks for the screen alone: a window named next to commands or paths is left aside, since a
// model that fills every optional field names one it never meant to ask for (RER-767). A card that
// asks to start an MCP server is about that launch alone: a yes to it grants no command, file or window.
export function pendingComputerAccess(input: Record<string, unknown>): ComputerAccessRequest {
    const mcp = typeof input.mcp === 'string' && input.mcp.trim() ? input.mcp.trim() : null
    const commands = mcp ? [] : stringList(input.commands)
    const paths = mcp ? [] : stringList(input.paths)
    const screenAlone = !mcp && commands.length === 0 && paths.length === 0
    const window = screenAlone ? screenWindowNameOf(input.screen) : null
    return {
        computer: computerHandleOf(input.computer) || 'computer',
        reason: typeof input.reason === 'string' ? input.reason : '',
        commands,
        cwd: !mcp && typeof input.cwd === 'string' && input.cwd.trim() ? input.cwd.trim() : null,
        paths,
        screen: screenAlone && (input.screen === true || window !== null),
        window,
        mcp,
    }
}

// Each blank run that holds a line break as one space, the others as they are.
export function joinLines(text: string): string {
    return text.replace(/\s+/g, blank => (blank.includes('\n') ? ' ' : blank))
}

const COMPUTER_APPROVED_NEXT = 'Go on: run exactly what you asked for, nothing else, and ask again for anything new.'
const COMPUTER_DECLINED_NEXT = 'Do not run it, nor a variant of it, on this computer. Tell me what you would do instead, or ask what to change.'

export function serializeComputerAccessDecision({ computer, decision, always }: ComputerAccessDecision): string {
    const head = `Computer access: **${decision === 'approved' ? 'APPROVED' : 'DECLINED'}** — #${computerHandleOf(computer)}`
    if (decision === 'declined') return `${head}\n\n${COMPUTER_DECLINED_NEXT}`
    return `${head}${always ? `\nAlways allowed: ${joinLines(always)}` : ''}\n\n${COMPUTER_APPROVED_NEXT}`
}

const COMPUTER_RESULT = /^Computer access: \*\*(APPROVED|DECLINED)\*\* — #([a-z0-9-]+)(?:\nAlways allowed: ([^\n]+))?\n\n(?:Go on: run exactly|Do not run it)/

export function parseComputerAccessDecision(text: string): ComputerAccessDecision | null {
    const match = COMPUTER_RESULT.exec(text.trim())
    if (!match) return null
    const [, status, computer, always] = match
    if (status === 'DECLINED') return { computer, decision: 'declined' }
    return always ? { computer, decision: 'approved', always } : { computer, decision: 'approved' }
}

export function pendingComputerLink(input: Record<string, unknown>): ComputerLinkRequest {
    return { reason: typeof input.reason === 'string' ? input.reason.trim() : '' }
}

const COMPUTER_LINKED_NEXT = 'Go on with the work on it: its remote_ tools are yours now, and each new program still asks the person first.'

export function serializeComputerLinked({ handle }: ComputerLinked): string {
    return `Computer link: **LINKED** — #${computerHandleOf(handle)}\n\n${COMPUTER_LINKED_NEXT}`
}

const COMPUTER_LINKED_RESULT = /^Computer link: \*\*LINKED\*\* — #([a-z0-9-]+)\n\nGo on with the work on it/

export function parseComputerLinked(text: string): ComputerLinked | null {
    const match = COMPUTER_LINKED_RESULT.exec(text.trim())
    return match ? { handle: match[1] } : null
}
