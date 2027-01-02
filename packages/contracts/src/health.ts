import { z } from 'zod'
import { engineSecretsHealthSchema } from './engine-data-key.js'
import { MACHINE_MOODS, MACHINE_SIZES, MACHINE_TRANSITIONS } from './machine.js'

// `capabilities` stays optional with an empty default: Boxes self-update on their own schedule, so
// the UI keeps talking to engines that predate any given feature and has to detect them, not assume.
export const RESOURCE_STATES = ['ok', 'tight', 'full'] as const
export type ResourceState = (typeof RESOURCE_STATES)[number]

const resourceStateSchema = z.enum(RESOURCE_STATES)

// The coworkers holding the most memory, read off the processes they started (shell, CLIs, browsers).
export const resourceTopConsumerSchema = z.object({ agentId: z.string(), memoryMb: z.number(), processes: z.number(), browserProcesses: z.number() })
export type ResourceTopConsumer = z.infer<typeof resourceTopConsumerSchema>

// What the machine has left, as the engine last sampled it. `isolated` says the coworkers' processes
// run in their own cgroup, under a memory ceiling that leaves the engine room (`limitMb`). `top` names
// coworkers: `GET /resources` carries it, behind the API key, `/health` never does.
export const machineResourcesSchema = z.object({
    sampledAt: z.string(),
    isolated: z.boolean(),
    memory: z.object({ state: resourceStateSchema, usedMb: z.number(), limitMb: z.number(), availableMb: z.number(), pressure: z.number().nullable(), oomKills: z.number() }),
    cpu: z.object({ state: resourceStateSchema, pressure: z.number() }),
    disk: z.object({ state: resourceStateSchema, freeMb: z.number().nullable(), totalMb: z.number().nullable(), cleanedMb: z.number().optional() }),
    top: z.array(resourceTopConsumerSchema).optional(),
})
export type MachineResources = z.infer<typeof machineResourcesSchema>

// What the last `rerun update` on a box did, as `/health` reports it. `restarting` is the updater's
// last word before the service restart kills it: the engine that comes back settles it.
export const engineLastUpdateSchema = z.object({
    status: z.enum(['running', 'error', 'restarting', 'success']),
    commit: z.string().nullable(),
    error: z.string().optional(),
    at: z.string(),
})
export type EngineLastUpdate = z.infer<typeof engineLastUpdateSchema>

export const ENGINE_LAYOUTS = ['release', 'monorepo', 'image'] as const
export type EngineLayout = (typeof ENGINE_LAYOUTS)[number]

// `GET /health`, written by the engine and parsed by the hub. Every field but the first two is
// optional: boxes update on their own schedule, so the hub keeps reading engines that predate any of them.
export const healthSchema = z.object({
    status: z.string(),
    activeAgents: z.number(),
    activeRuns: z.number().optional(),
    // Commands a coworker left running, which hold a restart back like a run. Absent before RER-780.
    backgroundCommands: z.number().optional(),
    // Claims and controllers should move together; a gap between them is a leaked conversation.
    claimedSessions: z.number().optional(),
    desktopViewers: z.number().optional(),
    // The video calls the machine's coworkers sit in: a restart would drop them out.
    liveMeetings: z.number().optional(),
    remoteComputers: z.number().optional(),
    capabilities: z.array(z.string()).default([]),
    commit: z.string().nullable().optional(),
    startedAt: z.string().nullable().optional(),
    // One of `ENGINE_LAYOUTS`, read as a plain string so a layout added later never fails the parse.
    // Absent on an engine that predates artifact updates.
    layout: z.string().optional(),
    lastUpdate: engineLastUpdateSchema.nullable().optional(),
    // The data-dir migration ladder: where the folder is, and where this build takes it.
    dataVersion: z.number().optional(),
    dataVersionTarget: z.number().optional(),
    // Absent on an engine that predates the resource monitor, or that cannot read its machine.
    resources: machineResourcesSchema.omit({ top: true }).optional(),
    // Absent on an engine that predates sealed secrets.
    secrets: engineSecretsHealthSchema.optional(),
})
export type Health = z.infer<typeof healthSchema>
// What the engine writes, before the hub's parse fills the defaults.
export type HealthAnswer = z.input<typeof healthSchema>

