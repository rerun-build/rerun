import {
    commonReasoningEffort,
    ENGINE_CAPABILITY_AGENT_BACKUPS,
    ENGINE_CAPABILITY_MODEL_ROUTES,
    ENGINE_CAPABILITY_BOX_ROUTES,
    ENGINE_CAPABILITY_AUTOMATION_EFFORT,
    ENGINE_CAPABILITY_BRAIN_SEARCH,
    ENGINE_CAPABILITY_BRAIN_PAGE_ACCESS,
    ENGINE_CAPABILITY_BRAIN_EXPORT,
    ENGINE_CAPABILITY_BROWSER_ALLOWED_SITES,
    ENGINE_CAPABILITY_BROWSER_FRESH_SESSION,
    ENGINE_CAPABILITY_APPROVER,
    ENGINE_CAPABILITY_BROWSER_KEEP_CONSENT_BANNERS,
    ENGINE_CAPABILITY_PUBLISHED_FILES,
    ENGINE_CAPABILITY_READ_ONLY,
    ENGINE_CAPABILITY_SKILL_WRITING,
    ENGINE_CAPABILITY_COWORKER_INTRO,
    ENGINE_CAPABILITY_BRAIN_SKILL_AUDIENCE,
    ENGINE_CAPABILITY_BRAIN_SKILL_EDITORS,
    ENGINE_CAPABILITY_BRAIN_SKILL_HISTORY,
    ENGINE_CAPABILITY_CUSTOM,
    ENGINE_CAPABILITY_CUSTOM_HEADERS,
    ENGINE_CAPABILITY_OPENAI_BASE_URL,
    ENGINE_CAPABILITY_DEEP_EFFORT,
    ENGINE_CAPABILITY_DESKTOP,
    ENGINE_CAPABILITY_FILES_STREAM,
    ENGINE_CAPABILITY_FILES_ZIP,
    ENGINE_CAPABILITY_FOREMAN_AGENT,
    ENGINE_CAPABILITY_FOREMAN_CHECKINS,
    ENGINE_CAPABILITY_FOREMAN_CHECKINS_CLEAR,
    ENGINE_CAPABILITY_FOREMAN_COWORKER,
    ENGINE_CAPABILITY_FOREMAN_FILES,
    ENGINE_CAPABILITY_FOREMAN_TOOL_RULES,
    ENGINE_CAPABILITY_THREAD_NOTE,
    ENGINE_CAPABILITY_FOREMAN_VAULT,
    ENGINE_CAPABILITY_GROK,
    ENGINE_CAPABILITY_ANTIGRAVITY,
    ENGINE_CAPABILITY_KIMI,
    ENGINE_CAPABILITY_MODEL_CATALOG,
    ENGINE_CAPABILITY_AZURE,
    ENGINE_CAPABILITY_MICROSOFT,
    ENGINE_CAPABILITY_HELD_TRIGGER,
    ENGINE_CAPABILITY_TRIGGER_JWT,
    ENGINE_CAPABILITY_MESSAGES_TRIGGER,
    ENGINE_CAPABILITY_READ_ONLY_TRIGGER,
    ENGINE_CAPABILITY_IMPORT_KEEP_OFF,
    ENGINE_CAPABILITY_IMPORT_DROP_COMMANDS,
    ENGINE_CAPABILITY_IMPORT_RENAME_MENTIONS,
    ENGINE_CAPABILITY_MCP_FILE_SECRETS,
    ENGINE_CAPABILITY_MEMBER_INSTRUCTIONS,
    ENGINE_CAPABILITY_HEALTH_DATA,
    ENGINE_CAPABILITY_MEMORY_UPDATE,
    ENGINE_CAPABILITY_LONG_SCRIPTS,
    ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT,
    ENGINE_CAPABILITY_MESSAGE_EDIT,
    ENGINE_CAPABILITY_MESSAGE_FORK,
    ENGINE_CAPABILITY_MESSAGE_REACTIONS,
    ENGINE_CAPABILITY_MESSAGE_PAGE,
    ENGINE_CAPABILITY_OPENCODE,
    ENGINE_CAPABILITY_REMOTE_COMPUTERS,
    ENGINE_CAPABILITY_SCHEDULE_RENAME,
    ENGINE_CAPABILITY_SCHEDULE_WEEKS,
    ENGINE_CAPABILITY_SCRIPT_ROUTINES,
    ENGINE_CAPABILITY_SERVICE_TARGET,
    ENGINE_CAPABILITY_SESSION_ARCHIVE,
    ENGINE_CAPABILITY_THREAD_FOLDERS,
    ENGINE_CAPABILITY_SIDE_QUESTION,
    ENGINE_CAPABILITY_TASK_ROUTINES,
    ENGINE_CAPABILITY_TAUGHT_TASKS,
    ENGINE_CAPABILITY_TERMINAL,
    ENGINE_CAPABILITY_VAULT,
    ENGINE_CAPABILITY_VAULT_API,
    ENGINE_CAPABILITY_VAULT_FROM_AGENT_KEYS,
    ENGINE_CAPABILITY_VAULT_INSTANCE,
    ENGINE_CAPABILITY_VAULT_KEEP_SCHEME,
    ENGINE_CAPABILITY_VAULT_OAUTH_CLIENT,
    ENGINE_CAPABILITY_VAULT_RENAME,
    type ReasoningEffort,
} from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { getEngineHealth } from './health'

