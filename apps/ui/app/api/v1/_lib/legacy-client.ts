import { type AddonSlug, type AgentModels, type AgentView, type AiConnectionsView, type BoardAgent, type ClientIdentity, type ClientPlatform, type ConversationMessage, COWORKER_COLORS, conversationLinksOf, messageText, parseCallEnd, parseClientHeader, parseForkedFrom, parseMeetingWake, parseThreadNote, type MachineStorageView, nearestHashedCoworkerColor, type Provider, quoteAsMarkdown, commonReasoningEffort, type PaidAppSlug, parseServiceSetupResult, type RoutineView, serializeServiceSetupResult, type StoragePlace } from '@rerun/contracts'
import { clientOf } from './client-platform'

// The builds already in people's hands parse `providerSchema` strictly: one provider they do not know
// anywhere in a response fails the whole parse, and with it as the machine's default that is every
// coworker's sheet. Until the build that knows a provider is the minimum, the routes those builds read
// leave it out. Each provider names, per platform, the env var holding its first build; unset, every
// build of that platform is treated as one that does not know it. A platform it does not name was
// born knowing it: the Android app came after OpenCode and custom endpoints, not after Grok. Knowing a
// custom endpoint is not adding one: see FIRST_ANDROID_BUILD_ADDING_CUSTOM.
const FIRST_BUILD_ENV: Partial<Record<Provider, Partial<Record<ClientPlatform, string>>>> = {
    opencode: { ios: 'MOBILE_IOS_OPENCODE_BUILD' },
    custom: { ios: 'MOBILE_IOS_CUSTOM_BUILD' },
    grok: { ios: 'MOBILE_IOS_GROK_BUILD', android: 'MOBILE_ANDROID_GROK_BUILD' },
    antigravity: { ios: 'MOBILE_IOS_ANTIGRAVITY_BUILD', android: 'MOBILE_ANDROID_ANTIGRAVITY_BUILD' },
    kimi: { ios: 'MOBILE_IOS_KIMI_BUILD', android: 'MOBILE_ANDROID_KIMI_BUILD' },
    azure: { ios: 'MOBILE_IOS_AZURE_BUILD', android: 'MOBILE_ANDROID_AZURE_BUILD' },
    microsoft: { ios: 'MOBILE_IOS_MICROSOFT_BUILD', android: 'MOBILE_ANDROID_MICROSOFT_BUILD' },
}

const PROVIDERS_UNKNOWN_TO_LEGACY = Object.keys(FIRST_BUILD_ENV) as Provider[]

export function firstBuild(name: string): number | null {
    const build = Number.parseInt(process.env[name] ?? '', 10)
    return Number.isInteger(build) && build > 0 ? build : null
}

// The builds before these draw the Chief of Staff's form that sends a key to the Vault (request_secret of
// version 2) as a card that points to the web, so it is never asked for there. Unset, no build draws it.
const FIRST_VAULT_FORM_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_VAULT_FORM_BUILD', android: 'MOBILE_ANDROID_VAULT_FORM_BUILD' }

export function clientDrawsVaultForm(req: Request): boolean {
    const client = clientOf(req)
    if (!client) return false
    const first = firstBuild(FIRST_VAULT_FORM_BUILD_ENV[client.platform])
    return first !== null && client.build >= first
}

// A request without the header is an old iOS build: only the app sends it, and only recent ones do.
export function clientKnowsProvider(req: Request, provider: Provider): boolean {
    const builds = FIRST_BUILD_ENV[provider]
    if (!builds) return true
    const client = clientOf(req)
    if (!client) return false
    const name = builds[client.platform]
    if (!name) return true
    const first = firstBuild(name)
    return first !== null && client.build >= first
}

function unknownTo(req: Request): ((provider: Provider | null | undefined) => boolean) | null {
    const unknown = new Set(PROVIDERS_UNKNOWN_TO_LEGACY.filter(provider => !clientKnowsProvider(req, provider)))
    return unknown.size ? provider => !!provider && unknown.has(provider) : null
}

// Android builds before 31 list Custom endpoint but their form has no Base URL field: Connect sent no
// address and the hub refused it every time (RER-1060). They keep the custom connections they read.
const FIRST_ANDROID_BUILD_ADDING_CUSTOM = 31

function addsCustomWithoutAddress(req: Request): boolean {
    const client = clientOf(req)
    return client?.platform === 'android' && client.build < FIRST_ANDROID_BUILD_ADDING_CUSTOM
}