// What a restart of the machine would cut. An engine that predates one of these counts says nothing of it.
export function engineHasWork({ activeRuns, backgroundCommands, liveMeetings }: Pick<Health, 'activeRuns' | 'backgroundCommands' | 'liveMeetings'>): boolean {
    return !!activeRuns || !!backgroundCommands || !!liveMeetings
}

export const engineDoctorCheckSchema = z.object({ name: z.string(), ok: z.boolean(), detail: z.string().optional() })
export type EngineDoctorCheck = z.infer<typeof engineDoctorCheckSchema>

// What `GET /doctor` finds on disk, without fixing anything. `agentIds` is the engine's agent index,
// for the hub to hold against the agents it has on record.
export const engineDoctorSchema = z.object({
    ok: z.boolean(),
    dataVersion: z.number(),
    dataVersionTarget: z.number(),
    agentIds: z.array(z.string()),
    checks: z.array(engineDoctorCheckSchema),
})
export type EngineDoctor = z.infer<typeof engineDoctorSchema>

export const ENGINE_CAPABILITY_FILES_STREAM = 'files.stream'

// `GET .../files/zip?path=<folder>` streams a folder back as one ZIP.
export const ENGINE_CAPABILITY_FILES_ZIP = 'files.zip'

// `/agents/:id/published` keeps what a coworker published on the machine, and `POST .../published/copy`
// copies a new version there from its folder or the shared one.
export const ENGINE_CAPABILITY_PUBLISHED_FILES = 'published.files'

// The foreman's own workspace takes the files of a chat message, and its runs can be read back.
export const ENGINE_CAPABILITY_FOREMAN_FILES = 'foreman.files'

// The foreman keeps a memory, skills, routines and connectors of its own, and its routes for them
// answer: the hub shows its coworker card only to a box that says so.
export const ENGINE_CAPABILITY_FOREMAN_COWORKER = 'foreman.coworker'

// The Chief of Staff wakes on its own (check-ins): its switch, its model and its log answer on
// `/agents/foreman/checkins`. A hub shows their settings only to a box that says so.
export const ENGINE_CAPABILITY_FOREMAN_CHECKINS = 'foreman.checkins'

// DELETE /agents/foreman/checkins clears its Recent list: an older box answers 404.
export const ENGINE_CAPABILITY_FOREMAN_CHECKINS_CLEAR = 'foreman.checkins.clear'

// The box has a window manager and a VNC server, so its screen can be watched and driven.
export const ENGINE_CAPABILITY_DESKTOP = 'desktop'

// A person opens a terminal on the machine itself from the app, where node-pty loads on it. The one of a
// linked computer is that computer's `terminal` capability.
export const ENGINE_CAPABILITY_TERMINAL = 'terminal'

// A person can show a coworker a task on its screen (`/agents/:id/teach`, `/agents/:id/taught-tasks`).
export const ENGINE_CAPABILITY_TAUGHT_TASKS = 'desktop.tasks'

// A schedule's PATCH takes a new `name` and writes it into the schedule's own file, its slug unchanged.
export const ENGINE_CAPABILITY_SCHEDULE_RENAME = 'schedules.rename'

// A schedule can be a script (`kind: 'script'`): it runs its body as a shell command, with no model.
// An engine without it drops `kind` and would keep the command as an instruction for the model.
export const ENGINE_CAPABILITY_SCRIPT_ROUTINES = 'schedules.script'
export const ENGINE_CAPABILITY_LONG_SCRIPTS = 'schedules.script.long'

// A script routine can run a task shown to the coworker (`script.task`). An engine without it drops the task
// and would run the command kept beside it, which only fails.
export const ENGINE_CAPABILITY_TASK_ROUTINES = 'schedules.task'

