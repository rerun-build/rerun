import { mobileApi, type HubEndpoint } from '@rerun/contracts'

import type { FeatureNeed } from '@/lib/workspace/feature-tools'

type MobileCall = keyof typeof mobileApi

const connectApps: FeatureNeed = { feature: 'connectApps' }
const aiProviders: FeatureNeed = { feature: 'aiProviders' }
const brain: FeatureNeed = { feature: 'brain' }

// What a call of the mobile app needs of the features the organization running the workspace leaves
// its client. The app shows what the hub answers: a closed feature is a 403 it already handles.
const CALL_NEEDS: Partial<Record<MobileCall, FeatureNeed>> = {
    createAgent: { feature: 'createCoworkers' },
    planCoworkerCopy: { feature: 'shareLinks' },
    createCoworkerCopyLink: { feature: 'shareLinks' },
    checkCoworkerAddress: { feature: 'createCoworkers' },
    createBox: { feature: 'createCoworkers' },
    deleteAgent: { feature: 'createCoworkers' },
    listAgentFiles: { feature: 'computer' },
    openDesktop: { feature: 'computer' },
    startTakeover: { feature: 'computer' },
    finishTakeover: { feature: 'computer' },
    listAgentServices: connectApps,
    getService: connectApps,
    installService: connectApps,
    connectService: connectApps,
    claimServiceSignIn: connectApps,
    resolveServices: connectApps,
    listAgentMcpServers: connectApps,
    getMcpServer: connectApps,
    removeMcpServer: connectApps,
    connectMcpServer: connectApps,
    claimMcpSignIn: connectApps,
    // The other calls on a coworker's routines hold scheduled tasks and triggers, each closed on its own
    // (Routines, Incoming webhooks): their service decides by kind. Running one now runs a scheduled task.
    runAgentRoutine: { feature: 'routines' },
    listAgentSkills: { coworkerConfig: 'view' },
    getAgentKeys: { coworkerConfig: 'view' },
    updateAgentKeys: { coworkerConfig: 'edit' },
    setAgentModel: { feature: 'modelPicker' },
    setWorkspaceDefaultModel: { feature: 'modelPicker' },
    listVaultAccounts: { feature: 'vault' },
    lendVaultAccount: { feature: 'vault' },
    listVault: { feature: 'vault' },
    browseVaultCatalog: { feature: 'vault' },
    addVaultService: { feature: 'vault' },
    configureVaultEntry: { feature: 'vault' },
    connectVaultEntry: { feature: 'vault' },
    claimVaultSignIn: { feature: 'vault' },
    setVaultEntryAccess: { feature: 'vault' },
    deleteVaultEntry: { feature: 'vault' },
    addVaultMcpServer: { feature: 'vault' },
    addVaultSecret: { feature: 'vault' },
    getPaidApp: connectApps,
    connectPaidAppAccount: connectApps,
    disconnectPaidAppAccount: connectApps,
    checkPaidAppSignIn: connectApps,
    cancelPaidAppSignIn: connectApps,
    resendPaidAppCode: connectApps,
    getWhatsappRouting: connectApps,
    setWhatsappUnlisted: connectApps,
    addWhatsappSender: connectApps,
    setWhatsappSenderAgent: connectApps,
    removeWhatsappSender: connectApps,
    connectSlackWorkspace: connectApps,
    addCoworkerToSlack: connectApps,
    lendPaidAppAccount: connectApps,
    takeBackPaidAppAccount: connectApps,
    getPublishedLink: { feature: 'publish' },
    makePublishedLinkPublic: { feature: 'publish' },
    dismissPublishedAccessRequest: { feature: 'publish' },
    revertBrainPage: brain,
    getBrain: brain,
    seedBrain: brain,
    getBrainPage: brain,
    saveBrainPage: brain,
    deleteBrainPage: brain,
    setBrainPageMeta: brain,
    setBrainPageAccess: brain,
    getBrainAccessDirectory: brain,
    confirmBrainSections: brain,
    getBrainRevision: brain,
    listBrainProposals: brain,
    decideBrainProposal: brain,
    listBrainPublished: brain,
    listBrainSkills: brain,
    createBrainSkill: brain,
    updateBrainSkill: brain,
    deleteBrainSkill: brain,
    setBrainSkillAudience: brain,
    listShareableSkills: brain,
    shareSkillToBrain: brain,
    listSharedFiles: brain,
    listSharedTables: brain,
    readSharedTable: brain,
    createAiConnection: aiProviders,
    updateAiConnection: aiProviders,
    deleteAiConnection: aiProviders,
    replaceAiConnectionKey: aiProviders,
    getAiConnectionUsage: aiProviders,
    startClaudeSignIn: aiProviders,
    finishClaudeSignIn: aiProviders,
    startCodexSignIn: aiProviders,
    pollCodexSignIn: aiProviders,
    startGrokSignIn: aiProviders,
    pollGrokSignIn: aiProviders,
    startAntigravitySignIn: aiProviders,
    finishAntigravitySignIn: aiProviders,
    startKimiSignIn: aiProviders,
    pollKimiSignIn: aiProviders,
}

const NEEDS_BY_ENDPOINT = new Map<HubEndpoint, FeatureNeed>(Object.entries(CALL_NEEDS).map(([call, need]) => [mobileApi[call as MobileCall] as HubEndpoint, need]))

export function featureNeedsOf(endpoint: HubEndpoint | undefined): FeatureNeed[] {
    const need = endpoint && NEEDS_BY_ENDPOINT.get(endpoint)
    return need ? [need] : []
}
