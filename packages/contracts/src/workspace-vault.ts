import { z } from 'zod'

import { driveFolderPickSchema } from './drive-folders.js'
import { paidAppSlugSchema } from './paid-app.js'
import { authMethodSummarySchema } from './service.js'
import { API_METHODS, isApiBaseUrl, VAULT_ACCOUNT_LABEL_MAX, VAULT_ITEM_ID_RE, vaultEnvKeySchema, vaultItemKindSchema } from './vault.js'

// The workspace's Vault as the phone's "Vault and connectors" reads it: every entry, who may use it,
// and the catalog to add an app from. Never a secret, never a token: names, labels and states only.

// `toConnect`: added but never signed in or keyed (an app picked at the onboarding, a form left
// half-way). `signedOut`: it worked, and its sign-in was lost: the only state "To fix" lists.
export const vaultEntryStateSchema = z.enum(['connected', 'toConnect', 'signedOut'])
export type VaultEntryState = z.infer<typeof vaultEntryStateSchema>

export const workspaceVaultEntrySchema = z.object({
    id: z.string(),
    kind: vaultItemKindSchema,
    slug: z.string().nullable(),
    name: z.string(),
    // The account signed in (`theo@rerun.build`), as the person renamed it if they did.
    account: z.string().nullable(),
    icon: z.string().nullable(),
    state: vaultEntryStateSchema,
    // Signed in through the browser (the phone can sign it in again), rather than with a key.
    signsIn: z.boolean(),
    sharedWithAll: z.boolean(),
    // The hub's ids of the coworkers it is attached to, the ones this member sees.
    coworkerIds: z.array(z.string()),
    hiddenCoworkers: z.number().int().nonnegative(),
    canChange: z.boolean(),
    // A server's host or a secret's variable, for the entries that are not catalog apps.
    detail: z.string().nullable(),
    // A secret that opens an API the coworkers call without a shell (`detail` is then its host). Absent
    // on any other entry.
    api: z.boolean().optional(),
    // The account a coworker made on a site (`account` is then its email). Absent on any other entry.
    login: z.object({ site: z.string() }).optional(),
    // An app that asks before what a coworker posts or sends through it (X): whether it still does. Absent
    // on an app without the setting.
    askBeforeWriting: z.boolean().optional(),
    // A Google Drive account: the folders its coworkers are held to, null for the whole Drive. Absent on
    // any other app.
    driveFolders: z.array(driveFolderPickSchema).nullable().optional(),
    // A secret: the names of its variables, each of which may get a new value. Absent on any other entry.
    variables: z.array(z.string()).optional(),
})
export type WorkspaceVaultEntry = z.infer<typeof workspaceVaultEntrySchema>

export const workspaceVaultCoworkerSchema = z.object({
    id: z.string(),
    name: z.string(),
    kind: z.enum(['foreman', 'coworker']),
    boxId: z.string().nullable(),
    canManage: z.boolean(),
})
export type WorkspaceVaultCoworker = z.infer<typeof workspaceVaultCoworkerSchema>

export const workspaceVaultSchema = z.object({
    entries: z.array(workspaceVaultEntrySchema),
    coworkers: z.array(workspaceVaultCoworkerSchema),
    boxes: z.array(z.object({ id: z.string(), name: z.string() })),
    canAdd: z.boolean(),
    isAdmin: z.boolean(),
    // The box keeps the name given to an account (RER-1666): the phone offers to name the one it connects.
    canRename: z.boolean().optional(),
})
export type WorkspaceVault = z.infer<typeof workspaceVaultSchema>

export const vaultUsagePriceSchema = z.object({ operation: z.string(), billedMicros: z.number().int().nonnegative() })
export type VaultUsagePriceView = z.infer<typeof vaultUsagePriceSchema>

// An app of the catalog as the Vault offers it, with its sign-in methods (a key app's form is drawn
// from them) and the sentences of its "Connect" sheet in the caller's language.
export const vaultCatalogAppSchema = z.object({
    slug: z.string(),
    name: z.string(),
    category: z.string(),
    summary: z.string(),
    can: z.string(),
    icon: z.string().nullable(),
    featuredRank: z.number().int().nullable(),
    multiInstance: z.boolean(),
    thirdParty: z.boolean(),
    authMethods: z.array(authMethodSummarySchema),
    // A paid app (LinkedIn Pro, WhatsApp Pro, Slack), connected on its own screen rather than with
    // the methods above. Only the builds that connect paid apps get one in the catalog.
    paidApp: paidAppSlugSchema.optional(),
    // An app Rerun pays per call (X): what one unit of it (`post`) takes off the Rerun credit.
    usagePrice: vaultUsagePriceSchema.optional(),
    // Only Rerun's team turns this app on, and it has not for this workspace: contact the support.
    needsTeamActivation: z.boolean().optional(),
})
export type VaultCatalogAppView = z.infer<typeof vaultCatalogAppSchema>