// A schedule's cron can run one week out of N (`everyWeeks`, `weeksFrom`). An engine without it drops
// both and would run the routine every week.
export const ENGINE_CAPABILITY_SCHEDULE_WEEKS = 'schedules.weeks'

// `POST /update` takes a prebuilt artifact (`{ artifact: { url, sha256, commit } }`) instead of pulling and building.
export const ENGINE_CAPABILITY_ARTIFACT_UPDATE = 'update.artifact'

// The engine runs OpenCode connections: the hub offers OpenCode only to a box that says so.
export const ENGINE_CAPABILITY_OPENCODE = 'connections.opencode'

// The engine runs Grok subscription connections: the hub offers Grok only to a box that says so.
export const ENGINE_CAPABILITY_GROK = 'connections.grok'

// The engine runs Google AI plan connections through Antigravity's CLI and signs them in on the box
// (`POST /connections/antigravity/sign-in`): the hub offers Gemini by subscription only to a box that says so.
export const ENGINE_CAPABILITY_ANTIGRAVITY = 'connections.antigravity'

// The engine runs Kimi Code plan connections through Moonshot's CLI and signs them in on the box with a
// device code (`POST /connections/kimi/sign-in`): the hub offers Kimi only to a box that says so.
export const ENGINE_CAPABILITY_KIMI = 'connections.kimi'

// A connection keeps the `modelWindows` and `catalogSyncedAt` the hub's daily model sweep writes, and
// `POST /connections/retired-models` moves the pins of a retired model (RER-1465). An older box drops
// both fields, so the sweep leaves it alone.
export const ENGINE_CAPABILITY_MODEL_CATALOG = 'connections.model-catalog'

// The engine runs Microsoft Azure AI Foundry connections, OpenAI and Anthropic deployments alike, and
// probes the deployments typed by hand: the hub offers Microsoft Azure only to a box that says so.
export const ENGINE_CAPABILITY_AZURE = 'connections.azure'

// The engine runs Microsoft 365 Copilot connections and signs them in (`POST /connections/microsoft/sign-in`):
// the hub offers the licence only to a box that says so.
export const ENGINE_CAPABILITY_MICROSOFT = 'connections.microsoft'

// The engine runs custom OpenAI-compatible connections and answers `POST /connections/probe`.
export const ENGINE_CAPABILITY_CUSTOM = 'connections.custom'

// A custom connection sends the headers stored with it (`CUSTOM_HEADER_*`) with every request, and
// the probe takes `headers`: an older engine would keep them without ever sending them.
export const ENGINE_CAPABILITY_CUSTOM_HEADERS = 'connections.custom.headers'

// An OpenAI connection sends its requests to the host its `baseUrl` names (a regional endpoint such as
// eu.api.openai.com) and checks the stored key there when it changes: an older engine would keep the
// address and still send everything to api.openai.com, outside the project's data residency.
export const ENGINE_CAPABILITY_OPENAI_BASE_URL = 'connections.openai.baseUrl'

// The box keeps the workspace's Vault and answers `/vault`: an account is signed in once and
// attached to the coworkers that use it. A box without it keeps every connector per coworker.
export const ENGINE_CAPABILITY_VAULT = 'vault'

// A Vault item takes a `customLabel`, the name a person gave the account, kept apart from the label
// its sign-ins write.
export const ENGINE_CAPABILITY_VAULT_RENAME = 'vault.rename'

// The box answers `POST /vault/:id/instance`: an account added before its app took several accounts
// is renamed into an instance of its own, so another account of the app can join it on a coworker.
export const ENGINE_CAPABILITY_VAULT_INSTANCE = 'vault.instance'

// A Vault item's sign-in keeps the OAuth app a person registered at the provider (`oauth.client`), the
// box answers `GET /vault/:id/oauth-client`, and its refreshes send the secret the way that app asks
// (`tokenAuthMethod`). An older engine drops the client from `item.json` without a word.
export const ENGINE_CAPABILITY_VAULT_OAUTH_CLIENT = 'vault.oauthClient'