export function aiConnectionsForClient(req: Request, view: AiConnectionsView): AiConnectionsView {
    const unknownToLegacy = unknownTo(req)
    const noCustomForm = view.addable.some(entry => entry.provider === 'custom') && addsCustomWithoutAddress(req)
    if (!unknownToLegacy && !noCustomForm) return view
    return {
        ...view,
        connections: unknownToLegacy ? view.connections.filter(connection => !unknownToLegacy(connection.provider)) : view.connections,
        addable: view.addable.filter(entry => !unknownToLegacy?.(entry.provider) && !(noCustomForm && entry.provider === 'custom')),
    }
}

// iOS 78-79 and Android 42-43 join a subscription's usage with Intl.ListFormat, which Hermes lacks:
// their model chip throws as soon as a group has plan windows, and closes the app in every chat
// (RER-992). They get the groups without them: the chip shows the logo alone, the sheet no usage.
const LIST_FORMAT_CRASH_BUILDS: Record<ClientPlatform, { first: number; last: number }> = { ios: { first: 78, last: 79 }, android: { first: 42, last: 43 } }

function crashesOnPlanUsage(req: Request): boolean {
    const client = clientOf(req)
    if (!client) return false
    const { first, last } = LIST_FORMAT_CRASH_BUILDS[client.platform]
    return client.build >= first && client.build <= last
}

export function agentModelsForClient(req: Request, answer: AgentModels): AgentModels {
    const models = crashesOnPlanUsage(req) ? { ...answer, groups: answer.groups.map(({ connectionId, label, provider, models, defaultModel }) => ({ connectionId, label, provider, models, defaultModel })) } : answer
    const leveled = clientReadsDeepEfforts(req) || !models.pinned?.effort ? models : { ...models, pinned: { ...models.pinned, effort: commonReasoningEffort(models.pinned.effort) } }
    const unknownToLegacy = unknownTo(req)
    if (!unknownToLegacy) return leveled
    return { ...leveled, groups: leveled.groups.filter(group => !unknownToLegacy(group.provider)) }
}

// Both pairs are nullable already: an old build reads them as "follows the machine" and "not
// resolved yet", which is what it can show without knowing the provider.
export function agentViewForClient(req: Request, view: AgentView): AgentView {
    const agent = dressedForClient(req)(view.agent)
    const dressed = agent === view.agent ? view : { ...view, agent }
    const leveled = clientReadsDeepEfforts(req) || !dressed.detail?.config.effort ? dressed : { ...dressed, detail: { ...dressed.detail, config: { ...dressed.detail.config, effort: commonReasoningEffort(dressed.detail.config.effort) } } }
    const unknownToLegacy = unknownTo(req)
    if (!unknownToLegacy || !leveled.detail) return leveled
    return providersForLegacy(leveled, unknownToLegacy)
}

// A reasoning effort goes beyond high (xhigh, max, ultra) only since the builds these variables name:
// an older one parses it against low, medium and high, and one it does not know fails the coworker's
// sheet. It reads high instead, the deepest level it can show. Unset, no build of that platform reads one.
const FIRST_DEEP_EFFORT_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_DEEP_EFFORT_BUILD', android: 'MOBILE_ANDROID_DEEP_EFFORT_BUILD' }

function clientReadsDeepEfforts(req: Request): boolean {
    return clientAtOrPast(req, FIRST_DEEP_EFFORT_BUILD_ENV)
}

function providersForLegacy(view: AgentView, unknownToLegacy: (provider: Provider | null | undefined) => boolean): AgentView {
    const { detail } = view
    if (!detail) return view
    const config = unknownToLegacy(detail.config.provider) ? { ...detail.config, provider: null, model: null } : detail.config
    const resolved = unknownToLegacy(detail.resolvedProvider) ? { resolvedProvider: null, resolvedModel: null } : {}
    return { ...view, detail: { ...detail, config, ...resolved } }
}

// A build marks a conversation of the Chief of Staff read as it shows it only since the one each
// variable names: an older one would keep every finished run of it unread in its inbox. Unset, no
// build of that platform does.
const FIRST_FOREMAN_RUNS_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_FOREMAN_RUNS_BUILD', android: 'MOBILE_ANDROID_FOREMAN_RUNS_BUILD' }

