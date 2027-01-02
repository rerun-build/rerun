// The hub's client of a workspace's engine, one file per domain under ./client. Callers import from
// here. This module is bundled for the browser too: nothing under ./client may import a server-only
// module, not even dynamically.

export { EngineRequestError, EngineUnreachableError, EngineUploadError, engineErrorBody, engineRefusal } from './client/errors'
export { request } from './client/http'

export {
    forgetEngineCapabilities,
    requireEngineCapabilities,
    supportsAutomationEffort,
    supportsBrainSearch,
    supportsBrainPageAccess,
    supportsBrainExport,
    supportsBrainSkillAudience,
    supportsBrainSkillEditors,
    supportsBrainSkillHistory,
    supportsBrowserAllowedSites,
    supportsBrowserFreshSession,
    supportsBrowserKeepConsentBanners,
    supportsApprover,
    supportsAgentBackups,
    supportsModelRoutes,
    supportsBoxRoutes,
    supportsModelCatalog,
    supportsReadOnly,
    supportsSkillWriting,
    supportsCoworkerIntro,
    supportsCustomHeaders,
    supportsCustomProvider,
    supportsDesktop,
    supportsTerminal,
    supportsTaughtTasks,
    supportsTaskRoutines,
    supportsFolderZip,
    supportsPublishedFiles,
    supportsForemanAgent,
    supportsForemanCheckins,
    supportsForemanCheckinsClear,
    supportsForemanCoworker,
    supportsForemanFiles,
    supportsForemanToolRules,
    supportsThreadNote,
    supportsForemanVault,
    supportsGrok,
    supportsAntigravity,
    supportsKimi,
    supportsAzure,
    supportsMicrosoft,
    supportsHeldTrigger,
    supportsTriggerJwt,
    supportsMessagesTrigger,
    supportsReadOnlyTrigger,
    supportsImportKeepOff,
    supportsImportDropCommands,
    supportsImportRenameMentions,
    supportsMcpFileSecrets,
    supportsMcpSignInVault,
    supportsMemberInstructions,
    supportsHealthData,
    supportsMemoryUpdate,
    supportsMessageEdit,
    supportsMessageFork,
    supportsMessagePaging,
    supportsMessageReactions,
    supportsOpencode,
    supportsOpenaiBaseUrl,
    supportsRemoteComputers,
    supportsScheduleRename,
    supportsScheduleWeeks,
    supportsScriptRoutines,
    supportsLongScripts,
    supportsServiceTarget,
    supportsSessionArchive,
    supportsThreadFolders,
    supportsSideQuestion,
    supportsStreamedUploads,
    supportsVault,
    supportsVaultApi,
    supportsVaultInstance,
    supportsVaultOAuthClient,
    supportsVaultKeepScheme,
    supportsVaultFromAgentKeys,
    supportsVaultRename,
} from './client/capabilities'

export { getEngineDoctor, getEngineHealth, getMachineResources, requestEngineUpdate } from './client/health'
export type { EngineUpdateArtifact } from './client/health'
export { clearMachineStorage, getMachineStorage } from './client/storage'

export {
    cancelAntigravitySignIn,
    cancelKimiSignIn,
    cancelMicrosoftSignIn,
    createConnection,
    deleteConnection,
    getConnectionUsage,
    listConnections,
    patchConnection,
    pollKimiSignIn,
    probeCustomEndpoint,
    readMicrosoftSignIn,
    retireModels,
    setBoxBackups,
    setBoxDefault,
    setBoxRoutes,
    setSpaceRoutes,
    startAntigravitySignIn,
    startKimiSignIn,
    startMicrosoftSignIn,
    submitAntigravitySignInCode,
    updateConnectionKeys,
    type AntigravitySignInSession,
    type KimiSignInPollAnswer,
    type KimiSignInSession,
    type MicrosoftSignInSession,
} from './client/connections'

export {
    activateAgentAutomations,
    createAgent,
    deleteAgent,
    deleteMcpToken,
    duplicateAgent,
    fetchAgentArchive,
    getAgent,
    getAgentKeys,
    getMcpServerStatuses,
    importAgentArchive,
    listAgentTools,
    patchAgent,
    patchMcpServers,
    planAgentArchive,
    putMcpToken,
    updateAgentKeys,
} from './client/agents'
export type { AgentRename, McpTokenBundle } from './client/agents'