// `PATCH /vault/:id/env` reads `keepScheme`: a key pasted without a scheme over `Token old` keeps `Token`.
export const ENGINE_CAPABILITY_VAULT_KEEP_SCHEME = 'vault.keepScheme'

// A secret of the Vault may carry an `api`: its variables never reach the shell, and the coworkers it is
// attached to call that API with `api_request`. An older engine drops `api` and hands them to the shell.
export const ENGINE_CAPABILITY_VAULT_API = 'vault.api'

// `POST /vault/from-agent-keys` moves variables of a coworker into a new secret of the Vault, values
// included, without them leaving the box.
export const ENGINE_CAPABILITY_VAULT_FROM_AGENT_KEYS = 'vault.fromAgentKeys'

// The Chief of Staff manages the Vault: its brief may carry up to 128 tools, and its request_secret
// may hand the values to the Vault rather than to its own variables.
export const ENGINE_CAPABILITY_FOREMAN_VAULT = 'foreman.vault'

// The Chief of Staff answers every route of a coworker except what its kind does not do
// (`AGENT_KIND_POLICY.foreman`): its activity, its tool switches and its response length included.
export const ENGINE_CAPABILITY_FOREMAN_AGENT = 'foreman.agent'

// An agent's config keeps `browserAllowedSites`, and its browser holds to them. An older engine drops
// the field from a PATCH without a word, so the hub only offers the setting to a box that lists this.
export const ENGINE_CAPABILITY_BROWSER_ALLOWED_SITES = 'browser.allowedSites'

// An agent's config keeps `browserKeepConsentBanners`, and its browser then leaves cookie banners alone.
// An older engine drops the field from a PATCH without a word and keeps accepting them.
export const ENGINE_CAPABILITY_BROWSER_KEEP_CONSENT_BANNERS = 'browser.keepConsentBanners'

// An agent's config keeps `browserFreshSession`, and its browser then opens each visit on a throwaway
// profile. An older engine drops the field from a PATCH without a word and keeps the agent's cookies.
export const ENGINE_CAPABILITY_BROWSER_FRESH_SESSION = 'browser.freshSession'

// An agent's config keeps `approver`, and request_approval then addresses every card to that member.
// An older engine drops the field from a PATCH without a word and leaves cards to whoever is in the chat.
export const ENGINE_CAPABILITY_APPROVER = 'agent.approver'

// An agent's config keeps its own `backups`, checked like the box's chain, and its runs move along it
// once their subscription is out. An older engine drops the field from a PATCH without a word.
export const ENGINE_CAPABILITY_AGENT_BACKUPS = 'agent.backups'

// The engine keeps the workspace's routes (`/connections/routes`) and an agent's `smartRouting` and
// `routes`, and picks a route per conversation. An older engine drops those fields without a word.
export const ENGINE_CAPABILITY_MODEL_ROUTES = 'agent.modelRoutes'

// The engine keeps routes of a Box (`/connections/space-routes`), which its coworkers pick from before the
// workspace's. An older engine has no such route and runs every Box on the workspace's routes.
export const ENGINE_CAPABILITY_BOX_ROUTES = 'agent.boxRoutes'

// An agent's config keeps `readOnly`, and its runs hold to it. An older engine drops the field from a
// PATCH without a word, so the hub only offers the read-only preset to a box that lists this.
export const ENGINE_CAPABILITY_READ_ONLY = 'agent.readOnly'

// An agent's config keeps `skillWriting`, and with it off its runs only read their skills. An older
// engine drops the field from a PATCH without a word and keeps every skill tool.
export const ENGINE_CAPABILITY_SKILL_WRITING = 'agent.skillWriting'

// A conversation that opens on COWORKER_INTRO_MARKER has the coworker introduce itself and ask what it
// should do. An older engine reads the marker as a message and answers it, so the hub sends it only here.
export const ENGINE_CAPABILITY_COWORKER_INTRO = 'agent.coworkerIntro'

