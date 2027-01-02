import { readAddonsAction, readMachineAddonsAction, readSlackChannelsAction, readTeamsChannelsAction } from '@/app/api/_actions/addons.actions'
import { getAgentContextAction, getAgentDetailAction, listAgentTablesAction, listAgentVariablesAction, listMemoriesAction } from '@/app/api/_actions/agent.actions'
import { getAgentBackupsSupportAction } from '@/app/api/_actions/agent-backups.actions'
import { loadAgentIdeasAction } from '@/app/api/_actions/agent-ideas.actions'
import { getAgentRoutesSupportAction } from '@/app/api/_actions/agent-routes.actions'
import { listAgentRoutinesAction, listTaskOutcomesAction, listTriggersAction, listWorkspaceRoutinesAction } from '@/app/api/_actions/agent-routines.actions'
import { listAgentSharesAction } from '@/app/api/_actions/agent-share.actions'
import { listSkillSummariesAction } from '@/app/api/_actions/agent-skills.actions'
import { getSenderRoutingAction, getTeamsSetupAction, getWhatsappChatsAction } from '@/app/api/_actions/apps.actions'
import { countBrainProposalsAction, listBrainProposalsAction, loadBrainAccessDirectoryAction, loadBrainAction, readBrainPageAction } from '@/app/api/_actions/brain.actions'
import { loadCapabilitiesAction } from '@/app/api/_actions/capabilities.actions'
import { listChangelogAction } from '@/app/api/_actions/changelog.actions'
import { getCoworkerEmailAction } from '@/app/api/_actions/coworker-email.actions'
import { listAgentConnectorsAction } from '@/app/api/_actions/custom-mcp.actions'
import { loadForemanCheckinsAction } from '@/app/api/_actions/foreman-checkins.actions'
import { listForemanConversationsAction } from '@/app/api/_actions/foreman-conversation.actions'
import { foremanCoworkerAction, foremanEngineFilesAction } from '@/app/api/_actions/foreman-file.actions'
import { getMachineDiskAlertAction, getMachineSaturationRecapAction, getWorkspaceMachineAction } from '@/app/api/_actions/machine.actions'
import { loadMemberInstructionsAction } from '@/app/api/_actions/member-instructions.actions'
import { readMobileAppNudgeAction } from '@/app/api/_actions/mobile-app-nudge.actions'
import { listPublishedAction } from '@/app/api/_actions/publish.actions'
import { computerAdminAction, listMentionComputersAction } from '@/app/api/_actions/remote-computers.actions'
import { listLinkedMacsAction, listMacChatsAction } from '@/app/api/_actions/messages-trigger.actions'
import { conversationsDeletableAction, fetchSessionActiveRun, fetchSessionRunState, listAgentThreadPlacesAction, listAgentThreadsAction, listArchivedAgentSessionsAction } from '@/app/api/_actions/session.actions'
import { listTaughtTasksAction, readTeachingAction } from '@/app/api/_actions/taught-tasks.actions'
import { listThreadFoldersAction } from '@/app/api/_actions/thread-folders.actions'
import { coworkerVaultAction, listVaultAction, vaultCatalogAction, vaultPaidAccountsAction } from '@/app/api/_actions/vault.actions'
import { listAiConnectionsAction } from '@/app/api/_actions/workspace-connection.actions'
import { listWorkspaceTablesAction } from '@/app/api/_actions/workspace-db.actions'
import { listWorkspaceFilesAction } from '@/app/api/_actions/workspace-file.actions'
import { readTeamActivities, readThreadActivities } from '@/app/api/_services/thread-activity.service'
import { BOOT_PART_ID } from '@/lib/boot/protocol'

