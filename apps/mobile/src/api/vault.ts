import { mobileApi, type AddVaultApiInputView, type AddVaultMcpInputView, type DriveFolderScope, type VaultDriveFolders, type AddVaultSecretInputView, type ConnectTarget, type CoworkerVaultAccounts, type SetVaultEntryAccessInput, type VaultAddResultView, type VaultCatalogAppView, type WorkspaceVault } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function readVaultAccounts(caller: Caller, agentId: string): Promise<CoworkerVaultAccounts> {
    return hub(mobileApi.listVaultAccounts, { ...caller, params: { id: agentId } })
}

export async function lendVaultAccount(caller: Caller, agentId: string, itemId: string): Promise<void> {
    await hub(mobileApi.lendVaultAccount, { ...caller, params: { id: agentId }, body: { itemId } })
}

// The workspace's Vault ("Vault and connectors").
export async function readWorkspaceVault(caller: Caller): Promise<WorkspaceVault> {
    return hub(mobileApi.listVault, caller)
}

export async function readVaultCatalog(caller: Caller): Promise<VaultCatalogAppView[]> {
    return hub(mobileApi.browseVaultCatalog, caller)
}

export async function addToVault(caller: Caller, slug: string, input: { values?: Record<string, string>; authMethodId?: string; agentIds?: string[] } = {}): Promise<VaultAddResultView> {
    return hub(mobileApi.addVaultService, { ...caller, params: { slug }, body: input })
}

export async function keyVaultEntry(caller: Caller, itemId: string, values: Record<string, string>, authMethodId?: string): Promise<VaultAddResultView> {
    return hub(mobileApi.configureVaultEntry, { ...caller, params: { id: itemId }, body: { values, authMethodId } })
}

// New values for the variables of a secret: its name and the coworkers holding it stay.
export async function replaceVaultValues(caller: Caller, itemId: string, values: Record<string, string>): Promise<void> {
    await hub(mobileApi.replaceVaultValues, { ...caller, params: { id: itemId }, body: { values } })
}

export async function connectVaultEntry(caller: Caller, itemId: string): Promise<ConnectTarget> {
    return hub(mobileApi.connectVaultEntry, { ...caller, params: { id: itemId } })
}

export async function claimVaultSignIn(caller: Caller, itemId: string, claim: string): Promise<void> {
    await hub(mobileApi.claimVaultSignIn, { ...caller, params: { id: itemId }, body: { claim } })
}

export async function setVaultEntryAccess(caller: Caller, itemId: string, access: SetVaultEntryAccessInput): Promise<void> {
    await hub(mobileApi.setVaultEntryAccess, { ...caller, params: { id: itemId }, body: access })
}

// The name a person gives the account of an app, shown over the one its sign-in reported.
export async function renameVaultEntry(caller: Caller, itemId: string, name: string): Promise<void> {
    await hub(mobileApi.renameVaultEntry, { ...caller, params: { id: itemId }, body: { name } })
}

export async function removeVaultEntry(caller: Caller, itemId: string): Promise<void> {
    await hub(mobileApi.deleteVaultEntry, { ...caller, params: { id: itemId } })
}

// A server of one's own and a key of a service outside the catalog, as the web's "Other" adds them.
export async function addOwnMcpServer(caller: Caller, input: AddVaultMcpInputView): Promise<VaultAddResultView> {
    return hub(mobileApi.addVaultMcpServer, { ...caller, body: input })
}

export async function addOwnKey(caller: Caller, input: AddVaultSecretInputView): Promise<VaultAddResultView> {
    return hub(mobileApi.addVaultSecret, { ...caller, body: input })
}

export async function addOwnApi(caller: Caller, input: AddVaultApiInputView): Promise<VaultAddResultView> {
    return hub(mobileApi.addVaultApi, { ...caller, body: input })
}

// "Ask before posting" on an entry of the Vault that has an MCP server.
export async function setVaultEntryApproval(caller: Caller, itemId: string, askBeforeWriting: boolean): Promise<void> {
    await hub(mobileApi.setVaultEntryApproval, { ...caller, params: { id: itemId }, body: { askBeforeWriting } })
}

// The folders a Google Drive account is held to: its Drive read to choose them, and the choice.
export async function readDriveFolders(caller: Caller, itemId: string, query: { parent?: string; q?: string }): Promise<VaultDriveFolders> {
    return hub(mobileApi.listVaultDriveFolders, { ...caller, params: { id: itemId }, query })
}

export async function setVaultDriveScope(caller: Caller, itemId: string, folders: DriveFolderScope): Promise<void> {
    await hub(mobileApi.setVaultDriveScope, { ...caller, params: { id: itemId }, body: { folders } })
}
