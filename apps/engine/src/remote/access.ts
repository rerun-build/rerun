import { computerCardFacts, computerHandleOf, normalizeRemotePath, parseCallEnd, parseComputerAccessDecision, parseHitlReply, parseJobEnd, pendingComputerAccess, resolveRemotePath, stripBridgePrefix, type RemoteFacts, type ScreenWindowName } from '@rerun/contracts'
import { extractText, listMessages } from '../db/repos/messages.js'
import { parseJsonOr } from '../lib/json.js'
import { canonicalHitlName } from '../tools/builtin/hitl.js'
import type { RunContext } from '../runtime/context.js'

// What the person said yes to on a computer's card, read back from the conversation. Messages only
// reach the database when a run settles, so the history cannot change while this run uses its yes.

// `screen`: the window of the screen card the person said yes to, and that card, which names the
// screen session it opens. One session: it ends when the coworker gives the screen back, or the
// person takes it back or stops it. `windowId` is the window the card showed, `approvedAt` when the
// person said yes (ms), so a Stop pressed after it takes the yes back.
export type ScreenGrant = { card: string; window: ScreenWindowName; windowId: string | null; approvedAt: number | null }
export type ComputerGrant = { computer: string; commands: Set<string>; cwd: string | null; paths: string[]; screen: ScreenGrant | null }

type StoredMessage = { role: string; contentJson: string; createdAt?: string }
type ContentPart = { type?: string; toolCallId?: string; toolName?: string; input?: unknown; output?: { type?: string; value?: unknown } }

export const SCREEN_TOOL = 'remote_screen'
// What `remote_screen` answers once the session is over: given back, taken back or stopped.
export const SCREEN_SESSION_OVER = new Set(['ended', 'gave_back'])

// The same command, whatever the spaces around and between its words.
export const normalizeCommand = (command: string): string => command.trim().replace(/\s+/g, ' ')

// The folder a command runs in, written one way: the working folder when none is named.
export function folderKey(cwd: string | null | undefined, facts: RemoteFacts | null): string {
    const folder = cwd?.trim() || '.'
    if (!facts) return folder
    return normalizeRemotePath(resolveRemotePath(folder, facts.workDir, facts.os, facts.homeDir), facts.os, facts.homeDir)
}

function accessRequestIn(content: unknown): ContentPart | null {
    if (!Array.isArray(content)) return null
    return (content as ContentPart[]).findLast(part => part?.type === 'tool-call' && !!part.toolCallId && canonicalHitlName(part.toolName) === 'request_computer_access') ?? null
}

// A reply to a card, or the engine waking the coworker in the same task: the end of a job it started on
// a computer, the end of a coworker it called. None of them is the person giving new work. A job the
// person stopped closes the yes: running it again asks again.
function continuesTask(message: StoredMessage): boolean {
    const text = extractText(parseJsonOr(message.contentJson, null))
    const jobEnd = parseJobEnd(text)
    return parseHitlReply(text) !== null || (jobEnd !== null && jobEnd.state !== 'stopped') || parseCallEnd(text) !== null
}

// The window the engine found open for a card, read from the card's own answer.
function cardWindowId(messages: StoredMessage[], toolCallId: string): string | null {
    for (const message of messages) {
        const content = parseJsonOr(message.contentJson, null)
        if (!Array.isArray(content)) continue
        const result = (content as ContentPart[]).find(part => part?.type === 'tool-result' && part.toolCallId === toolCallId)
        if (result) return computerCardFacts(result.output?.type === 'json' ? result.output.value : result.output).window?.id ?? null
    }
    return null
}

function screenSessionOver(messages: StoredMessage[]): boolean {
    return messages.some(message => {
        if (message.role !== 'tool') return false
        const content = parseJsonOr(message.contentJson, null)
        if (!Array.isArray(content)) return false
        return (content as ContentPart[]).some(part => {
            if (part?.type !== 'tool-result' || stripBridgePrefix(part.toolName ?? '') !== SCREEN_TOOL || part.output?.type !== 'json') return false
            const status = (part.output.value as { status?: unknown } | null)?.status
            return typeof status === 'string' && SCREEN_SESSION_OVER.has(status)
        })
    })
}