// The engine accepts linked computers on `/remote/ws` and answers `/remote/computers`.
export const ENGINE_CAPABILITY_REMOTE_COMPUTERS = 'remote.computers'

// A chat message may carry `replaceFrom`, and `DELETE /agents/:id/sessions/:sid/messages/:mid`
// answers: a message of a conversation can be edited, a reply asked again, a message deleted.
export const ENGINE_CAPABILITY_MESSAGE_EDIT = 'messages.edit'

// `GET /agents/:id/sessions/:sid/messages` reads a page: `?turns=N&before=<id>` the turns before a
// message, `?from=<id>` what follows one. An older engine ignores the query and answers the whole
// conversation, so a hub never sends it one.
export const ENGINE_CAPABILITY_MESSAGE_PAGE = 'messages.page'

// An MCP server may read a variable as `${file:VAR}`: the engine writes it to a file of its own and
// hands the server its path. A box without it would pass the placeholder to the server as it is.
export const ENGINE_CAPABILITY_MCP_FILE_SECRETS = 'mcp.file-secrets'

// `PATCH /agents/:id/memories/:memoryId` rewrites a memory in place, its id, kind and tags kept.
export const ENGINE_CAPABILITY_MEMORY_UPDATE = 'memories.update'

// `GET /brain/search` searches the Brain by meaning and keyword, the way a coworker's brain_search does.
export const ENGINE_CAPABILITY_BRAIN_SEARCH = 'brain.search'

// `POST /agents/:id/side-question` answers a quick question beside a conversation, without touching
// its run nor its history.
export const ENGINE_CAPABILITY_SIDE_QUESTION = 'chat.side-question'

// `POST /agents/:id/triggers/:slug/fire` takes `hold`: the call opens its conversation held, with no
// run, until a person runs it anyway (a mail from someone outside the workspace). A hub never asks an
// older box to hold: that box would run the call.
export const ENGINE_CAPABILITY_HELD_TRIGGER = 'triggers.hold'

// A trigger may check its caller with a JWT (`verification.mode: 'jwt'`). An older box refuses the whole
// write with a 400, so the hub tells the person to update the engine instead.
export const ENGINE_CAPABILITY_TRIGGER_JWT = 'triggers.jwt'

// `POST /agents/:id/triggers/:slug/fire` takes `readOnly`: the run it starts reads and asks, nothing
// more (a mail to a coworker set to Strict). A hub never asks it of an older box: that box would run
// the call with every tool.
export const ENGINE_CAPABILITY_READ_ONLY_TRIGGER = 'triggers.read-only'

// A trigger may be started by the messages a linked Mac receives (`messages`), and `GET
// /remote/computers/:id/messages/chats` lists its conversations. An older engine would drop the field and
// open a webhook instead, so the hub never sends it one.
export const ENGINE_CAPABILITY_MESSAGES_TRIGGER = 'triggers.messages'

// `POST /agents/:id/sessions/:sid/messages/:mid/fork` opens a new conversation of the coworker on a
// copy of that message, without a run.
export const ENGINE_CAPABILITY_MESSAGE_FORK = 'messages.fork'

// `GET`/`PUT /members/:id/instructions` answer, and the Chief of Staff reads a member's instructions on
// each of their turns and saves them with save_instructions. A hub shows the field only to a box that says so.
export const ENGINE_CAPABILITY_MEMBER_INSTRUCTIONS = 'members.instructions'

// `/members/:id/health-data` keeps what a person's phone shares of Health Connect or Apple Health, and
// the coworkers they chose read it with read_health. The app offers it only on a box that says so.
export const ENGINE_CAPABILITY_HEALTH_DATA = 'members.health-data'

// `PATCH /agents/:id/sessions/:sid` archives or restores a conversation, which then refuses every run,
// and `DELETE /agents/:id/sessions/:sid` deletes it.
export const ENGINE_CAPABILITY_SESSION_ARCHIVE = 'sessions.archive'