export function clientReadsForemanRuns(req: Request): boolean {
    return clientAtOrPast(req, FIRST_FOREMAN_RUNS_BUILD_ENV)
}

// A build sells the plan, the options and the credit through its store (App Store, Google Play) only
// since the one each variable names: an older one has no paywall to sell them with. Unset, no build of
// that platform does.
const FIRST_STORE_BILLING_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_STORE_BILLING_BUILD', android: 'MOBILE_ANDROID_STORE_BILLING_BUILD' }

export function clientBuysInStore(req: Request): boolean {
    return clientAtOrPast(req, FIRST_STORE_BILLING_BUILD_ENV)
}

// A build connects the paid apps (LinkedIn Pro, WhatsApp Pro, Slack) on screens of its own only
// since the one each variable names: an older one has none, so its Vault's catalog leaves them out and
// it sends a coworker's to the web. Unset, no build of that platform gets them.
const FIRST_PAID_APPS_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_PAID_APPS_BUILD', android: 'MOBILE_ANDROID_PAID_APPS_BUILD' }

function clientConnectsPaidApps(req: Request): boolean {
    return clientAtOrPast(req, FIRST_PAID_APPS_BUILD_ENV)
}

// Telegram came after the other paid apps: a build before the ones these variables name parses a
// paid app against LinkedIn, WhatsApp and Slack, and one it does not know fails its whole Vault catalog.
// Unset, no build of that platform gets it.
const FIRST_TELEGRAM_PRO_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_TELEGRAM_PRO_BUILD', android: 'MOBILE_ANDROID_TELEGRAM_PRO_BUILD' }

// Teams came later still, in the paid apps as in the add-ons: an older build fails its whole Vault catalog, its
// whole Add-ons page or a coworker's whole list of routines on a slug it does not know.
const FIRST_TEAMS_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_TEAMS_BUILD', android: 'MOBILE_ANDROID_TEAMS_BUILD' }

export function clientConnectsPaidApp(req: Request, app: PaidAppSlug): boolean {
    if (!clientConnectsPaidApps(req)) return false
    if (app === 'teams') return clientAtOrPast(req, FIRST_TEAMS_BUILD_ENV)
    return app !== 'telegram' || clientAtOrPast(req, FIRST_TELEGRAM_PRO_BUILD_ENV)
}

export function clientReadsAddon(req: Request, addon: AddonSlug): boolean {
    return addon !== 'teams' || clientAtOrPast(req, FIRST_TEAMS_BUILD_ENV)
}

export function routineForClient<Routine extends RoutineView>(req: Request, routine: Routine): Routine {
    return routine.addon && !clientReadsAddon(req, routine.addon) ? { ...routine, addon: null } : routine
}

// A build reads the folders a OneDrive account is held to only since the one each variable names: an
// older one checks a folder's id against Google's letters, and the `!` of a OneDrive id fails its whole
// Vault. It gets no Access setting on a OneDrive account. Unset, no build of that platform gets it.
const FIRST_ONEDRIVE_SCOPE_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_ONEDRIVE_SCOPE_BUILD', android: 'MOBILE_ANDROID_ONEDRIVE_SCOPE_BUILD' }

export function clientScopesOneDrive(req: Request): boolean {
    return clientAtOrPast(req, FIRST_ONEDRIVE_SCOPE_BUILD_ENV)
}

function atOrPast(client: ClientIdentity | null, firstBuildEnv: Record<ClientPlatform, string>): boolean {
    if (!client) return false
    const first = firstBuild(firstBuildEnv[client.platform])
    return first !== null && client.build >= first
}

const clientAtOrPast = (req: Request, firstBuildEnv: Record<ClientPlatform, string>): boolean => atOrPast(clientOf(req), firstBuildEnv)

// A build lists the messages of the team (RER-2017) only since the one each variable names: an older one
// would ring, then open an inbox without the message. Unset, no phone of that platform rings for one. The
// process that sends them reads these variables, not the hub the phone talks to.
const FIRST_SYSTEM_MESSAGE_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_SYSTEM_MESSAGE_BUILD', android: 'MOBILE_ANDROID_SYSTEM_MESSAGE_BUILD' }

/** `app_version` as the phone registered it: `1.0.6 (95)`. */
export function phoneShowsSystemMessages({ platform, app_version }: { platform: string; app_version: string | null }): boolean {
    return atOrPast(parseClientHeader(`${platform}/${app_version}`), FIRST_SYSTEM_MESSAGE_BUILD_ENV)
}

