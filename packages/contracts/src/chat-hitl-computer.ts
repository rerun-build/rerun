import { unwrapToolOutputEnvelope } from './tool-output.js'

// What the engine adds to the card it delivered: the computer it named, what "Always allow" would
// keep there: a program or a folder (null where the owner's rules are not kept, a command that hides
// what it runs, or a place where secrets live), and for the screen the window it found open.
export type ComputerAlways = { rule: 'program' | 'folder'; value: string; interpreter: boolean }
// `window.id` is the window the computer listed: the session opens on that one, not on whichever
// window of the app is in front once the person said yes. `lasting` is set by an engine that keeps a
// yes to that window for longer: for which coworker, and whether its routines may use it there.
export type ComputerCardLasting = { agentId: string; agentName: string; routines: boolean }
export type ComputerCardFacts = { computerId: string | null; always: ComputerAlways | null; window: { id: string | null; app: string; title: string } | null; lasting: ComputerCardLasting | null }

function cardLasting(value: { agentId?: unknown; agentName?: unknown; routines?: unknown } | null | undefined): ComputerCardLasting | null {
    if (typeof value?.agentId !== 'string' || !value.agentId) return null
    return { agentId: value.agentId, agentName: typeof value.agentName === 'string' ? value.agentName : '', routines: value.routines === true }
}

// Live from the stream, or reloaded from the history behind its `{ type: 'json', value }` envelope.
export function computerCardFacts(output: unknown): ComputerCardFacts {
    const card = (unwrapToolOutputEnvelope(output) as { card?: { computerId?: unknown; always?: { rule?: unknown; value?: unknown; program?: unknown; interpreter?: unknown } | null; window?: { id?: unknown; app?: unknown; title?: unknown } | null; lasting?: { agentId?: unknown; agentName?: unknown; routines?: unknown } | null } } | null)?.card
    const always = card?.always
    const rule = always?.rule === 'folder' ? 'folder' : 'program'
    const value = typeof always?.value === 'string' && always.value ? always.value : null
    const window = typeof card?.window?.app === 'string' && card.window.app ? { id: typeof card.window.id === 'string' && card.window.id ? card.window.id : null, app: card.window.app, title: typeof card.window.title === 'string' ? card.window.title : '' } : null
    return { computerId: typeof card?.computerId === 'string' ? card.computerId : null, always: value ? { rule, value, interpreter: always?.interpreter === true } : null, window, lasting: window ? cardLasting(card?.lasting) : null }
}