// `/agents/:id/thread-folders` answers and `PUT /agents/:id/sessions/:sid/folder` files a conversation:
// the folders a person sorts a coworker's conversations into. A hub shows them only to a box that says so.
export const ENGINE_CAPABILITY_THREAD_FOLDERS = 'sessions.folders'

// An agent's config and a chat turn take an effort past `high` (`xhigh`, `max`, `ultra`). An older box
// refuses them, so the hub sends it `high` instead.
export const ENGINE_CAPABILITY_DEEP_EFFORT = 'agents.deep-effort'

// A routine and a webhook trigger keep an `effort` of their own. An older box drops the field without a
// word, so the hub refuses to send it one.
export const ENGINE_CAPABILITY_AUTOMATION_EFFORT = 'automations.effort'

// A skill of the Brain has an audience: `PUT /brain/skills/:slug/audience` answers, `POST /brain/skills/share`
// takes one, and a coworker only uses the skills of the Brain it is in the audience of.
export const ENGINE_CAPABILITY_BRAIN_SKILL_AUDIENCE = 'brain.skills.audience'

// A page of the Brain has an access (brain-access.ts): `PUT /brain/pages/:slug/access` answers, and the
// reads of the Brain follow the `x-rerun-brain-reader` header the hub sends.
export const ENGINE_CAPABILITY_BRAIN_PAGE_ACCESS = 'brain.pages.access'
export const BRAIN_READER_HEADER = 'x-rerun-brain-reader'

// `GET /brain/export` answers the ZIP of the pages the reader may read, one Markdown file each.
export const ENGINE_CAPABILITY_BRAIN_EXPORT = 'brain.export'

// A skill of the Brain has editors: `PUT /brain/skills/:slug/editors` answers, and the coworkers named
// change its content with their own skill tools.
export const ENGINE_CAPABILITY_BRAIN_SKILL_EDITORS = 'brain.skills.editors'

// A skill of the Brain keeps its versions: `GET /brain/skills/:slug/revisions` and
// `POST /brain/skills/:slug/revert/:id` answer, a change made to its files outside the Brain is put back,
// and `PUT /brain/skills/:slug/join-lock` stops coworkers from joining it on their own.
export const ENGINE_CAPABILITY_BRAIN_SKILL_HISTORY = 'brain.skills.history'

// The Chief of Staff's suggest_service keeps an `agentId`, the coworker its card connects the apps to,
// and refuses one that is not the hub's id of a coworker. An older box drops the field, and the card
// connects the apps to the Chief of Staff itself.
export const ENGINE_CAPABILITY_SERVICE_TARGET = 'hitl.service.target'

// The sign-in card (request_mcp_sign_in) takes a custom MCP server of the Vault, and the Chief of Staff holds
// it. An older box refuses the first and has not the second: the sign-in is finished in the Vault.
export const ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT = 'hitl.mcp.vault'

// A coworker may post a note in another of its conversations: the run it starts there is told who wrote it.
export const ENGINE_CAPABILITY_THREAD_NOTE = 'chat.thread-note'

// The Chief of Staff's prompt and tools carry the rules the hub's instructions used to say for them.
export const ENGINE_CAPABILITY_FOREMAN_TOOL_RULES = 'foreman.tool-rules'

// `PUT /agents/:id/sessions/:sid/messages/:mid/reactions` sets or takes back a member's emoji on a
// message, and a read of the conversation names who reacted with what.
export const ENGINE_CAPABILITY_MESSAGE_REACTIONS = 'messages.reactions'

// `POST /agents/import` takes `keepSchedulesOff=1` and `keepTriggersOff=1`: the copy arrives with that
// kind switched off and nothing of it switches on when its setup ends. An older box ignores both and
// switches everything on.
export const ENGINE_CAPABILITY_IMPORT_KEEP_OFF = 'agents.import.keep-off'

