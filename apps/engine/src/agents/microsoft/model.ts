import { createHash, randomUUID } from 'node:crypto'
import { MICROSOFT_CONVERSATION_ENDED, MICROSOFT_LIMIT, MICROSOFT_MODEL_NOT_IN_LICENSE, MICROSOFT_NO_LICENSE, copilotTone } from '@rerun/contracts'
import { forgetPlanLimits, readPlanLimits, recordPlanLimits } from '../../connections/plan-limits.js'
import { formatResetTime } from '../../lib/reset-time.js'
import { logger } from '../../lib/logger.js'
import type { LanguageModelV3 } from '../opencode.js'
import { NUDGE, brokenBlocksNudge, needsNudge, parseToolCalls, showable, SHORT_REPLY_CHARS, toolCallBlock, toolResponse, toolsBlock, type TextTool } from '../text-tools.js'
import { chathubTurn, CopilotTransportError, newCopilotConversation, type CopilotConversation, type ImageAnnotation, type TurnResult } from './chathub.js'
import { imagesOf, MAX_IMAGES_PER_TURN, uploadCopilotImage } from './images.js'
import { copilotBlock, recordCopilotServed, recordCopilotThrottled, withCopilotTurnSlot } from './throttle.js'

type CallOptions = Parameters<LanguageModelV3['doStream']>[0]
type StreamResult = Awaited<ReturnType<LanguageModelV3['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never
type PromptMessage = CallOptions['prompt'][number]

const log = logger.child({ module: 'microsoft-copilot' })

// Measured (16/12/2026): with Rerun's ~25 KB brief and the tools in one first message, Copilot answers
// "I cannot reach that tool". The brief goes first, on its own turn ("reply only: OK"), cut in pieces
// past this size; the turn that carries the tools then stays as short as the later ones.
const BRIEF_PIECE_CHARS = 36_000
const MAX_NUDGES = 2
// Copilot keeps 600 messages a conversation; a session this long starts a new one, its history resent.
const MAX_TURNS_PER_CONVERSATION = 500
const MAX_SESSIONS = 200

// Who a turn runs as: the connection's tokens, kept fresh by the engine (`microsoft-token.ts`), and its
// Copilot Studio agent, without which Copilot refuses Rerun's tools.
export type CopilotAccount = {
    connectionId: string
    accessToken: (rejected?: string) => Promise<string>
    agentId: string | null
}

type Session = { conversation: CopilotConversation; sent: string[]; turns: number }

// One Copilot conversation per Rerun session and brief: each step sends only what follows its last
// request, the model's own reply being already there. Kept while the engine runs; after a restart, a
// compaction or a brief that changed, a new conversation gets the brief and the history again.
const sessions = new Map<string, Session>()

function remember(key: string, session: Session): void {
    sessions.delete(key)
    sessions.set(key, session)
    if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!)
}

function fingerprint(message: PromptMessage): string {
    const withoutOptions: Record<string, unknown> = { ...message }
    delete withoutOptions.providerOptions
    return createHash('sha1').update(JSON.stringify(withoutOptions)).digest('hex')
}

function partText(part: { type: string } & Record<string, unknown>): string {
    if (part.type === 'text') return String(part.text)
    if (part.type === 'file') return String(part.mediaType).startsWith('image/') ? '[image attached to this message]' : `[attached file: ${String(part.mediaType)}${part.filename ? ` ${String(part.filename)}` : ''}, not readable here]`
    if (part.type === 'tool-call') return toolCallBlock(String(part.toolName), part.input)
    if (part.type === 'tool-result') return toolResponse(String(part.toolName), part.output as { type?: string; value?: unknown } | undefined)
    return ''
}

function rendered(message: PromptMessage): string {
    if (message.role === 'system') return message.content
    const parts = (message.content as unknown as Array<{ type: string } & Record<string, unknown>>).map(partText).filter(Boolean).join('\n')
    if (message.role === 'user') return `## Message from the person\n${parts}`
    if (message.role === 'assistant') return `## Your earlier reply\n${parts}`
    return parts
}

function briefTurns(brief: string): string[] {
    const pieces = Math.max(1, Math.ceil(brief.length / BRIEF_PIECE_CHARS))
    return Array.from({ length: pieces }, (_, i) => `${pieces > 1 ? `Part ${i + 1} of ${pieces} of your` : 'Your'} instructions for this conversation. Read them and reply only: OK.\n\n${brief.slice(i * BRIEF_PIECE_CHARS, (i + 1) * BRIEF_PIECE_CHARS)}`)
}

const THROTTLED = /PerUserThrottled|Throttled/i
// Copilot's own sentence for a blocked account, written in place of an answer.
const THROTTLED_TEXT = /temporarily unable to respond to this volume of requests/i

// What Copilot answers turned into the sentences the chat reads (`describeSubscriptionLimit`).
class CopilotRefusal extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'CopilotRefusal'
    }
}