const vaultItemIdSchema = z.string().regex(VAULT_ITEM_ID_RE)

export const addVaultServiceInputSchema = z.object({
    values: z.record(z.string(), z.string()).optional(),
    authMethodId: z.string().optional(),
    agentIds: z.array(z.string()).optional(),
})

export const setVaultEntryApprovalInputSchema = z.object({ askBeforeWriting: z.boolean() })

// The name a person gives the account of an app, shown over the one its sign-in reported.
export const renameVaultEntryInputSchema = z.object({ name: z.string().trim().min(1).max(VAULT_ACCOUNT_LABEL_MAX) })

export const configureVaultEntryInputSchema = z.object({
    values: z.record(z.string(), z.string()),
    authMethodId: z.string().optional(),
})

// A server of one's own, outside the catalog: its address, and the headers that carry its key, kept in
// the entry's secrets. One without a key of its own is offered the browser sign-in.
export const addVaultMcpInputSchema = z.object({
    name: z.string().trim().min(1).max(80),
    url: z.string().trim().max(2000).regex(/^https?:\/\//i),
    headers: z.array(z.object({ name: z.string().trim().min(1).max(100), value: z.string().min(1).max(4000) })).max(10).optional(),
    agentIds: z.array(z.string()).optional(),
})
export type AddVaultMcpInputView = z.infer<typeof addVaultMcpInputSchema>

// A key of a service outside the catalog: one variable the coworkers read in their shell.
export const addVaultSecretInputSchema = z.object({
    name: z.string().trim().min(1).max(80),
    key: z.string().trim().min(1).max(120).regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
    value: z.string().min(1).max(10_000),
    agentIds: z.array(z.string()).optional(),
})
export type AddVaultSecretInputView = z.infer<typeof addVaultSecretInputSchema>

// An API the coworkers call without a shell: its address, the methods allowed under it, and the
// credentials the box adds to each request, kept in the entry's secrets.
// Basic takes a username or a password alone: many APIs read a key as the username with no password.
const credential = z.string().min(1).max(4000)
const basicAuthSchema = z
    .object({ mode: z.literal('basic'), username: z.string().max(4000), password: z.string().max(4000) })
    .refine(auth => auth.username !== '' || auth.password !== '', 'a username or a password')
export const addVaultApiInputSchema = z.object({
    name: z.string().trim().min(1).max(80),
    baseUrl: z.string().trim().max(2000).refine(isApiBaseUrl, 'an https:// address without credentials, query or fragment'),
    methods: z.array(z.enum(API_METHODS)).min(1),
    auth: z.discriminatedUnion('mode', [z.object({ mode: z.literal('none') }), basicAuthSchema, z.object({ mode: z.literal('bearer'), token: credential })]),
    agentIds: z.array(z.string()).optional(),
})
export type AddVaultApiInputView = z.infer<typeof addVaultApiInputSchema>

// New values for variables a secret already holds: its name, its variables and the coworkers it is lent to stay.
export const replaceVaultValuesInputSchema = z.object({
    values: z.record(vaultEnvKeySchema, z.string().min(1).max(10_000)).refine(values => Object.keys(values).length > 0, 'at least one value'),
})
export type ReplaceVaultValuesInput = z.infer<typeof replaceVaultValuesInputSchema>

// What adding (or keying) an app left: ready, a form still to fill, or a sign-in to run.
export const vaultAddResultSchema = z.object({
    status: z.enum(['installed', 'needs_config', 'needs_auth']),
    itemId: vaultItemIdSchema,
    account: z.string().nullable(),
})
export type VaultAddResultView = z.infer<typeof vaultAddResultSchema>

// Every coworker (the ones added later too), or some of them switched on or off.
export const setVaultEntryAccessInputSchema = z.union([z.object({ everyone: z.boolean() }), z.object({ agentIds: z.array(z.string()).min(1), on: z.boolean() })])
export type SetVaultEntryAccessInput = z.infer<typeof setVaultEntryAccessInputSchema>