// `POST /agents/import` takes `dropCommandServers=1`: the copy keeps none of the archive's MCP servers that
// start a command on the machine, and the answer names them in `droppedMcpServers`. An older box ignores it.
export const ENGINE_CAPABILITY_IMPORT_DROP_COMMANDS = 'agents.import.drop-commands'

// `POST /agents/import` takes one `rename=<old handle>:<new handle>` per coworker copied together: the copy
// mentions the new copies instead of the originals. An older box ignores it and keeps the old mentions.
export const ENGINE_CAPABILITY_IMPORT_RENAME_MENTIONS = 'agents.import.rename-mentions'

// What the mobile app shows about the machine of the workspace: the hub picks the one alert that stops
// the coworkers soonest. A shipped build parses `kind` strictly: a new kind goes only to the builds
// that know it (see the mobile-api-change skill).
export const MACHINE_ALERT_KINDS = ['saturated', 'memory', 'disk', 'cpu'] as const
export type MachineAlertKind = (typeof MACHINE_ALERT_KINDS)[number]

// The transition the app shows, with when the coworkers come back: `minutesLeft` and `progress`
// (from 0 to 1) are null when nobody can tell.
export const machineTransitionViewSchema = z.object({
    kind: z.enum(MACHINE_TRANSITIONS),
    minutesLeft: z.number().nullable(),
    progress: z.number().nullable(),
})
export type MachineTransitionView = z.infer<typeof machineTransitionViewSchema>

// A restart is only what is left when nothing on record explains a silent engine: one missed read is
// not one yet. An update is on record, and shows at once.
const RESTART_STRIKES = 2

// What the app shows after a fresh read of the machine: a first unexplained silence keeps what it
// already showed. `restartStrikes` counts the reads in a row that said `restarting`.
export function settleMachineTransition(
    reading: MachineTransitionView | null,
    shown: MachineTransitionView | null,
    restartStrikes: number
): { transition: MachineTransitionView | null; restartStrikes: number } {
    const strikes = reading?.kind === 'restarting' ? restartStrikes + 1 : 0
    const unsure = reading?.kind === 'restarting' && strikes < RESTART_STRIKES
    return { transition: unsure ? shown : reading, restartStrikes: strikes }
}

// The backup the machine is sending while its coworkers keep working, with an estimate of what is left
// (null when nobody can tell). `done` for a moment once it ended well.
export const machineBackupSchema = z.object({ done: z.boolean(), minutesLeft: z.number().nullable(), progress: z.number().nullable() })
export type MachineBackup = z.infer<typeof machineBackupSchema>
export type MachineBackupView = Pick<MachineBackup, 'minutesLeft' | 'progress'> | 'done'

// What the app shows after a fresh read of the backup. Only someone who saw it run is told it is done,
// and whoever shows `done` takes it away after a moment: the next reads neither cut it nor bring it back.
export function settleMachineBackup(reading: MachineBackup | null, shown: MachineBackupView | null): MachineBackupView | null {
    if (reading && !reading.done) return { minutesLeft: reading.minutesLeft, progress: reading.progress }
    if (shown === 'done') return 'done'
    return reading && shown ? 'done' : null
}

// A newer engine the workspace can put on its machine: `available`, `waiting` once someone asked for it
// and until the machine restarts, `failed` when that attempt did not go through. `version` is the
// commit it brings, what a dismissal remembers.
export const MACHINE_UPDATE_STATES = ['available', 'waiting', 'failed'] as const
export type MachineUpdateState = (typeof MACHINE_UPDATE_STATES)[number]
export const machineUpdateSchema = z.object({ state: z.enum(MACHINE_UPDATE_STATES), version: z.string() })
export type MachineUpdate = z.infer<typeof machineUpdateSchema>

// When a restart someone asks for happens: at once, cutting what runs, or once nothing does.
export const machineRestartModeSchema = z.enum(['now', 'idle'])
export type MachineRestartMode = z.infer<typeof machineRestartModeSchema>
export const machineRestartRequestSchema = z.object({ mode: machineRestartModeSchema })

