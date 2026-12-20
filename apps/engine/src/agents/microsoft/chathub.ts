import { randomUUID } from 'node:crypto'
import { COPILOT_LICENSE_TYPE, COPILOT_SCENARIO } from '@rerun/contracts'
import WebSocket from 'ws'
import { jwtClaims } from '../../lib/jwt.js'
import { copilotEndpoint } from './endpoints.js'

// One turn of Microsoft 365 Copilot's chat, over the SignalR hub the web app speaks
// (`substrate.office.com/m365Copilot/Chathub`), read off the web app and the open source proxy
// cramt/m365-copilot-proxy (MIT), measured on a paid licence (16/12/2026).
//
// The handshake, then the `chat` invocation and a `Metrics` frame in the same send (without it nothing
// comes back), pings to answer, and the end of the turn as a completion (type 2), or a close (3, 7).
// The text arrives as snapshots of the bot's messages and `writeAtCursor` deltas.

const RS = '\x1e'
const HUB = 'wss://substrate.office.com/m365Copilot/Chathub'
const ORIGIN = 'https://m365.cloud.microsoft'
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64; rv:148.0) Gecko/20100101 Firefox/148.0'
const TURN_IDLE_MS = 120_000

// The web app's own switches: the hub serves a client that does not send them a narrower chat.
const VARIANTS = [
    'EnableMcpServerWidgets',
    'feature.EnableMcpServerWidgets',
    'feature.EnableLuForChatCIQ',
    'feature.enableChatCIQPlugin',
    'EnableRequestPlugins',
    'feature.EnableSensitivityLabels',
    'EnableUnsupportedUrlDetector',
    'feature.IsCustomEngineCopilotEnabled',
    'feature.bizchatfluxv3',
    'feature.enablechatpages',
    'feature.enableCodeCanvas',
    'feature.turnOnWorkTabRecommendation',
    'turnOffWorkTabUpsellFromClient',
    'feature.turnOnDARecommendation',
    'feature.IsStreamingModeInChatRequestEnabled',
    'IncludeSourceAttributionsConcise',
    'SkipPublishEmptyMessage',
    'feature.EnableDeduplicatingSourceAttributions',
    'Enable3PActionProgressMessages',
    'feature.enableClientWebRtc',
    'feature.EnableReferencesListCompleteSignal',
    'feature.StorageMessageSplitDisabled',
    'feature.cwcallowedos',
    'feature.disabledisallowedmsgs',
    'feature.enableCitationsForSynthesisData',
    'feature.EnableUpdatedUXForConfirmationDialog',
    'feature.EnableClientFileURLSupportForOfficeWebPaidCopilot',
    'feature.OfficeWebToHelix',
    'Agt_bizchat_enableGpt5ForHelix',
].join(',')

const ALLOWED_MESSAGE_TYPES = ['Chat', 'Suggestion', 'InternalSearchQuery', 'Disengaged', 'InternalLoaderMessage', 'Progress', 'RenderCardRequest', 'SemanticSerp', 'GenerateContentQuery', 'SearchQuery', 'ConfirmationCard', 'DeveloperLogs', 'EndOfRequest', 'ReferencesListComplete']

// One Copilot conversation per Rerun session: `started` is whether its first turn has been sent.
export type CopilotConversation = { conversationId: string; sessionId: string; started: boolean }

export function newCopilotConversation(): CopilotConversation {
    return { conversationId: randomUUID(), sessionId: randomUUID(), started: false }
}

export type ImageAnnotation = { id: string; messageAnnotationMetadata: { '@type': 'File'; annotationType: 'File'; fileType: string; fileName: string }; messageAnnotationType: 'ImageFile' }

// `result.value` is `Success` on a served turn, else the refusal (`Throttled`, `InternalError`…).
export type TurnResult = {
    text: string
    contentOrigin: string | null
    messageType: string | null
    result: { value?: string; errorCode?: string; message?: string } | null
    throttling: unknown
    firstTokenMs: number | null
    totalMs: number
}

export type TurnRequest = {
    accessToken: string
    // The Copilot Studio agent that makes Copilot follow Rerun's tool protocol (`{TitleId}.{botId}.gpt.default`).
    agentId: string | null
    tone: string
    text: string
    images?: ImageAnnotation[]
    onText?: (full: string) => void
    signal?: AbortSignal
}

// `status` is the HTTP status the hub refused the connection with: a 401 is a token to renew.
export class CopilotTransportError extends Error {
    constructor(
        message: string,
        readonly status?: number
    ) {
        super(message)
        this.name = 'CopilotTransportError'
    }
}