// Boxes self-update on their own schedule, so an engine that predates a route is a normal state, not
// an error. Cached per Box: a folder upload would otherwise probe once per file.
const CAPABILITIES_TTL_MS = 5 * 60 * 1000
const capabilityCache = new Map<string, { caps: Set<string>; at: number }>()

// Read ahead of the checks by a screen that would rather fail than hide what a slow box can do: the
// checks that follow answer from what it kept.
export async function requireEngineCapabilities(conn: EngineConnection, timeoutMs?: number): Promise<Set<string>> {
    const cached = capabilityCache.get(conn.baseUrl)
    if (cached && Date.now() - cached.at < CAPABILITIES_TTL_MS) return cached.caps

    const caps = new Set((await getEngineHealth(conn, timeoutMs)).capabilities ?? [])
    capabilityCache.set(conn.baseUrl, { caps, at: Date.now() })
    return caps
}

// A box that did not answer (restarting, unreachable) says nothing about what it can do: kept for
// five minutes, that silence would hide its Vault and send writes back to each coworker.
async function engineCapabilities(conn: EngineConnection): Promise<Set<string>> {
    return requireEngineCapabilities(conn).catch(() => new Set<string>())
}

async function engineSupports(conn: EngineConnection, capability: string): Promise<boolean> {
    return (await engineCapabilities(conn)).has(capability)
}

export function forgetEngineCapabilities(conn: EngineConnection): void {
    capabilityCache.delete(conn.baseUrl)
}

