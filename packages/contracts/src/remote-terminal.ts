import { z } from 'zod'

// A terminal a person opens on a machine from the chat: a shell of theirs, or the output of a job a
// coworker started there, only watched. Between a linked computer and the engine it travels in the
// `terminal.*` methods and events; between the app and the engine, in the frames at the end of this file.

export const REMOTE_PROTOCOL_TERMINAL = 7

// What one machine keeps open at the same time, whoever opened them.
export const MAX_TERMINALS = 8

export const terminalSizeSchema = z.object({ cols: z.number().int().min(2).max(1000), rows: z.number().int().min(1).max(500) })
export type TerminalSize = z.infer<typeof terminalSizeSchema>

export const TERMINAL_INPUT_MAX_CHARS = 64 * 1024
const inputSchema = z.string().min(1).max(TERMINAL_INPUT_MAX_CHARS)
const ackSchema = z.number().int().positive()

// `ended`: the shell or the job is over. The others: the person switched terminals off or paused
// Rerun on the computer, the computer went offline, the right to be there was lost, or it never opened.
const terminalExitReasonSchema = z.enum(['ended', 'switched_off', 'paused', 'disconnected', 'forbidden', 'failed'])
export type TerminalExitReason = z.infer<typeof terminalExitReasonSchema>

const termId = z.string().min(1).max(64)
const exit = { exitCode: z.number().int().nullable(), reason: terminalExitReasonSchema }

export const REMOTE_TERMINAL_METHODS = {
    // `author`: the person, for the activity log of the computer.
    'terminal.open': {
        params: terminalSizeSchema.extend({ termId, jobId: z.string().max(64).optional(), author: z.string().max(200).optional() }),
        result: z.object({ title: z.string().max(20_000) }),
    },
    'terminal.input': { params: z.object({ termId, data: inputSchema }), result: z.object({ written: z.boolean() }) },
    'terminal.resize': { params: terminalSizeSchema.extend({ termId }), result: z.object({ resized: z.boolean() }) },
    // How much of the output was read at the other end: past a limit, the terminal waits.
    'terminal.ack': { params: z.object({ termId, chars: ackSchema }), result: z.object({ acked: z.boolean() }) },
    'terminal.close': { params: z.object({ termId }), result: z.object({ closed: z.boolean() }) },
} as const

export const remoteTerminalOutputSchema = z.object({ type: z.literal('event'), event: z.literal('terminal.output'), termId, data: z.string() })
export const remoteTerminalExitedSchema = z.object({ type: z.literal('event'), event: z.literal('terminal.exited'), termId, ...exit })

export const terminalClientFrameSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('input'), data: inputSchema }),
    terminalSizeSchema.extend({ type: z.literal('resize') }),
    z.object({ type: z.literal('ack'), chars: ackSchema }),
])
export type TerminalClientFrame = z.infer<typeof terminalClientFrameSchema>

export const terminalServerFrameSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('opened'), title: z.string() }),
    z.object({ type: z.literal('output'), data: z.string() }),
    z.object({ type: z.literal('exited'), ...exit }),
])
export type TerminalServerFrame = z.infer<typeof terminalServerFrameSchema>

// The machine of the workspace, or a computer linked to it, with the job to watch rather than a shell.
export const terminalTargetSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('machine') }),
    z.object({ kind: z.literal('computer'), computerId: z.string().uuid(), jobId: z.string().min(1).max(64).optional() }),
])
export type TerminalTarget = z.infer<typeof terminalTargetSchema>

// `shell`: one the person opened to type in. `job`: what a coworker started, only watched.
export const terminalKindSchema = z.enum(['job', 'shell'])
export type TerminalKind = z.infer<typeof terminalKindSchema>

export const terminalKind = (target: TerminalTarget): TerminalKind => (target.kind === 'computer' && target.jobId ? 'job' : 'shell')

// The engine opens nothing on its own word: every coworker of the machine can read the key that signs
// its tickets. It hands the hub back the grant the hub signed with a secret the machine never holds, at
// the opening and then for as long as the terminal is open.
export const engineTerminalRequestSchema = z.object({ grant: z.string().min(1).max(4096), opening: z.boolean() })
export const engineTerminalSchema = z.discriminatedUnion('allowed', [z.object({ allowed: z.literal(false) }), z.object({ allowed: z.literal(true), target: terminalTargetSchema, author: z.string().max(200) })])
export type EngineTerminal = z.infer<typeof engineTerminalSchema>