// The yes of the latest card of the conversation, for the run that answer started and the cards that
// run raises after it, and the runs a job or a called coworker wakes it in when it ends: the next free
// message of the person is a new task, which asks again. A no, or a
// card not answered yet, grants nothing. A yes to a window of the screen holds the same way from the
// latest screen card, a newer card for commands or files leaving it be, and ends with its session.
export function findComputerGrants(messages: StoredMessage[]): ComputerGrant[] {
    const grants: ComputerGrant[] = []
    let latestSeen = false
    let latestScreenSeen = false
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role !== 'assistant') continue
        const call = accessRequestIn(parseJsonOr(messages[i].contentJson, null))
        if (!call) continue
        const after = messages.slice(i + 1)
        const [reply, ...afterReply] = after.filter(message => message.role === 'user')
        const decision = reply ? parseComputerAccessDecision(extractText(parseJsonOr(reply.contentJson, null))) : null
        const request = pendingComputerAccess((call.input ?? {}) as Record<string, unknown>)
        const isLatest = !latestSeen
        latestSeen = true
        const isLatestScreen = request.window !== null && !latestScreenSeen
        if (request.window) latestScreenSeen = true
        if (decision?.decision !== 'approved' || decision.computer !== computerHandleOf(request.computer)) continue
        const sameTask = afterReply.every(continuesTask)
        const approvedAt = reply?.createdAt ? Date.parse(reply.createdAt) : NaN
        const screen = isLatestScreen && sameTask && request.window && call.toolCallId && !screenSessionOver(after) ? { card: call.toolCallId, window: request.window, windowId: cardWindowId(messages.slice(i), call.toolCallId), approvedAt: Number.isNaN(approvedAt) ? null : approvedAt } : null
        if (isLatest && sameTask && (request.commands.length > 0 || request.paths.length > 0 || screen)) grants.push({ computer: request.computer, commands: new Set(request.commands.map(normalizeCommand)), cwd: request.cwd, paths: request.paths, screen })
        else if (screen) grants.push({ computer: request.computer, commands: new Set(), cwd: null, paths: [], screen })
    }
    return grants
}

const grantsByRun = new WeakMap<RunContext, Promise<ComputerGrant[]>>()

// Read once per run. The person's reply is still on its way to the database when the run starts,
// hence the wait before the first read.
function runGrants(ctx: RunContext): Promise<ComputerGrant[]> {
    let grants = grantsByRun.get(ctx)
    if (!grants) {
        grants = Promise.resolve(ctx.userTurnStored)
            .then(() => listMessages(ctx.agent.id, ctx.sessionId))
            .then(findComputerGrants)
        grantsByRun.set(ctx, grants)
    }
    return grants
}

// The yes is for the command in the folder the card showed: `rm -rf build` approved in one folder
// does not run in another.
export async function commandGranted(ctx: RunContext, computer: string, command: string, cwd: string | undefined, facts: RemoteFacts | null): Promise<boolean> {
    const normalized = normalizeCommand(command)
    const folder = folderKey(cwd, facts)
    return (await runGrants(ctx)).some(grant => grant.computer === computer && grant.commands.has(normalized) && folderKey(grant.cwd, facts) === folder)
}

// The paths the person said yes to on this computer, for the run in progress.
export async function grantedPaths(ctx: RunContext, computer: string): Promise<string[]> {
    return (await runGrants(ctx)).filter(grant => grant.computer === computer).flatMap(grant => grant.paths)
}

// The windows the person kept for this coworker that this run took up, by computer: no card was
// raised for them, so the conversation holds no yes to read back.
const keptByRun = new WeakMap<RunContext, Map<string, ScreenGrant>>()

export function takeUpKeptScreen(ctx: RunContext, computer: string, grant: ScreenGrant): void {
    const kept = keptByRun.get(ctx) ?? new Map<string, ScreenGrant>()
    kept.set(computer, grant)
    keptByRun.set(ctx, kept)
}

export const keptScreenGrant = (ctx: RunContext, computer: string): ScreenGrant | null => keptByRun.get(ctx)?.get(computer) ?? null

// The window of the screen the person said yes to on this computer, for the run in progress: kept for
// longer and taken up by this run (the latest ask), or on a card of this conversation.
export async function screenGranted(ctx: RunContext, computer: string): Promise<ScreenGrant | null> {
    return keptScreenGrant(ctx, computer) ?? (await runGrants(ctx)).find(grant => grant.computer === computer && grant.screen)?.screen ?? null
}