// Each check the hub runs on a box, by the capability its /health lists.
const CAPABILITY_CHECKS = {
    supportsStreamedUploads: ENGINE_CAPABILITY_FILES_STREAM,
    supportsFolderZip: ENGINE_CAPABILITY_FILES_ZIP,
    supportsPublishedFiles: ENGINE_CAPABILITY_PUBLISHED_FILES,
    supportsMessageEdit: ENGINE_CAPABILITY_MESSAGE_EDIT,
    supportsMessageFork: ENGINE_CAPABILITY_MESSAGE_FORK,
    supportsMessageReactions: ENGINE_CAPABILITY_MESSAGE_REACTIONS,
    supportsMessagePaging: ENGINE_CAPABILITY_MESSAGE_PAGE,
    supportsSessionArchive: ENGINE_CAPABILITY_SESSION_ARCHIVE,
    supportsThreadFolders: ENGINE_CAPABILITY_THREAD_FOLDERS,
    supportsSideQuestion: ENGINE_CAPABILITY_SIDE_QUESTION,
    supportsForemanFiles: ENGINE_CAPABILITY_FOREMAN_FILES,
    // The box's foreman keeps memories, skills, routines and connectors of its own, and serves them.
    supportsForemanCoworker: ENGINE_CAPABILITY_FOREMAN_COWORKER,
    supportsForemanAgent: ENGINE_CAPABILITY_FOREMAN_AGENT,
    supportsDesktop: ENGINE_CAPABILITY_DESKTOP,
    supportsTerminal: ENGINE_CAPABILITY_TERMINAL,
    // A person may show a coworker a task on its screen: an older box has nowhere to keep it.
    supportsTaughtTasks: ENGINE_CAPABILITY_TAUGHT_TASKS,
    // A routine may run one of them: an older box would run the command kept beside it, which only fails.
    supportsTaskRoutines: ENGINE_CAPABILITY_TASK_ROUTINES,
    supportsOpencode: ENGINE_CAPABILITY_OPENCODE,
    supportsGrok: ENGINE_CAPABILITY_GROK,
    supportsAntigravity: ENGINE_CAPABILITY_ANTIGRAVITY,
    supportsKimi: ENGINE_CAPABILITY_KIMI,
    // The box keeps what the daily model sweep writes on its connections and moves retired models.
    supportsModelCatalog: ENGINE_CAPABILITY_MODEL_CATALOG,
    supportsAzure: ENGINE_CAPABILITY_AZURE,
    supportsMicrosoft: ENGINE_CAPABILITY_MICROSOFT,
    supportsCustomProvider: ENGINE_CAPABILITY_CUSTOM,
    supportsCustomHeaders: ENGINE_CAPABILITY_CUSTOM_HEADERS,
    supportsOpenaiBaseUrl: ENGINE_CAPABILITY_OPENAI_BASE_URL,
    supportsScheduleRename: ENGINE_CAPABILITY_SCHEDULE_RENAME,
    supportsMemoryUpdate: ENGINE_CAPABILITY_MEMORY_UPDATE,
    supportsMemberInstructions: ENGINE_CAPABILITY_MEMBER_INSTRUCTIONS,
    supportsHealthData: ENGINE_CAPABILITY_HEALTH_DATA,
    supportsBrainSearch: ENGINE_CAPABILITY_BRAIN_SEARCH,
    supportsBrainSkillAudience: ENGINE_CAPABILITY_BRAIN_SKILL_AUDIENCE,
    supportsBrainSkillEditors: ENGINE_CAPABILITY_BRAIN_SKILL_EDITORS,
    supportsBrainSkillHistory: ENGINE_CAPABILITY_BRAIN_SKILL_HISTORY,
    supportsBrainPageAccess: ENGINE_CAPABILITY_BRAIN_PAGE_ACCESS,
    supportsBrainExport: ENGINE_CAPABILITY_BRAIN_EXPORT,
    supportsScriptRoutines: ENGINE_CAPABILITY_SCRIPT_ROUTINES,
    // A command that runs beside the engine may last more than an hour, or have no limit.
    supportsLongScripts: ENGINE_CAPABILITY_LONG_SCRIPTS,
    supportsScheduleWeeks: ENGINE_CAPABILITY_SCHEDULE_WEEKS,
    supportsAutomationEffort: ENGINE_CAPABILITY_AUTOMATION_EFFORT,
    // The box writes a `${file:VAR}` of an MCP server to a file and hands the server its path.
    supportsMcpFileSecrets: ENGINE_CAPABILITY_MCP_FILE_SECRETS,
    // The box keeps the workspace's Vault. Without it, every connector stays in its coworker's folder.
    supportsVault: ENGINE_CAPABILITY_VAULT,
    // A Vault item keeps the name a person gave it apart from the label its sign-ins write.
    supportsVaultRename: ENGINE_CAPABILITY_VAULT_RENAME,
    // An account added before its app took several accounts can move to an instance of its own.
    supportsVaultInstance: ENGINE_CAPABILITY_VAULT_INSTANCE,
    // A Vault item keeps the OAuth app a person registered at the provider, and hands it back to the hub.
    supportsVaultOAuthClient: ENGINE_CAPABILITY_VAULT_OAUTH_CLIENT,
    // A key replaced in a Vault item takes the scheme of the value it replaces (`keepScheme`).
    supportsVaultKeepScheme: ENGINE_CAPABILITY_VAULT_KEEP_SCHEME,
    // A secret may carry an API its coworkers call with `api_request`, its credentials kept out of the shell.
    supportsVaultApi: ENGINE_CAPABILITY_VAULT_API,
    // Variables of a coworker move into a new secret of the Vault without leaving the box.
    supportsVaultFromAgentKeys: ENGINE_CAPABILITY_VAULT_FROM_AGENT_KEYS,
    // The Chief of Staff manages the Vault, and its brief may carry more than 64 tools.
    supportsForemanVault: ENGINE_CAPABILITY_FOREMAN_VAULT,
    // The Chief of Staff's suggest_service keeps the coworker its card connects the apps to.
    supportsServiceTarget: ENGINE_CAPABILITY_SERVICE_TARGET,
    // The sign-in card takes a custom MCP server of the Vault, and the Chief of Staff holds it.
    supportsMcpSignInVault: ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT,
    // The Chief of Staff's prompt and tools carry their own rules: an older box gets them in the instructions.
    supportsForemanToolRules: ENGINE_CAPABILITY_FOREMAN_TOOL_RULES,
    // A note posted from another conversation reads as the coworker's: an older box takes it for the person's words.
    supportsThreadNote: ENGINE_CAPABILITY_THREAD_NOTE,
    // The Chief of Staff wakes on its own, and its settings and log answer under /checkins.
    supportsForemanCheckins: ENGINE_CAPABILITY_FOREMAN_CHECKINS,
    // Its Recent list of check-ins can be cleared: an older box answers 404.
    supportsForemanCheckinsClear: ENGINE_CAPABILITY_FOREMAN_CHECKINS_CLEAR,
    supportsRemoteComputers: ENGINE_CAPABILITY_REMOTE_COMPUTERS,
    // The coworker's browser holds to `browserAllowedSites`: an older box drops the list without a word.
    supportsBrowserAllowedSites: ENGINE_CAPABILITY_BROWSER_ALLOWED_SITES,
    // The coworker's browser may leave cookie banners alone: an older box drops the setting without a word.
    supportsBrowserKeepConsentBanners: ENGINE_CAPABILITY_BROWSER_KEEP_CONSENT_BANNERS,
    // The coworker's browser may open each visit without cookies: an older box drops the setting without a word.
    supportsBrowserFreshSession: ENGINE_CAPABILITY_BROWSER_FRESH_SESSION,
    // The coworker addresses its approvals to `approver`: an older box drops the setting without a word.
    supportsApprover: ENGINE_CAPABILITY_APPROVER,
    // The coworker keeps a backup chain of its own: an older box drops it from the PATCH without a word.
    supportsAgentBackups: ENGINE_CAPABILITY_AGENT_BACKUPS,
    // Smart routing: the workspace's routes, a coworker's own, and a route picked per conversation.
    supportsModelRoutes: ENGINE_CAPABILITY_MODEL_ROUTES,
    // Routes of a Box, picked before the workspace's: an older box runs every Box on the workspace's.
    supportsBoxRoutes: ENGINE_CAPABILITY_BOX_ROUTES,
    // A read-only coworker only reads on a box that lists this: an older one keeps every tool.
    supportsReadOnly: ENGINE_CAPABILITY_READ_ONLY,
    // A coworker reads its skills without writing them on a box that lists this: an older one keeps every skill tool.
    supportsSkillWriting: ENGINE_CAPABILITY_SKILL_WRITING,
    supportsCoworkerIntro: ENGINE_CAPABILITY_COWORKER_INTRO,
    // A trigger call may ask to wait for a person: an older box would run it at once.
    supportsHeldTrigger: ENGINE_CAPABILITY_HELD_TRIGGER,
    // A trigger may check its caller with a JWT: an older box refuses the whole write.
    supportsTriggerJwt: ENGINE_CAPABILITY_TRIGGER_JWT,
    supportsMessagesTrigger: ENGINE_CAPABILITY_MESSAGES_TRIGGER,
    // A trigger call may ask for a run that only reads: an older box would run it with every tool.
    supportsReadOnlyTrigger: ENGINE_CAPABILITY_READ_ONLY_TRIGGER,
    // An imported copy may keep its routines or its webhooks off: an older box switches them all on.
    supportsImportKeepOff: ENGINE_CAPABILITY_IMPORT_KEEP_OFF,
    // A copy from a share link may leave out the MCP servers that start a command: an older box keeps them.
    supportsImportDropCommands: ENGINE_CAPABILITY_IMPORT_DROP_COMMANDS,
    // Coworkers copied together may call each other's copies: an older box leaves the old mentions.
    supportsImportRenameMentions: ENGINE_CAPABILITY_IMPORT_RENAME_MENTIONS,
} as const