export {
    agentDataBase,
    createRowFile,
    deleteDbTableRows,
    deleteRowFile,
    deleteTableView,
    dropDbTable,
    executeDb,
    exportDbTable,
    insertDbTableRow,
    listDbTables,
    listRowFiles,
    listTableViews,
    purgeDbTable,
    queryDb,
    readDbTableGroups,
    readDbTableRows,
    readTableSources,
    saveTableView,
    setTableViewWidth,
    SPACE_DATA_BASE,
    updateDbTableRow,
    updateRowFile,
} from './client/db'
export type { ExportDbTableParams, ReadDbTableGroupsParams, ReadDbTableRowsParams } from './client/db'

export { agentFilesBase, agentPublishedBase, copyPublishedVersion, deleteFile, fetchEngineBytes, fetchFolderZip, fetchRawFile, listFiles, makeDir, moveFile, readFileText, searchWorkspace, SHARED_FILES_BASE, uploadFile, uploadFileStream, writeFileText } from './client/files'
export type { StreamUploadInput } from './client/files'

export { askSideQuestion, chat, deleteSession, deleteSessionMessage, forkSessionMessage, getSession, getSessionMessagePage, getSessionMessages, listSessions, reconnectRun, setSessionArchived, setSessionMessageReaction } from './client/sessions'
export type { SideQuestionResult } from './client/sessions'

export { createThreadFolder, deleteThreadFolder, fileConversation, listThreadFolders, renameThreadFolder } from './client/thread-folders'

export { clearMemories, createMemory, deleteMemory, listMemories, recallMemories, updateMemory } from './client/memories'

export { forgetHealthData, readHealthSharing, sendHealthDays, setHealthSharing } from './client/health-data'
export { clearForemanCheckins, getForemanCheckins, readMemberInstructions, runForemanCheckin, saveMemberInstructions } from './client/foreman'

export { finishTakeover, openDesktopApp, startDesktop, startTakeover } from './client/desktop'
export { deleteTaughtTask, discardTeaching, listTaughtTasks, readTaughtRun, readTaughtTask, readTeaching, runTaughtTask, saveTaughtTask, startTeaching, stopTeaching } from './client/taught-tasks'

export { createSkill, decideSkillProposal, deleteSkill, fetchSkillArchive, getSkill, importSkill, listSkillProposals, listSkills, listSkillSummaries, skillFilesBase, updateSkill } from './client/skills'
export type { ImportSkillOptions } from './client/skills'

export { createSchedule, deleteSchedule, getSchedule, listSchedules, runScheduleNow, updateSchedule } from './client/schedules'
export type { ScheduleCreateParams, ScheduleUpdateParams } from './client/schedules'

export { getMeeting, leaveMeeting, retryMeeting } from './client/meetings'

export { createTrigger, deleteTrigger, fireTrigger, getTrigger, listTriggers, rotateTriggerToken, runHeldMessage, updateTrigger } from './client/triggers'
export type { TriggerCreateParams, TriggerFireOutcome, TriggerFirePayload, TriggerUpdateParams } from './client/triggers'

export { cancelRun, cancelSubRun, getAgentStats, getAgentUsage, getRun, getRunSteps, getRunTools, listAuditEvents, listLiveRuns, listRuns, listUsageRuns, readEngineRewind, recordAuditEvent } from './client/runs'
export type { RunFilter } from './client/runs'

export {
    confirmBrainSections,
    countBrainProposals,
    createBrainSkill,
    decideBrainProposal,
    deleteBrainPage,
    deleteBrainSkill,
    fetchBrainExport,
    listBrainFileMeta,
    listBrainPages,
    listBrainProposals,
    listBrainSkillRevisions,
    listBrainSkills,
    readBrainPage,
    readBrainRevision,
    readBrainSkill,
    readBrainSkillRevision,
    revertBrainPage,
    revertBrainSkill,
    searchBrain,
    seedBrain,
    setBrainAgentBoxes,
    setBrainFileMeta,
    setBrainPageAccess,
    setBrainPageMeta,
    setBrainSkillAudience,
    setBrainSkillEditors,
    setBrainSkillJoinLock,
    shareSkillToBrain,
    updateBrainSkill,
    writeBrainPage,
} from './client/brain'
export type { BrainPageDetail } from './client/brain'
