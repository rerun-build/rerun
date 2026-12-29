import { z } from 'zod'
import { setVaultDriveScopeInputSchema, vaultDriveFoldersQuerySchema, vaultDriveFoldersSchema } from './drive-folders.js'
import { hubEndpoint } from './hub-endpoint.js'
import { connectTargetSchema, signInClaimSchema } from './service.js'
import { addVaultApiInputSchema, addVaultMcpInputSchema, addVaultSecretInputSchema, addVaultServiceInputSchema, configureVaultEntryInputSchema, renameVaultEntryInputSchema, replaceVaultValuesInputSchema, setVaultEntryAccessInputSchema, setVaultEntryApprovalInputSchema, vaultAddResultSchema, vaultCatalogAppSchema, workspaceVaultSchema } from './workspace-vault.js'

// The entries of `mobileApi` for the workspace's Vault, spread there in place: same rules as the registry.
export const workspaceVaultEndpoints = {
    // The workspace's Vault ("Vault and connectors"): its entries, the catalog to add from, an entry
    // signed in, keyed, given new values, shared or removed.
    listVault: hubEndpoint({ method: 'GET', path: '/api/v1/vault', response: workspaceVaultSchema }),
    browseVaultCatalog: hubEndpoint({ method: 'GET', path: '/api/v1/vault/catalog', response: z.array(vaultCatalogAppSchema) }),
    addVaultService: hubEndpoint({ method: 'POST', path: '/api/v1/vault/services/{slug}', body: addVaultServiceInputSchema, response: vaultAddResultSchema }),
    configureVaultEntry: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/configure', body: configureVaultEntryInputSchema, response: vaultAddResultSchema }),
    replaceVaultValues: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/values', body: replaceVaultValuesInputSchema, response: 'none' }),
    connectVaultEntry: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/connect', response: connectTargetSchema }),
    claimVaultSignIn: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/authorized', body: signInClaimSchema, response: 'none' }),
    setVaultEntryAccess: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/coworkers', body: setVaultEntryAccessInputSchema, response: 'none' }),
    // "Ask before posting" on an entry of the Vault that has an MCP server.
    setVaultEntryApproval: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/approval', body: setVaultEntryApprovalInputSchema, response: 'none' }),
    // The name a newly connected account is given, as the web's "Name this account" does (RER-1666).
    renameVaultEntry: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/name', body: renameVaultEntryInputSchema, response: 'none' }),
    // The folders a Google Drive account is held to (RER-1616): browsing its Drive to choose them, and the choice.
    listVaultDriveFolders: hubEndpoint({ method: 'GET', path: '/api/v1/vault/{id}/drive/folders', query: vaultDriveFoldersQuerySchema, response: vaultDriveFoldersSchema }),
    setVaultDriveScope: hubEndpoint({ method: 'POST', path: '/api/v1/vault/{id}/drive/scope', body: setVaultDriveScopeInputSchema, response: 'none' }),
    deleteVaultEntry: hubEndpoint({ method: 'DELETE', path: '/api/v1/vault/{id}', response: 'none' }),
    // A server of one's own and a key of a service outside the catalog, as the web's "Other" adds them.
    addVaultMcpServer: hubEndpoint({ method: 'POST', path: '/api/v1/vault/mcp', body: addVaultMcpInputSchema, response: vaultAddResultSchema }),
    addVaultSecret: hubEndpoint({ method: 'POST', path: '/api/v1/vault/secrets', body: addVaultSecretInputSchema, response: vaultAddResultSchema }),
    addVaultApi: hubEndpoint({ method: 'POST', path: '/api/v1/vault/apis', body: addVaultApiInputSchema, response: vaultAddResultSchema }),
}