type CapabilityCheck = (conn: EngineConnection) => Promise<boolean>

function capabilityChecks<T extends Record<string, string>>(table: T): { [K in keyof T]: CapabilityCheck } {
    return Object.fromEntries(Object.entries(table).map(([name, capability]): [string, CapabilityCheck] => [name, conn => engineSupports(conn, capability)])) as { [K in keyof T]: CapabilityCheck }
}

export const {
    supportsStreamedUploads,
    supportsFolderZip,
    supportsPublishedFiles,
    supportsMessageEdit,
    supportsMessageFork,
    supportsMessageReactions,
    supportsMessagePaging,
    supportsSessionArchive,
    supportsThreadFolders,
    supportsSideQuestion,
    supportsForemanFiles,
    supportsForemanCoworker,
    supportsForemanAgent,
    supportsDesktop,
    supportsTerminal,
    supportsTaughtTasks,
    supportsTaskRoutines,
    supportsOpencode,
    supportsGrok,
    supportsAntigravity,
    supportsKimi,
    supportsModelCatalog,
    supportsAzure,
    supportsMicrosoft,
    supportsCustomProvider,
    supportsCustomHeaders,
    supportsOpenaiBaseUrl,
    supportsScheduleRename,
    supportsMemoryUpdate,
    supportsMemberInstructions,
    supportsHealthData,
    supportsBrainSearch,
    supportsBrainSkillAudience,
    supportsBrainSkillEditors,
    supportsBrainSkillHistory,
    supportsBrainPageAccess,
    supportsBrainExport,
    supportsScriptRoutines,
    supportsLongScripts,
    supportsScheduleWeeks,
    supportsAutomationEffort,
    supportsMcpFileSecrets,
    supportsVault,
    supportsVaultRename,
    supportsVaultInstance,
    supportsVaultOAuthClient,
    supportsVaultKeepScheme,
    supportsVaultApi,
    supportsVaultFromAgentKeys,
    supportsForemanVault,
    supportsServiceTarget,
    supportsMcpSignInVault,
    supportsForemanToolRules,
    supportsThreadNote,
    supportsForemanCheckins,
    supportsForemanCheckinsClear,
    supportsRemoteComputers,
    supportsBrowserAllowedSites,
    supportsBrowserKeepConsentBanners,
    supportsBrowserFreshSession,
    supportsApprover,
    supportsAgentBackups,
    supportsModelRoutes,
    supportsBoxRoutes,
    supportsReadOnly,
    supportsSkillWriting,
    supportsCoworkerIntro,
    supportsHeldTrigger,
    supportsTriggerJwt,
    supportsMessagesTrigger,
    supportsReadOnlyTrigger,
    supportsImportKeepOff,
    supportsImportDropCommands,
    supportsImportRenameMentions,
} = capabilityChecks(CAPABILITY_CHECKS)

// A box older than ENGINE_CAPABILITY_DEEP_EFFORT refuses an effort past `high`, in an agent's config as
// on a chat turn: it gets `high`. Only a deep level costs the look at the box's capabilities.
export async function withEffortForEngine<T extends { effort?: ReasoningEffort | null }>(conn: EngineConnection, body: T): Promise<T> {
    const { effort } = body
    if (!effort || commonReasoningEffort(effort) === effort) return body
    return (await engineSupports(conn, ENGINE_CAPABILITY_DEEP_EFFORT)) ? body : { ...body, effort: commonReasoningEffort(effort) }
}
