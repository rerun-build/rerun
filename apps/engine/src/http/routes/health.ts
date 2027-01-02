import { Hono } from 'hono'
import { ENGINE_CAPABILITY_AGENT_BACKUPS, ENGINE_CAPABILITY_LONG_SCRIPTS, ENGINE_CAPABILITY_MODEL_ROUTES, ENGINE_CAPABILITY_BOX_ROUTES, ENGINE_CAPABILITY_ARTIFACT_UPDATE, ENGINE_CAPABILITY_BROWSER_ALLOWED_SITES, ENGINE_CAPABILITY_READ_ONLY, ENGINE_CAPABILITY_SKILL_WRITING, ENGINE_CAPABILITY_COWORKER_INTRO, ENGINE_CAPABILITY_BROWSER_FRESH_SESSION, ENGINE_CAPABILITY_APPROVER, ENGINE_CAPABILITY_BROWSER_KEEP_CONSENT_BANNERS, ENGINE_CAPABILITY_AUTOMATION_EFFORT, ENGINE_CAPABILITY_SCHEDULE_WEEKS, ENGINE_CAPABILITY_CUSTOM, ENGINE_CAPABILITY_CUSTOM_HEADERS, ENGINE_CAPABILITY_OPENAI_BASE_URL, ENGINE_CAPABILITY_DEEP_EFFORT, ENGINE_CAPABILITY_GROK, ENGINE_CAPABILITY_ANTIGRAVITY, ENGINE_CAPABILITY_KIMI, ENGINE_CAPABILITY_MODEL_CATALOG, ENGINE_CAPABILITY_OPENCODE, ENGINE_CAPABILITY_DESKTOP, ENGINE_CAPABILITY_TAUGHT_TASKS, ENGINE_CAPABILITY_TASK_ROUTINES, ENGINE_CAPABILITY_FILES_STREAM, ENGINE_CAPABILITY_FILES_ZIP, ENGINE_CAPABILITY_PUBLISHED_FILES, ENGINE_CAPABILITY_FOREMAN_AGENT, ENGINE_CAPABILITY_FOREMAN_CHECKINS, ENGINE_CAPABILITY_FOREMAN_CHECKINS_CLEAR, ENGINE_CAPABILITY_FOREMAN_COWORKER, ENGINE_CAPABILITY_FOREMAN_FILES, ENGINE_CAPABILITY_FOREMAN_VAULT, ENGINE_CAPABILITY_BRAIN_SEARCH, ENGINE_CAPABILITY_BRAIN_SKILL_AUDIENCE, ENGINE_CAPABILITY_BRAIN_SKILL_EDITORS, ENGINE_CAPABILITY_BRAIN_SKILL_HISTORY, ENGINE_CAPABILITY_BRAIN_PAGE_ACCESS, ENGINE_CAPABILITY_BRAIN_EXPORT, ENGINE_CAPABILITY_MCP_FILE_SECRETS, ENGINE_CAPABILITY_MEMBER_INSTRUCTIONS, ENGINE_CAPABILITY_HEALTH_DATA, ENGINE_CAPABILITY_MEMORY_UPDATE, ENGINE_CAPABILITY_MESSAGE_EDIT, ENGINE_CAPABILITY_MESSAGE_PAGE, ENGINE_CAPABILITY_REMOTE_COMPUTERS, ENGINE_CAPABILITY_SCHEDULE_RENAME, ENGINE_CAPABILITY_SCRIPT_ROUTINES, ENGINE_CAPABILITY_SESSION_ARCHIVE, ENGINE_CAPABILITY_THREAD_FOLDERS, ENGINE_CAPABILITY_SIDE_QUESTION, ENGINE_CAPABILITY_HELD_TRIGGER, ENGINE_CAPABILITY_READ_ONLY_TRIGGER, ENGINE_CAPABILITY_TRIGGER_JWT, ENGINE_CAPABILITY_MESSAGES_TRIGGER, ENGINE_CAPABILITY_MESSAGE_FORK, ENGINE_CAPABILITY_MESSAGE_REACTIONS, ENGINE_CAPABILITY_IMPORT_KEEP_OFF, ENGINE_CAPABILITY_IMPORT_DROP_COMMANDS, ENGINE_CAPABILITY_IMPORT_RENAME_MENTIONS, ENGINE_CAPABILITY_VAULT, ENGINE_CAPABILITY_VAULT_INSTANCE, ENGINE_CAPABILITY_VAULT_OAUTH_CLIENT, ENGINE_CAPABILITY_VAULT_KEEP_SCHEME, ENGINE_CAPABILITY_VAULT_API, ENGINE_CAPABILITY_VAULT_FROM_AGENT_KEYS, ENGINE_CAPABILITY_VAULT_RENAME, ENGINE_CAPABILITY_SERVICE_TARGET, ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT, ENGINE_CAPABILITY_FOREMAN_TOOL_RULES, ENGINE_CAPABILITY_THREAD_NOTE, ENGINE_CAPABILITY_AZURE, ENGINE_CAPABILITY_MICROSOFT, ENGINE_CAPABILITY_TERMINAL } from '@rerun/contracts'
import type { HealthAnswer, MachineResources } from '@rerun/contracts'
import { activeAgentCount } from '../../agents/registry.js'
import { activeRunCount, sessionClaimCount } from '../../runtime/run-control.js'
import { buildCommit, processStartedAt } from '../../runtime/build-info.js'
import { detectLayout } from '../../runtime/layout.js'
import { readLastUpdate } from '../../runtime/last-update.js'
import { DATA_DIR_VERSION } from '../../datadir/migrations.js'
import { readDataVersion } from '../../datadir/version.js'
import { desktopAvailable, desktopViewerCount } from '../../desktop/session.js'
import { remoteComputersEnabled } from '../../config/env.js'
import { liveConnectionCount } from '../../remote/registry.js'
import { machineShellAvailable } from '../../terminal/machine-shell.js'
import { machineResources } from '../../runtime/resources/monitor.js'
import { sampledHoldingCommandCount } from '../../runtime/resources/background-commands.js'
import { scriptUnitsAvailable } from '../../runtime/resources/script-units.js'
import { secretsHealth } from '../../secrets/keyring.js'
import { agyRunsHere } from '../../runtime/agy-cli.js'
import { kimiRunsHere } from '../../runtime/kimi-cli.js'
import { meetBotsRunning } from '../../meetings/bot.js'