// The Storage screen knows what the coworkers left in the machine's home (`home`) only since the builds
// these variables name: an older one parses a place against the kinds it knows, and that one fails its
// whole screen. It reads it in the system, where the engine counted it before. Unset, no build of that
// platform gets it.
const FIRST_STORAGE_HOME_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_STORAGE_HOME_BUILD', android: 'MOBILE_ANDROID_STORAGE_HOME_BUILD' }

export function machineStorageForClient(req: Request, view: MachineStorageView): MachineStorageView {
    if (!view.storage || clientAtOrPast(req, FIRST_STORAGE_HOME_BUILD_ENV)) return view
    const isSystem = ({ kind }: StoragePlace) => kind === 'home' || kind === 'system'
    const bytes = view.storage.places.filter(isSystem).reduce((sum, place) => sum + place.bytes, 0)
    if (bytes === 0) return view
    const system: StoragePlace = { id: 'system', kind: 'system', bytes, grewBytes: 0, largest: [], clearable: false }
    return { ...view, storage: { ...view.storage, places: [...view.storage.places.filter(place => !isSystem(place)), system] } }
}

// A look's colour is any `#rrggbb` only since the builds these variables name: an older one parses
// it against the eight colours a coworker is hashed to, and one it does not know fails its whole
// board. It gets the closest of those eight instead. Unset, no build of that platform reads one.
const FIRST_FREE_COLOR_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_FREE_COLOR_BUILD', android: 'MOBILE_ANDROID_FREE_COLOR_BUILD' }

const HASHED_COLORS = new Set<string>(COWORKER_COLORS)

function clientReadsFreeColors(req: Request): boolean {
    return clientAtOrPast(req, FIRST_FREE_COLOR_BUILD_ENV)
}

function withHashedColor(agent: BoardAgent): BoardAgent {
    const { look } = agent
    if (!look || HASHED_COLORS.has(look.color)) return agent
    return { ...agent, look: { ...look, color: nearestHashedCoworkerColor(look.color) } }
}

// A coworker's sticker is drawn by the app only since the builds these variables name: an older one
// would carry a picture of up to 24 KB per coworker on every list for nothing. Unset, no build of that
// platform gets one.
const FIRST_STICKER_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_STICKER_BUILD', android: 'MOBILE_ANDROID_STICKER_BUILD' }

function withoutSticker(agent: BoardAgent): BoardAgent {
    if (!agent.look?.sticker) return agent
    const { eyes, mouth, color, material } = agent.look
    return { ...agent, look: { eyes, mouth, color, ...(material && { material }) } }
}

function dressedForClient(req: Request): (agent: BoardAgent) => BoardAgent {
    const sticker = clientAtOrPast(req, FIRST_STICKER_BUILD_ENV)
    const freeColor = clientReadsFreeColors(req)
    return agent => {
        const drawn = sticker ? agent : withoutSticker(agent)
        return freeColor ? drawn : withHashedColor(drawn)
    }
}

export function boardAgentsForClient(req: Request, agents: BoardAgent[]): BoardAgent[] {
    return agents.map(dressedForClient(req))
}

// A reply quotes a passage in a block at the head of its text only since the builds these variables
// name: an older one would show the block's tags in the bubble. It gets the passage as a markdown quote
// instead. Unset, no build of that platform reads one.
const FIRST_QUOTE_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_QUOTE_BUILD', android: 'MOBILE_ANDROID_QUOTE_BUILD' }

const withUserText = (rewrite: (text: string) => string) => (message: ConversationMessage): ConversationMessage =>
    message.role === 'user' ? { ...message, parts: message.parts.map(part => (part.type === 'text' && typeof part.text === 'string' ? { ...part, text: rewrite(part.text) } : part)) } : message

// An app the user chose to have done on the coworker's computer is an answer of the app card only
// these builds read: an older one would show the whole reply as a bubble of prose. It reads the app
// as skipped instead.
const FIRST_SERVICE_COMPUTER_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_SERVICE_COMPUTER_BUILD', android: 'MOBILE_ANDROID_SERVICE_COMPUTER_BUILD' }

function computerChoiceAsSkipped(text: string): string {
    const entries = parseServiceSetupResult(text)
    if (!entries?.some(entry => entry.outcome === 'computer')) return text
    return serializeServiceSetupResult(entries.map(entry => ({ slug: entry.name, name: entry.name, replaces: entry.replaces, outcome: entry.outcome === 'computer' ? 'skipped' : entry.outcome })))
}