function throttledError(until: number): CopilotRefusal {
    return new CopilotRefusal(`${MICROSOFT_LIMIT} · resets ${formatResetTime(new Date(until))}`)
}

function refusalOf(reply: TurnResult, model: string, connectionId: string): CopilotRefusal | null {
    const value = reply.result?.value
    const detail = `${value ?? ''} ${reply.result?.errorCode ?? ''} ${reply.result?.message ?? ''}`
    if (THROTTLED.test(detail) || THROTTLED_TEXT.test(reply.text)) {
        const { until } = recordCopilotThrottled(connectionId)
        // Microsoft says nothing of the account's rate: the block, read as a spent window, is what holds
        // the routines until it lifts (`plan-limits.ts`) and what the plan's gauge shows.
        recordPlanLimits(connectionId, [{ kind: 'session', label: null, usedPercent: 100, resetsAt: new Date(until).toISOString() }])
        return throttledError(until)
    }
    if (/LlmDependencyForbidden/i.test(detail)) return new CopilotRefusal(`${MICROSOFT_MODEL_NOT_IN_LICENSE} \`${model}\``)
    if (/Unlicensed|NoLicense|LicenseNotFound/i.test(detail)) return new CopilotRefusal(MICROSOFT_NO_LICENSE)
    if (value && value !== 'Success') return new CopilotRefusal(`Microsoft 365 Copilot refused the turn: ${detail.trim()}`)
    if (reply.messageType === 'Disengaged') return new CopilotRefusal(MICROSOFT_CONVERSATION_ENDED)
    return null
}

// A token past its time is renewed once and the turn sent again; a second 401 is a sign-in to redo,
// which `microsoft-token.ts` reports in its own words.
async function turnWithToken(account: CopilotAccount, conversation: CopilotConversation, request: Omit<Parameters<typeof chathubTurn>[1], 'accessToken' | 'agentId'>): Promise<TurnResult> {
    const token = await account.accessToken()
    try {
        return await chathubTurn(conversation, { ...request, accessToken: token, agentId: account.agentId })
    } catch (error) {
        if (!(error instanceof CopilotTransportError) || error.status !== 401) throw error
        return chathubTurn(conversation, { ...request, accessToken: await account.accessToken(token), agentId: account.agentId })
    }
}

const estimateTokens = (chars: number) => Math.ceil(chars / 4)