export const healthRoutes = new Hono()

// /health answers without the API key: it says what the machine has left, never whose processes hold
// it. The coworkers are named by `GET /resources`, behind the key.
function publicResources(): Omit<MachineResources, 'top'> | null {
    const sample = machineResources()
    if (!sample) return null
    const { top: _top, ...measures } = sample
    return measures
}

const layout = detectLayout().kind

healthRoutes.get('/health', c => {
    const resources = publicResources()
    return c.json({
        status: 'ok',
        activeAgents: activeAgentCount(),
        activeRuns: activeRunCount(),
        // Commands a coworker left running, which hold a restart back like a run (up to 12 h).
        backgroundCommands: sampledHoldingCommandCount(),
        // Claims and controllers should move together; a gap between them is a leaked conversation.
        claimedSessions: sessionClaimCount(),
        desktopViewers: desktopViewerCount(),
        // A coworker in a call: a restart would drop it out of the call.
        liveMeetings: meetBotsRunning(),
        remoteComputers: liveConnectionCount(),
        capabilities: [
            ENGINE_CAPABILITY_FILES_STREAM,
            ENGINE_CAPABILITY_FILES_ZIP,
            ENGINE_CAPABILITY_PUBLISHED_FILES,
            ENGINE_CAPABILITY_FOREMAN_FILES,
            ENGINE_CAPABILITY_FOREMAN_COWORKER,
            ENGINE_CAPABILITY_FOREMAN_CHECKINS,
            ENGINE_CAPABILITY_FOREMAN_CHECKINS_CLEAR,
            ENGINE_CAPABILITY_SCHEDULE_RENAME,
            ENGINE_CAPABILITY_SCRIPT_ROUTINES,
            ...(scriptUnitsAvailable() ? [ENGINE_CAPABILITY_LONG_SCRIPTS] : []),
            ENGINE_CAPABILITY_SCHEDULE_WEEKS,
            ENGINE_CAPABILITY_ARTIFACT_UPDATE,
            ENGINE_CAPABILITY_OPENCODE,
            ENGINE_CAPABILITY_CUSTOM,
            ENGINE_CAPABILITY_CUSTOM_HEADERS,
            ENGINE_CAPABILITY_OPENAI_BASE_URL,
            ENGINE_CAPABILITY_GROK,
            ENGINE_CAPABILITY_MODEL_CATALOG,
            ENGINE_CAPABILITY_AZURE,
            ENGINE_CAPABILITY_MICROSOFT,
            ...(agyRunsHere() ? [ENGINE_CAPABILITY_ANTIGRAVITY] : []),
            ...(kimiRunsHere() ? [ENGINE_CAPABILITY_KIMI] : []),
            ENGINE_CAPABILITY_VAULT,
            ENGINE_CAPABILITY_VAULT_RENAME,
            ENGINE_CAPABILITY_VAULT_INSTANCE,
            ENGINE_CAPABILITY_VAULT_OAUTH_CLIENT,
            ENGINE_CAPABILITY_VAULT_KEEP_SCHEME,
            ENGINE_CAPABILITY_VAULT_API,
            ENGINE_CAPABILITY_VAULT_FROM_AGENT_KEYS,
            ENGINE_CAPABILITY_FOREMAN_VAULT,
            ENGINE_CAPABILITY_FOREMAN_AGENT,
            ENGINE_CAPABILITY_MESSAGE_EDIT,
            ENGINE_CAPABILITY_MESSAGE_PAGE,
            ENGINE_CAPABILITY_MCP_FILE_SECRETS,
            ENGINE_CAPABILITY_MEMORY_UPDATE,
            ENGINE_CAPABILITY_BRAIN_SEARCH,
            ENGINE_CAPABILITY_SIDE_QUESTION,
            ENGINE_CAPABILITY_HELD_TRIGGER,
            ENGINE_CAPABILITY_READ_ONLY_TRIGGER,
            ENGINE_CAPABILITY_TRIGGER_JWT,
            ENGINE_CAPABILITY_MESSAGE_FORK,
            ENGINE_CAPABILITY_MESSAGE_REACTIONS,
            ENGINE_CAPABILITY_IMPORT_KEEP_OFF,
            ENGINE_CAPABILITY_IMPORT_DROP_COMMANDS,
            ENGINE_CAPABILITY_IMPORT_RENAME_MENTIONS,
            ENGINE_CAPABILITY_MEMBER_INSTRUCTIONS,
            ENGINE_CAPABILITY_HEALTH_DATA,
            ENGINE_CAPABILITY_SESSION_ARCHIVE,
            ENGINE_CAPABILITY_THREAD_FOLDERS,
            ENGINE_CAPABILITY_DEEP_EFFORT,
            ENGINE_CAPABILITY_AUTOMATION_EFFORT,
            ENGINE_CAPABILITY_BRAIN_SKILL_AUDIENCE,
            ENGINE_CAPABILITY_BRAIN_SKILL_EDITORS,
            ENGINE_CAPABILITY_BRAIN_SKILL_HISTORY,
            ENGINE_CAPABILITY_BRAIN_PAGE_ACCESS,
            ENGINE_CAPABILITY_BRAIN_EXPORT,
            ENGINE_CAPABILITY_SERVICE_TARGET,
            ENGINE_CAPABILITY_MCP_SIGN_IN_VAULT,
            ENGINE_CAPABILITY_FOREMAN_TOOL_RULES,
            ENGINE_CAPABILITY_THREAD_NOTE,
            ENGINE_CAPABILITY_BROWSER_ALLOWED_SITES,
            ENGINE_CAPABILITY_BROWSER_KEEP_CONSENT_BANNERS,
            ENGINE_CAPABILITY_BROWSER_FRESH_SESSION,
            ENGINE_CAPABILITY_APPROVER,
            ENGINE_CAPABILITY_AGENT_BACKUPS,
            ENGINE_CAPABILITY_MODEL_ROUTES,
            ENGINE_CAPABILITY_BOX_ROUTES,
            ENGINE_CAPABILITY_READ_ONLY,
            ENGINE_CAPABILITY_SKILL_WRITING,
            ENGINE_CAPABILITY_COWORKER_INTRO,
            ...(desktopAvailable() ? [ENGINE_CAPABILITY_DESKTOP, ENGINE_CAPABILITY_TAUGHT_TASKS, ENGINE_CAPABILITY_TASK_ROUTINES] : []),
            ...(machineShellAvailable() ? [ENGINE_CAPABILITY_TERMINAL] : []),
            ...(remoteComputersEnabled() ? [ENGINE_CAPABILITY_REMOTE_COMPUTERS, ENGINE_CAPABILITY_MESSAGES_TRIGGER] : []),
        ],
        commit: buildCommit(),
        startedAt: processStartedAt(),
        layout,
        lastUpdate: readLastUpdate(),
        dataVersion: readDataVersion(),
        dataVersionTarget: DATA_DIR_VERSION,
        ...(resources ? { resources } : {}),
        // Stays 200 while the credentials are sealed: the box is up, and says it waits for its key.
        secrets: secretsHealth(),
    } satisfies HealthAnswer)
})