// A thread forked from a message opens on a block naming where it came from only since these builds:
// an older one would show the block's tags in a bubble. It reads that line in words instead.
const FIRST_FORKED_FROM_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_FORKED_FROM_BUILD', android: 'MOBILE_ANDROID_FORKED_FROM_BUILD' }

function forkedFromInWords(text: string): string {
    const forkedFrom = parseForkedFrom(text)
    return forkedFrom ? `Forked from **${forkedFrom.title}**` : text
}

// A coworker woken by the end of a task it sent another one opens on a block naming that coworker only
// since these builds: an older one would show the block's tags in a bubble. It reads the report instead.
const FIRST_CALL_END_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_CALL_END_BUILD', android: 'MOBILE_ANDROID_CALL_END_BUILD' }

function callEndInWords(text: string): string {
    const end = parseCallEnd(text)
    return end ? `**${end.coworker}**: ${end.state === 'failed' ? 'failed' : 'answered'}\n\n${end.report}` : text
}

// A note the coworker posted from another conversation is drawn on its side only since these builds: an
// older one would show the block's tags in the bubble of the person who asked for it. It reads whose
// words they are instead, signed by nobody.
const FIRST_THREAD_NOTE_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_THREAD_NOTE_BUILD', android: 'MOBILE_ANDROID_THREAD_NOTE_BUILD' }

function threadNoteInWords(message: ConversationMessage): ConversationMessage {
    const note = message.role === 'user' ? parseThreadNote(messageText(message)) : null
    if (!note) return message
    const { authorId: _, ...metadata } = message.metadata ?? {}
    return { ...message, parts: [{ type: 'text', text: `**From another conversation**\n\n${note.text}` }], metadata }
}

// A coworker in a video call is woken by a message its card hides only since these builds: an older
// one would show the block's tags in a bubble. It gets no such message at all, the card of the call
// being a plain step there.
const FIRST_MEETING_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_MEETING_BUILD', android: 'MOBILE_ANDROID_MEETING_BUILD' }

const isMeetingWake = (message: ConversationMessage): boolean => message.role === 'user' && message.parts.some(part => part.type === 'text' && typeof part.text === 'string' && parseMeetingWake(part.text) !== null)

// The conversations a coworker or the Chief of Staff found are drawn as cards only since these builds:
// an older one shows a plain step, and the coworker was told to write nothing after it. It reads their
// titles under the step instead.
const FIRST_CONVERSATION_LINK_BUILD_ENV: Record<ClientPlatform, string> = { ios: 'MOBILE_IOS_CONVERSATION_LINK_BUILD', android: 'MOBILE_ANDROID_CONVERSATION_LINK_BUILD' }

function withConversationTitles(message: ConversationMessage): ConversationMessage {
    if (message.role !== 'assistant') return message
    const parts = message.parts.flatMap(part => {
        const links = conversationLinksOf(part)
        return links ? [part, { type: 'text', text: links.map(link => `- **${link.title}**`).join('\n') }] : [part]
    })
    return parts.length === message.parts.length ? message : { ...message, parts }
}

export function messagesForClient(req: Request, all: ConversationMessage[]): ConversationMessage[] {
    const messages = clientAtOrPast(req, FIRST_MEETING_BUILD_ENV) || !all.some(isMeetingWake) ? all : all.filter(message => !isMeetingWake(message))
    const quoted = clientAtOrPast(req, FIRST_QUOTE_BUILD_ENV) ? messages : messages.map(withUserText(quoteAsMarkdown))
    const chosen = clientAtOrPast(req, FIRST_SERVICE_COMPUTER_BUILD_ENV) ? quoted : quoted.map(withUserText(computerChoiceAsSkipped))
    const forked = clientAtOrPast(req, FIRST_FORKED_FROM_BUILD_ENV) ? chosen : chosen.map(withUserText(forkedFromInWords))
    const ended = clientAtOrPast(req, FIRST_CALL_END_BUILD_ENV) ? forked : forked.map(withUserText(callEndInWords))
    const noted = clientAtOrPast(req, FIRST_THREAD_NOTE_BUILD_ENV) ? ended : ended.map(threadNoteInWords)
    return clientAtOrPast(req, FIRST_CONVERSATION_LINK_BUILD_ENV) ? noted : noted.map(withConversationTitles)
}