export function copilotLanguageModel({ account, model, sessionKey }: { account: CopilotAccount; model: string; sessionKey: string }): LanguageModelV3 {
    const tone = copilotTone(model)

    async function stream(options: CallOptions): Promise<StreamResult> {
        const tools = (options.tools ?? []).filter(tool => tool.type === 'function') as unknown as TextTool[]
        const names = tools.map(tool => tool.name)
        const systems = options.prompt.filter(message => message.role === 'system').map(message => message.content as string)
        const rest = options.prompt.filter(message => message.role !== 'system')
        const prints = rest.map(fingerprint)
        const lastAsked = rest.findLastIndex(message => message.role === 'user')
        const afterTools = rest.slice(lastAsked + 1).some(message => message.role === 'tool')
        // The stable part of the brief names the conversation: a brief that changed opens a new one.
        const key = `${account.connectionId}:${sessionKey}:${model}:${createHash('sha1')
            .update(systems[0] ?? '')
            .digest('hex')
            .slice(0, 12)}`
        const known = sessions.get(key)
        const continues = !!known && known.turns < MAX_TURNS_PER_CONVERSATION && known.sent.length <= prints.length && known.sent.every((print, i) => print === prints[i])
        const session: Session = continues ? known! : { conversation: newCopilotConversation(), sent: [], turns: 0 }
        remember(key, session)
        const list = tools.length ? toolsBlock(tools) : ''

        const turns: string[] = []
        if (!continues) {
            const brief = systems.join('\n\n')
            if (brief) turns.push(...briefTurns(brief))
            turns.push(`${tools.length ? toolsBlock(tools, { firstMove: true }) : ''}\n\n${rest.map(rendered).join('\n\n')}`.trim())
        } else {
            let fresh = rest.slice(known!.sent.length)
            while (fresh[0]?.role === 'assistant') fresh = fresh.slice(1)
            turns.push(`${list}\n\n${fresh.map(rendered).join('\n\n')}`.trim())
        }
        const freshMessages = continues ? rest.slice(known!.sent.length) : rest
        const images = imagesOf(freshMessages).slice(-MAX_IMAGES_PER_TURN)
        session.sent = prints

        const textId = randomUUID()
        let sentChars = 0
        const readable = new ReadableStream<StreamPart>({
            start: async controller => {
                controller.enqueue({ type: 'stream-start', warnings: [] } as StreamPart)
                let shown = ''
                let textOpen = false
                // A short reply is held until the turn ends: it may be a refusal or an announcement a
                // nudge replaces, and text once streamed cannot be taken back.
                const show = (full: string, final = false): void => {
                    const visible = final ? full : showable(full)
                    if (!final && visible.length < SHORT_REPLY_CHARS) return
                    if (visible.length <= shown.length || !visible.startsWith(shown)) return
                    if (!textOpen) {
                        controller.enqueue({ type: 'text-start', id: textId } as StreamPart)
                        textOpen = true
                    }
                    controller.enqueue({ type: 'text-delta', id: textId, delta: visible.slice(shown.length) } as StreamPart)
                    shown = visible
                }
                const send = async (text: string, last: boolean, annotations: ImageAnnotation[] = []): Promise<TurnResult> => {
                    sentChars += text.length
                    const blocked = copilotBlock(account.connectionId)
                    if (blocked) throw throttledError(blocked.until)
                    const reply = await withCopilotTurnSlot(account.connectionId, () => turnWithToken(account, session.conversation, { tone, text, images: annotations, onText: last ? show : undefined, signal: options.abortSignal }))
                    session.turns++
                    log.info({ connection: account.connectionId, turn: session.turns, chars: text.length, ms: reply.totalMs, firstTokenMs: reply.firstTokenMs, result: reply.result?.value }, 'copilot turn')
                    const refused = refusalOf(reply, model, account.connectionId)
                    if (refused) throw refused
                    recordCopilotServed(account.connectionId)
                    if (readPlanLimits(account.connectionId)) forgetPlanLimits(account.connectionId)
                    return reply
                }
                try {
                    let reply: TurnResult | null = null
                    for (const [i, text] of turns.entries()) {
                        const last = i === turns.length - 1
                        const annotations = last && images.length ? await Promise.all(images.map(async image => uploadCopilotImage(await account.accessToken(), session.conversation.conversationId, image))) : []
                        reply = await send(text, last, annotations)
                    }
                    let parsed = parseToolCalls(reply!.text, names)
                    for (let nudges = 0; nudges < MAX_NUDGES && tools.length && !parsed.calls.length && needsNudge(reply!.text, parsed.broken, { afterTools }); nudges++) {
                        log.warn({ connection: account.connectionId, broken: parsed.broken }, 'copilot nudged')
                        reply = await send(`${list}\n\n${parsed.broken.length ? brokenBlocksNudge(parsed.broken) : NUDGE}`, false)
                        parsed = parseToolCalls(reply.text, names)
                    }
                    if (parsed.calls.length) {
                        if (parsed.before.trim()) show(parsed.before, true)
                    } else show(reply!.text, true)
                    if (textOpen) controller.enqueue({ type: 'text-end', id: textId } as StreamPart)
                    for (const call of parsed.calls) controller.enqueue({ type: 'tool-call', toolCallId: `copilot_${randomUUID().slice(0, 12)}`, toolName: call.toolName, input: JSON.stringify(call.input) } as StreamPart)
                    const outChars = reply!.text.length
                    controller.enqueue({
                        type: 'finish',
                        finishReason: parsed.calls.length ? { unified: 'tool-calls', raw: 'tool_calls' } : { unified: 'stop', raw: 'stop' },
                        usage: { inputTokens: { total: estimateTokens(sentChars), noCache: estimateTokens(sentChars), cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: estimateTokens(outChars), text: estimateTokens(outChars), reasoning: 0 } },
                    } as StreamPart)
                    controller.close()
                } catch (error) {
                    // The conversation may hold a half-sent turn: the next request opens a new one.
                    sessions.delete(key)
                    controller.enqueue({ type: 'error', error } as StreamPart)
                    controller.close()
                }
            },
        })
        return { stream: readable } as StreamResult
    }

    return {
        specificationVersion: 'v3',
        provider: 'microsoft-365-copilot',
        modelId: model,
        supportedUrls: {},
        doStream: stream,
        doGenerate: async options => {
            const reader = (await stream(options)).stream.getReader()
            const content: Array<Record<string, unknown>> = []
            let finish: { finishReason: unknown; usage: unknown } = { finishReason: { unified: 'stop', raw: 'stop' }, usage: undefined }
            let text = ''
            for (;;) {
                const { value, done } = await reader.read()
                if (done) break
                const part = value as Record<string, unknown>
                if (part.type === 'text-delta') text += String(part.delta)
                if (part.type === 'tool-call') content.push(part)
                if (part.type === 'finish') finish = { finishReason: part.finishReason, usage: part.usage }
                if (part.type === 'error') throw part.error
            }
            if (text) content.unshift({ type: 'text', text })
            return { content, finishReason: finish.finishReason, usage: finish.usage, warnings: [] } as unknown as Awaited<ReturnType<LanguageModelV3['doGenerate']>>
        },
    }
}

export function forgetCopilotSessions(connectionId: string): void {
    for (const key of [...sessions.keys()]) if (key.startsWith(`${connectionId}:`)) sessions.delete(key)
}