// Where that restart stands: `waiting` for the work in progress, or `starting`, the engine still
// answering for the seconds before it goes.
export type MachineRestartState = 'waiting' | 'starting'

// Where the return of a workspace's archived machine stands. `waiting`: no machine could take it yet, it
// is tried again on its own; `failed`: it landed and does not answer, a person is on it.
export const RESTORE_STAGES = ['machine', 'data', 'agents', 'waiting', 'failed'] as const
export type RestoreStage = (typeof RESTORE_STAGES)[number]

// The welcome over the app while a workspace nobody used for a while wakes. `ready`: the machine
// answers, the moment before the app is handed back.
export type WelcomeStage = RestoreStage | 'ready'

// `waiting` and `failed` have no share of their own: the bar turns indeterminate or goes away.
const WELCOME_SHARE: Record<WelcomeStage, number | null> = { machine: 0.15, data: 0.5, agents: 0.85, ready: 1, waiting: null, failed: null }

export function welcomeProgress(stage: WelcomeStage): number | null {
    return WELCOME_SHARE[stage]
}

// How many of the coworkers shown are awake at that stage.
export function welcomeAwake(stage: WelcomeStage, total: number): number {
    return Math.floor((welcomeProgress(stage) ?? 0) * total)
}

export const machineHealthViewSchema = z.object({
    // What stopped the machine, while it is away. Optional for the builds of the hub before it.
    transition: machineTransitionViewSchema.nullable().optional(),
    // Null while no backup runs; left out by the hubs before it, and by the machines that are off.
    backup: machineBackupSchema.nullable().optional(),
    // Set while the workspace wakes from its sleep, beside a `transition` of `restoring` for the builds
    // before it. Left out otherwise.
    welcome: z.enum(RESTORE_STAGES).nullable().optional(),
    alert: z
        .object({
            kind: z.enum(MACHINE_ALERT_KINDS),
            // Only for `disk`: `warn` from 80% of the disk, `full` from 90%.
            diskLevel: z.enum(['warn', 'full']).nullable(),
            diskUsedGib: z.number().nullable(),
            diskGib: z.number().nullable(),
            // What the coworkers share, for `memory`.
            memoryLimitGb: z.number().nullable(),
        })
        .nullable(),
    // The machine's line in the app's settings: its state in one word, its size and how full it is.
    // Null without a machine to read (before a plan, a self-hosted install); left out by the hubs before it.
    machine: z
        .object({
            mood: z.enum(MACHINE_MOODS),
            size: z.enum(MACHINE_SIZES),
            diskGib: z.number(),
            usedDiskGib: z.number().nullable(),
            usage: z.object({ usedMemoryGib: z.number(), memoryGib: z.number(), cpuShare: z.number(), vcpus: z.number() }).nullable(),
        })
        .nullable()
        .optional(),
    // Null on the latest engine and on a self-hosted install; left out by the hubs before it.
    update: machineUpdateSchema.nullable().optional(),
    // `waiting`: a restart someone asked for waits for the work in progress. `working`: a restart now would
    // cut some. Null without a machine to restart from here; left out by the hubs before it.
    restart: z.object({ waiting: z.boolean(), working: z.boolean() }).nullable().optional(),
})
export type MachineHealthView = z.infer<typeof machineHealthViewSchema>

// What the machine went through over the last 24 hours, shown once it was saturated long enough to
// matter, even to someone who was not looking: the saturated minutes of each hour (the oldest first),
// the runs that failed meanwhile, and the last saturated minute (what a dismissal remembers).
export const machineSaturationRecapSchema = z.object({
    hours: z.array(z.number()),
    failedTasks: z.number(),
    size: z.enum(MACHINE_SIZES),
    lastSaturatedAt: z.string(),
})
export type MachineSaturationRecap = z.infer<typeof machineSaturationRecapSchema>

export const machineSaturationViewSchema = z.object({ recap: machineSaturationRecapSchema.nullable() })
export type MachineSaturationView = z.infer<typeof machineSaturationViewSchema>