// What the board, the Vault, the Brain and a coworker's settings read as they open, or on an interval,
// that used to be one server action each: Next runs a page's actions one after the other, so the last
// one landed seconds after the screen and a click waited behind them all. Each part is the action it
// replaces, guards included; a part about one coworker takes its id, which that action checks like any other.
const BOOT_PARTS = {
    machineDisk: () => getMachineDiskAlertAction(),
    machineSaturation: () => getMachineSaturationRecapAction(),
    machine: () => getWorkspaceMachineAction(),
    brainProposals: () => countBrainProposalsAction(),
    changelog: () => listChangelogAction(),
    mobileNudge: () => readMobileAppNudgeAction(),
    agentIdeas: () => loadAgentIdeasAction(),
    aiConnections: () => listAiConnectionsAction(),
    mentionComputers: () => listMentionComputersAction(),
    computerAdmin: (handle: string) => computerAdminAction(handle),
    linkedMacs: () => listLinkedMacsAction(),
    macChats: (computerId: string) => listMacChatsAction(computerId),
    // With the id of the conversation on screen, kept in the list however far back it is.
    foremanConversations: (shown?: string) => listForemanConversationsAction(undefined, shown),
    foremanFiles: () => foremanEngineFilesAction(),
    foremanCoworker: () => foremanCoworkerAction(),
    sessionActiveRun: (sessionId: string) => fetchSessionActiveRun(sessionId),
    sessionRunState: (sessionId: string) => fetchSessionRunState(sessionId),
    conversationsDeletable: () => conversationsDeletableAction(),
    agentThreads: (agentId: string) => listAgentThreadsAction(agentId),
    agentActivity: (agentId: string) => readThreadActivities(agentId),
    teamActivity: () => readTeamActivities(),
    agentArchived: (agentId: string) => listArchivedAgentSessionsAction(agentId),
    threadFolders: (agentId: string) => listThreadFoldersAction(agentId),
    threadPlaces: (agentId: string) => listAgentThreadPlacesAction(agentId),
    agentSkills: (agentId: string) => listSkillSummariesAction(agentId),
    taughtTasks: (agentId: string) => listTaughtTasksAction(agentId),
    teaching: (agentId: string) => readTeachingAction(agentId),
    agentContext: (agentId: string) => getAgentContextAction(agentId),
    agentConnectors: (agentId: string) => listAgentConnectorsAction(agentId),
    agentDetail: (agentId: string) => getAgentDetailAction(agentId),
    agentCapabilities: (agentId: string) => loadCapabilitiesAction(agentId),
    agentVariables: (agentId: string) => listAgentVariablesAction(agentId),
    agentRoutesSupport: (agentId: string) => getAgentRoutesSupportAction(agentId),
    agentBackupsSupport: (agentId: string) => getAgentBackupsSupportAction(agentId),
    agentEmail: (agentId: string) => getCoworkerEmailAction(agentId),
    agentRoutines: (agentId: string) => listAgentRoutinesAction(agentId),
    agentOutcomes: (agentId: string) => listTaskOutcomesAction(agentId),
    agentTriggers: (agentId: string) => listTriggersAction(agentId),
    agentMemories: (agentId: string) => listMemoriesAction(agentId),
    agentTables: (agentId: string) => listAgentTablesAction(agentId),
    agentPublished: (agentId: string) => listPublishedAction(agentId),
    agentVault: (agentId: string) => coworkerVaultAction(agentId),
    workspaceRoutines: () => listWorkspaceRoutinesAction(),
    foremanCheckins: () => loadForemanCheckinsAction(),
    agentShares: () => listAgentSharesAction(),
    addons: () => readAddonsAction(),
    machineAddons: () => readMachineAddonsAction(),
    slackChannels: () => readSlackChannelsAction(),
    teamsChannels: () => readTeamsChannelsAction(),
    teamsSetup: () => getTeamsSetupAction(),
    whatsappRouting: (connectionId: string) => getSenderRoutingAction(connectionId),
    whatsappChats: (connectionId: string) => getWhatsappChatsAction(connectionId),
    memberInstructions: () => loadMemberInstructionsAction(),
    vaultListing: () => listVaultAction(),
    vaultPaidAccounts: () => vaultPaidAccountsAction(),
    vaultCatalog: () => vaultCatalogAction(),
    brainOverview: () => loadBrainAction(),
    brainPage: (slug: string) => readBrainPageAction(slug),
    brainProposalList: () => listBrainProposalsAction(),
    brainAccess: () => loadBrainAccessDirectoryAction(),
    sharedTables: () => listWorkspaceTablesAction(),
    // The top of the shared folder: a folder inside it has a path, which a part cannot name.
    sharedFiles: () => listWorkspaceFilesAction(),
} satisfies Record<string, (() => Promise<unknown>) | ((id: string) => Promise<unknown>) | ((id?: string) => Promise<unknown>)>

type BootPartName = keyof typeof BOOT_PARTS

export type BootParts = { [K in BootPartName]: Awaited<ReturnType<(typeof BOOT_PARTS)[K]>> }

type PartArgs<K extends BootPartName> = Parameters<(typeof BOOT_PARTS)[K]>

// The parts that may name a coworker, a conversation or a page, and the ones read without one.
export type BootIdPart = { [K in BootPartName]: PartArgs<K> extends [string?] ? (PartArgs<K> extends [] ? never : K) : never }[BootPartName]
export type BootPlainPart = { [K in BootPartName]: [] extends PartArgs<K> ? K : never }[BootPartName]

const OPTIONAL_ID: ReadonlySet<BootPartName> = new Set(['foremanConversations'])

export type BootRequest = { name: BootPartName; id: string | null; key: string }

// `name` or `name:id`, as the browser asks for it.
export function parseBootPart(key: string): BootRequest | null {
    const [name, id = null, ...rest] = key.split(':')
    if (rest.length > 0 || !Object.hasOwn(BOOT_PARTS, name)) return null
    const part = name as BootPartName
    if (id !== null && !BOOT_PART_ID.test(id)) return null
    // A parameter declared optional still counts in `length` once compiled.
    const takesId = BOOT_PARTS[part].length === 1
    const needsId = takesId && !OPTIONAL_ID.has(part)
    if ((needsId && id === null) || (!takesId && id !== null)) return null
    return { name: part, id, key }
}

export function readPart({ name, id }: BootRequest): Promise<unknown> {
    const read = BOOT_PARTS[name] as (id?: string) => Promise<unknown>
    return read(id ?? undefined)
}

// One line per part, sent as soon as it is read: a part waiting on the machine does not hold the others.
export type BootLine = { key: string; data: unknown } | { key: string; error: string }