type Claims = { oid: string; tid: string }

// Only the last bot message is the answer: a `Progress` message before it may restate it, and keeping
// both would send every tool block twice.
class TurnText {
    private readonly order: string[] = []
    private readonly texts = new Map<string, string>()
    cursor: string | null = null

    snapshot(id: string, text: string): void {
        if (!this.texts.has(id)) this.order.push(id)
        this.texts.set(id, text)
    }

    delta(text: string): void {
        if (this.cursor) this.snapshot(this.cursor, (this.texts.get(this.cursor) ?? '') + text)
    }

    knows(id: string): boolean {
        return this.texts.has(id)
    }

    get text(): string {
        const last = this.order[this.order.length - 1]
        return last ? (this.texts.get(last) ?? '') : ''
    }
}

type BotMessage = { author?: string; messageType?: string; messageId?: string; text?: string; contentOrigin?: string }
type Frame = { type?: number; target?: string; error?: string; arguments?: Array<Record<string, unknown>>; item?: Record<string, unknown> }

function chatArguments(conversation: CopilotConversation, request: TurnRequest, requestId: string): Record<string, unknown> {
    return {
        source: 'officeweb',
        clientCorrelationId: requestId,
        sessionId: conversation.sessionId,
        optionsSets: [],
        streamingMode: 'ConciseWithPadding',
        spokenTextMode: 'None',
        options: {},
        extraExtensionParameters: {},
        allowedMessageTypes: ALLOWED_MESSAGE_TYPES,
        sliceIds: [],
        traceId: requestId,
        isStartOfSession: !conversation.started,
        clientInfo: { clientPlatform: 'mcmcopilot-web', clientAppName: 'Office', clientEntrypoint: 'mcmcopilot-officeweb', clientSessionId: conversation.sessionId, clientAppType: 'Web', deviceOS: 'Linux', deviceType: 'Desktop' },
        message: {
            author: 'user',
            inputMethod: 'Keyboard',
            text: request.text,
            entityAnnotationTypes: ['People', 'File', 'Event', 'Email', 'TeamsMessage'],
            requestId,
            locationInfo: { timeZoneOffset: 0, timeZone: 'UTC' },
            locale: 'en-us',
            messageType: 'Chat',
            experienceType: 'Default',
            adaptiveCards: [],
            clientPreferences: {},
            ...(request.images?.length ? { messageAnnotations: request.images } : {}),
        },
        ...(request.agentId
            ? { threadLevelGptId: { id: request.agentId, source: 'MOS3' }, gpts: [{ id: request.agentId, source: 'MOS3', version: '1.0.0', clientOverrides: { capabilities: [], 'deepResearchModels@odata.type': 'Collection(String)' } }] }
            : { plugins: [] }),
        isSbsSupported: true,
        tone: request.tone,
        renderReferencesBehindEOS: true,
        disconnectBehavior: 'continue',
    }
}

// `disableMemory=1`: the conversation stays out of the person's Copilot history.
function hubUrl(conversation: CopilotConversation, accessToken: string, requestId: string): string {
    const claims = jwtClaims(accessToken) as Partial<Claims> | null
    if (!claims?.oid || !claims.tid) throw new CopilotTransportError('Microsoft 365 Copilot was handed a token that names no account', 401)
    const { oid, tid } = claims
    const params = new URLSearchParams({
        chatsessionid: requestId,
        clientrequestid: requestId,
        'X-SessionId': conversation.sessionId,
        ConversationId: conversation.conversationId,
        access_token: accessToken,
        variants: VARIANTS,
        source: '"officeweb"',
        product: 'Office',
        agentHost: 'Bizchat.FullScreen',
        licenseType: COPILOT_LICENSE_TYPE,
        agent: 'web',
        scenario: COPILOT_SCENARIO,
        disableMemory: '1',
    })
    return copilotEndpoint(`${HUB}/${oid}@${tid}?${params}`)
}

export function chathubTurn(conversation: CopilotConversation, request: TurnRequest): Promise<TurnResult> {
    const requestId = randomUUID()
    const ws = new WebSocket(hubUrl(conversation, request.accessToken, requestId), {
        headers: { Origin: ORIGIN, 'User-Agent': USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9', 'X-RoutingParameter-SessionKey': conversation.conversationId },
    })
    const args = chatArguments(conversation, request, requestId)
    conversation.started = true
    const turn = new TurnText()
    const out: TurnResult = { text: '', contentOrigin: null, messageType: null, result: null, throttling: null, firstTokenMs: null, totalMs: 0 }
    const started = Date.now()
    const { signal, onText } = request

    return new Promise((resolve, reject) => {
        let done = false
        let idle: NodeJS.Timeout | undefined
        let handshaken = false

        const finish = (error?: Error): void => {
            if (done) return
            done = true
            clearTimeout(idle)
            signal?.removeEventListener('abort', onAbort)
            ws.close()
            out.text = turn.text
            out.totalMs = Date.now() - started
            if (error) reject(error)
            else resolve(out)
        }
        const armIdle = (): void => {
            clearTimeout(idle)
            idle = setTimeout(() => finish(new CopilotTransportError('Microsoft 365 Copilot sent nothing for 120 s')), TURN_IDLE_MS)
        }
        function onAbort(): void {
            if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ arguments: [{}], invocationId: '1', target: 'stop', type: 1 }) + RS)
            finish(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        }
        if (signal?.aborted) return onAbort()
        signal?.addEventListener('abort', onAbort)

        const note = (message: BotMessage): void => {
            if (message.author !== 'bot') return
            if (message.contentOrigin) out.contentOrigin = message.contentOrigin
            if (message.messageType) out.messageType = message.messageType
        }
        const read = (frame: Frame): void => {
            if (frame.type === 6) return void ws.send(JSON.stringify({ type: 6 }) + RS)
            if (frame.type === 1 && frame.target === 'update') {
                for (const arg of frame.arguments ?? []) {
                    if (typeof arg.writeAtCursor === 'string') {
                        out.firstTokenMs ??= Date.now() - started
                        turn.delta(arg.writeAtCursor)
                    }
                    const cursor = (arg.cursor as { j?: string } | undefined)?.j
                    const id = cursor ? /^\$\['([^']+)'\]/.exec(cursor)?.[1] : undefined
                    if (id) turn.cursor = id
                    for (const message of (arg.messages as BotMessage[] | undefined) ?? []) {
                        note(message)
                        if (message.author === 'bot' && !message.messageType && message.messageId && typeof message.text === 'string' && message.text) {
                            out.firstTokenMs ??= Date.now() - started
                            turn.snapshot(message.messageId, message.text)
                        }
                    }
                }
                return onText?.(turn.text)
            }
            if (frame.type === 2) {
                const item = frame.item ?? {}
                out.result = (item.result as TurnResult['result']) ?? null
                out.throttling = item.throttling ?? null
                for (const message of (item.messages as BotMessage[] | undefined) ?? []) {
                    note(message)
                    if (message.author === 'bot' && !message.messageType && message.messageId && typeof message.text === 'string' && message.text && turn.knows(message.messageId)) turn.snapshot(message.messageId, message.text)
                }
                onText?.(turn.text)
                return finish()
            }
            if (frame.type === 3 || frame.type === 7) finish(frame.error ? new CopilotTransportError(`Microsoft 365 Copilot closed the turn: ${frame.error}`) : undefined)
        }

        ws.on('open', () => {
            ws.send(JSON.stringify({ protocol: 'json', version: 1 }) + RS)
            armIdle()
        })
        ws.on('message', data => {
            armIdle()
            for (const chunk of data.toString().split(RS)) {
                if (!chunk || done) continue
                let frame: Frame
                try {
                    frame = JSON.parse(chunk) as Frame
                } catch {
                    continue
                }
                if (!handshaken) {
                    handshaken = true
                    if (frame.error) return finish(new CopilotTransportError(`Microsoft 365 Copilot handshake: ${frame.error}`))
                    const now = new Date().toISOString()
                    ws.send(JSON.stringify({ arguments: [args], invocationId: '0', target: 'chat', type: 4 }) + RS + JSON.stringify({ arguments: [{ Timestamps: { ConnectionStart: now, UserInputStart: now, ConnectionEstablished: now, UserInputSubmit: now } }], target: 'Metrics', type: 1 }) + RS)
                    continue
                }
                read(frame)
            }
        })
        ws.on('unexpected-response', (_request, response) => finish(new CopilotTransportError(`Microsoft 365 Copilot refused the connection (HTTP ${response.statusCode})`, response.statusCode)))
        ws.on('error', error => finish(error))
        // Every normal end reads its frame first: a close that comes before one is a turn cut short.
        ws.on('close', () => finish(new CopilotTransportError('Microsoft 365 Copilot closed the connection before the end of the turn')))
    })
}
