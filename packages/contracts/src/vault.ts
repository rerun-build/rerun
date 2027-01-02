import { z } from 'zod'
import { MCP_TOOLS_KEPT, mcpServerNameSchema, mcpServerSchema, mcpToolSummarySchema, strictMcpServerSchema } from './agent.js'
import type { DriveFolderScope } from './drive-folders.js'
import { isMcpPlaceholder } from './mcp-placeholder.js'
import { tokenAuthMethodSchema } from './mcp-oauth-client.js'
import { SERVICE_INSTANCE_ID_RE } from './service.js'

// The workspace's Vault: an account signed in once (or a key typed once) on the box, then attached
// to the coworkers that use it. The secret half of an item (its `.env` and its OAuth tokens) never
// leaves the box: nothing below carries a value, only the names of what is stored.

export const vaultItemKindSchema = z.enum(['service', 'mcp', 'secret'])

export const vaultItemStatusSchema = z.enum(['active', 'needs_config', 'needs_auth'])
export type VaultItemStatus = z.infer<typeof vaultItemStatusSchema>

export const VAULT_ITEM_ID_RE = /^[A-Za-z0-9_-]{1,64}$/

// The variable a free secret is read under, in a shell and in a `${VAR}` alike.
export const VAULT_ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
export const vaultEnvKeySchema = z.string().regex(VAULT_ENV_KEY_RE, 'must start with a letter or an underscore, then letters, digits or underscores')

// A connector skill, owned by the item and written into the folder of every coworker it is attached
// to: the instructions that tell the model how to use the app's tools.
export const vaultSkillSchema = z.object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    name: z.string().min(1),
    description: z.string().default(''),
    body: z.string().min(1),
})
export type VaultSkill = z.infer<typeof vaultSkillSchema>

// The sign-in an item waits on or was made with, the same four flows a coworker's own connector
// records. Only names and labels: the token itself is under `tokens/`, or at Composio.
// A server that grants little at first answers a call needing more with 403 insufficient_scope (MCP
// step-up authorization): `extraScopes` are asked again at every sign-in, `missingScopes` wait for one.
// `client`: the OAuth app the person registered at the provider, for a server that registers none on
// its own. Its secret stays in the item's `.env`, under `secretVar`; a public client has none.
export const vaultOAuthClientConfigSchema = z.object({
    clientId: z.string().min(1),
    tokenAuthMethod: tokenAuthMethodSchema.default('client_secret_post'),
    secretVar: z.string().optional(),
})
export const vaultOAuthSchema = z.object({
    serverName: z.string(),
    url: z.string(),
    extraScopes: z.array(z.string()).optional(),
    missingScopes: z.array(z.string()).optional(),
    client: vaultOAuthClientConfigSchema.optional(),
})
export type VaultOAuth = z.infer<typeof vaultOAuthSchema>
export const vaultManagedSchema = z.object({ provider: z.string(), serverName: z.string(), accountEmail: z.string().optional() })
export const vaultComposioSchema = z.object({
    toolkit: z.string(),
    serverName: z.string(),
    connectedAccountId: z.string().optional(),
    accountLabel: z.string().optional(),
    // The Composio user the account was connected under. An item migrated from a coworker keeps
    // the id that coworker connected it with, so nobody has to sign in again.
    userId: z.string().optional(),
})
export const vaultAppSchema = z.object({ appSlug: z.string(), serverName: z.string(), accountLabel: z.string().optional() })

export const API_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const
export type ApiMethod = (typeof API_METHODS)[number]

// An https address with no credentials, query nor fragment of its own: every request stays under it.
export function isApiBaseUrl(text: string): boolean {
    if (!URL.canParse(text)) return false
    const url = new URL(text)
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash && !text.includes('?') && !text.includes('#')
}

// An API the coworkers call without a shell (`api_request`): the methods allowed under one address, and
// the variables of the item's `.env` the engine reads the credentials from, added to each request and
// never handed to the coworker. Only the names are here.
export const vaultApiAuthSchema = z.discriminatedUnion('scheme', [
    z.object({ scheme: z.literal('none') }),
    z.object({ scheme: z.literal('basic'), usernameVar: vaultEnvKeySchema, passwordVar: vaultEnvKeySchema }),
    z.object({ scheme: z.literal('bearer'), tokenVar: vaultEnvKeySchema }),
])
export type VaultApiAuth = z.infer<typeof vaultApiAuthSchema>
export const vaultApiSchema = z.object({
    baseUrl: z.string().max(2000).refine(isApiBaseUrl, 'an https:// address without credentials, query or fragment'),
    methods: z
        .array(z.enum(API_METHODS))
        .min(1)
        .transform(methods => API_METHODS.filter(method => methods.includes(method))),
    auth: vaultApiAuthSchema,
})
export type VaultApi = z.infer<typeof vaultApiSchema>

export function vaultApiVariables(auth: VaultApiAuth): string[] {
    if (auth.scheme === 'basic') return [auth.usernameVar, auth.passwordVar]
    if (auth.scheme === 'bearer') return [auth.tokenVar]
    return []
}

// The sign-in a coworker made on a site (`login_create`): the registrable domain its password is typed on,
// and the variable of the item's `.env` that holds it. The email is the item's `label`.
export const vaultLoginSchema = z.object({
    site: z.string().min(1).max(253),
    passwordVar: vaultEnvKeySchema,
})
export type VaultLogin = z.infer<typeof vaultLoginSchema>

export const VAULT_ACCOUNT_LABEL_MAX = 60
export const VAULT_ENTRY_NAME_MAX = 120

// Why a connection test failed. `outage`: the provider is down or slow, which says nothing about the key.
// `blocked`: the server's bot protection turns Rerun's machines away, whatever the key.
export const connectionProblemSchema = z.enum(['masked', 'rejected', 'forbidden', 'unreachable', 'outage', 'failed', 'blocked'])
export type ConnectionProblem = z.infer<typeof connectionProblemSchema>

// What the box last learned about an item's connection. The box itself records when it was signed in
// and when a refresh was refused (`lostAt`); the hub writes what its last test found.
export const vaultItemHealthSchema = z.object({
    signedInAt: z.string().nullable().default(null),
    testedAt: z.string().nullable().default(null),
    passedAt: z.string().nullable().default(null),
    toolCount: z.number().int().nonnegative().nullable().default(null),
    // The tools the last test that passed listed; absent before the first one, or from an older engine.
    tools: z.array(mcpToolSummarySchema).max(MCP_TOOLS_KEPT).optional(),
    problem: connectionProblemSchema.nullable().default(null),
    error: z.string().max(500).optional(),
    host: z.string().nullable().default(null),
    // When a connection that worked stopped working; cleared by the next sign-in or test that passes.
    lostAt: z.string().nullable().default(null),
})
export type VaultItemHealth = z.infer<typeof vaultItemHealthSchema>

// A test's findings, merged into what the box holds: a field left out stays as it is, `error: null`
// clears the last one. Without the defaults above, or every field left out would be cleared.
const isoOrNull = z.string().nullable().optional()
export const updateVaultItemHealthSchema = z.object({
    testedAt: isoOrNull,
    passedAt: isoOrNull,
    toolCount: z.number().int().nonnegative().nullable().optional(),
    tools: z.array(mcpToolSummarySchema).max(MCP_TOOLS_KEPT).nullable().optional(),
    problem: connectionProblemSchema.nullable().optional(),
    error: z.string().max(500).nullable().optional(),
    host: z.string().nullable().optional(),
    lostAt: isoOrNull,
})
export type UpdateVaultItemHealthInput = z.infer<typeof updateVaultItemHealthSchema>

const itemFields = {
    kind: vaultItemKindSchema,
    // The catalog app an item installs; null for a custom MCP server and a free secret.
    slug: z.string().min(1).nullable().default(null),
    name: z.string().trim().min(1).max(VAULT_ENTRY_NAME_MAX),
    // Which account this is, for people and coworkers alike: an email, a workspace name, "Gmail 2".
    // A sign-in writes it again with what the connection reports.
    label: z.string().trim().max(200).optional(),
    // The name a person gave the account. Only a rename writes it, so it outlives every sign-in.
    customLabel: z.string().trim().min(1).max(VAULT_ACCOUNT_LABEL_MAX).optional(),
    status: vaultItemStatusSchema.default('active'),
    authMethodId: z.string().optional(),
    // The non-secret inputs of the install form, kept so a reconfigure opens filled in.
    config: z.record(z.string(), z.string()).default({}),
    mcpServers: z.array(mcpServerSchema).default([]),
    // "Ask before posting" as the person set it, kept on the item so it outlives its servers: a refused
    // key empties them, and the next compile reads it back. The engine holds each server's own flag;
    // an older box drops this one, and the servers' flags are all that remain.
    askBeforeWriting: z.boolean().optional(),
    skills: z.array(vaultSkillSchema).default([]),
    oauth: vaultOAuthSchema.optional(),
    managed: vaultManagedSchema.optional(),
    composio: vaultComposioSchema.optional(),
    app: vaultAppSchema.optional(),
    // On a secret only: the API its variables open, called by `api_request`. Only once the box lists
    // `vault.api`: an older one drops it and hands the variables to the shell.
    api: vaultApiSchema.optional(),
    // On a secret only, written by the box alone: the account of a site, whose password only `browser_fill`
    // types, on that site.
    login: vaultLoginSchema.optional(),
    // Set on an extra account of an app: it suffixes the item's server names and variables, so a
    // second Gmail never collides with the first one on a coworker holding both.
    instanceId: z.string().optional(),
}

// The line that tells an account from the other ones of its app: the name it was given, else the one
// its connection reported.
export function vaultAccountLabel(item: { label?: string; customLabel?: string }): string | undefined {
    return item.customLabel ?? item.label
}

// "Name this account", on the web and the phone: two accounts of one app never share a name.
export function vaultAccountNameTaken(name: string, others: readonly string[]): boolean {
    const wanted = name.trim().toLowerCase()
    return others.some(other => other.toLowerCase() === wanted)
}

// The names offered under the field, in order: none empty, typed already, or taken.
export function vaultAccountNameIdeas(candidates: readonly (string | null | undefined)[], typed: string, others: readonly string[]): string[] {
    return [...new Set(candidates.filter((idea): idea is string => !!idea && idea !== typed && !vaultAccountNameTaken(idea, others)))]
}

// `item.json`. `agentIds` are the box's own agent ids, the coworkers attached to the item. Kept as is
// when the item is shared with everyone, so going back to a selection restores the one it had.
export const vaultItemConfigSchema = z.object({
    ...itemFields,
    agentIds: z.array(z.string()).default([]),
    sharedWithAll: z.boolean().default(false),
    // The hub user who added it. Null for an item the box created on its own (a migration).
    createdBy: z.string().nullable().default(null),
    createdAt: z.string(),
    updatedAt: z.string(),
    // Absent until the item is first signed in, tested or signed out.
    health: vaultItemHealthSchema.optional(),
})
export type VaultItemConfig = z.infer<typeof vaultItemConfigSchema>

// What any read of an item hands out: its config, and the names of what it stores, never a value.
export const vaultItemSummarySchema = vaultItemConfigSchema.extend({
    id: z.string(),
    envKeys: z.array(z.string()),
    // The servers that hold an OAuth token, and those whose token can no longer be refreshed.
    tokens: z.array(z.string()),
})
export type VaultItemSummary = z.infer<typeof vaultItemSummarySchema>

// A coworker as the Vault shows it: the hub's id, the box's id the engine knows it by, and its Box.
export type VaultCoworker = { id: string; engineAgentId: string; name: string; spaceId: string }

export type VaultEntryView = VaultItemSummary & {
    // The attached coworkers the caller can see; the others are only counted.
    coworkers: VaultCoworker[]
    hiddenCoworkers: number
    canChange: boolean
    // A Google Drive account: the folders it is held to, null for the whole Drive. Absent on any other app.
    driveFolders?: DriveFolderScope
}

export type VaultListing = {
    entries: VaultEntryView[]
    // Every coworker the caller can see, and which of them it may attach things to.
    coworkers: Array<VaultCoworker & { canManage: boolean }>
    canAdd: boolean
    isAdmin: boolean
    // The box keeps the name given to an account; an older one would drop it.
    canRename: boolean
}

// The Vault as one coworker's Apps tab shows it: the custom servers and secrets attached to it (its
// catalog apps already come through its registry), and the entries it could be attached to.
export type CoworkerVault = {
    attached: VaultItemSummary[]
    available: VaultItemSummary[]
    canAttach: boolean
}

const strictServers = z
    .array(strictMcpServerSchema)
    .refine(servers => new Set(servers.map(server => server.name)).size === servers.length, 'two servers of one item cannot share a name')

const envRecord = z.record(vaultEnvKeySchema, z.string())

export const createVaultItemSchema = z.object({
    ...itemFields,
    mcpServers: strictServers.default([]),
    agentIds: z.array(z.string()).default([]),
    sharedWithAll: z.boolean().default(false),
    createdBy: z.string().nullable().default(null),
    env: envRecord.default({}),
})
export type CreateVaultItemInput = z.input<typeof createVaultItemSchema>

// A key a coworker already holds as one of its own variables becomes a secret of the Vault, on the box,
// so its value never travels: the hub names the variables, never reads them. They leave the coworker
// once the secret holds them.
export const moveAgentKeysToVaultSchema = z.object({
    agentId: z.string().min(1),
    keys: z.array(vaultEnvKeySchema).min(1),
    name: itemFields.name,
    agentIds: z.array(z.string()).default([]),
    sharedWithAll: z.boolean().default(false),
    createdBy: z.string().nullable().default(null),
})
export type MoveAgentKeysToVaultInput = z.input<typeof moveAgentKeysToVaultSchema>

// Everything but the kind, the attachments and the stored secrets, which have routes of their own.
export const updateVaultItemSchema = z
    .object({
        slug: itemFields.slug.unwrap().unwrap().nullable(),
        name: itemFields.name,
        label: z.string().trim().max(200).nullable(),
        customLabel: z.string().trim().min(1).max(VAULT_ACCOUNT_LABEL_MAX).nullable(),
        status: vaultItemStatusSchema,
        authMethodId: z.string().nullable(),
        config: z.record(z.string(), z.string()),
        mcpServers: strictServers,
        askBeforeWriting: z.boolean(),
        skills: z.array(vaultSkillSchema),
        oauth: vaultOAuthSchema.nullable(),
        managed: vaultManagedSchema.nullable(),
        composio: vaultComposioSchema.nullable(),
        app: vaultAppSchema.nullable(),
        sharedWithAll: z.boolean(),
    })
    .partial()
export type UpdateVaultItemInput = z.infer<typeof updateVaultItemSchema>

export const updateVaultItemEnvSchema = z.object({
    set: envRecord.default({}),
    remove: z.array(z.string()).default([]),
    // Variables of `set` that take the scheme of the value they replace (`Bearer old` + `new` gives
    // `Bearer new`), for a header read whole whose value the hub never reads. Only once the box lists
    // `vault.keepScheme`: an older one drops it.
    keepScheme: z.array(z.string()).default([]),
})
export type UpdateVaultItemEnvInput = z.input<typeof updateVaultItemEnvSchema>

// An account added before its app took several accounts, given its own instance so it can sit beside
// another account of the app: the hub names the new servers and variables, the box renames what it
// holds, values and tokens included, since the hub never reads them.
export const instanceVaultItemSchema = z.object({
    instanceId: z.string().regex(SERVICE_INSTANCE_ID_RE),
    label: z.string().trim().min(1).max(200).optional(),
    servers: z.record(z.string(), mcpServerNameSchema).default({}),
    env: z.record(z.string(), vaultEnvKeySchema).default({}),
})
export type InstanceVaultItemInput = z.input<typeof instanceVaultItemSchema>

// The coworkers that lose an item if it goes: the attached ones, or every one when it is shared.
export const vaultItemUsageSchema = z.object({ agentIds: z.array(z.string()) })

export const vaultDeleteResultSchema = z.object({ deleted: z.string(), detached: z.array(z.string()) })
export type VaultDeleteResult = z.infer<typeof vaultDeleteResultSchema>

// Why an attachment was refused: the coworker would hold two values for one variable, two servers
// under one name or two skills under one slug, and nothing could tell which one it meant. `agentId`
// is `*` when two items shared with everyone clash, whoever the coworkers are.
export const vaultConflictSchema = z.object({
    error: z.string(),
    conflicts: z.array(
        z.object({
            agentId: z.string(),
            itemId: z.string(),
            kind: z.enum(['env', 'server', 'skill']),
            name: z.string(),
        }),
    ),
})
export type VaultConflict = z.infer<typeof vaultConflictSchema>

// What a read of an item shows in place of a header or a server variable written as a literal value
// rather than a `${VAR}`: a key pasted into a custom server's headers is as secret as one in `.env`.
// A write carrying it back is refused, so a round trip can never store the mask over the value.
export const VAULT_REDACTED = '•••'

export function redactVaultValue(value: string): string {
    return value === '' || isMcpPlaceholder(value) ? value : VAULT_REDACTED
}

export const isVaultItemId = (value: string): boolean => VAULT_ITEM_ID_RE.test(value)

// An account of an app the user can hand a coworker from the Vault instead of signing in to the app again.
// `name` is the app's: a hub older than RER-1297 sends none.
const vaultAccountSchema = z.object({ id: z.string(), slug: z.string(), label: z.string(), name: z.string().optional() })
export type VaultAccount = z.infer<typeof vaultAccountSchema>

export function vaultAccounts(items: Pick<VaultItemSummary, 'id' | 'kind' | 'slug' | 'status' | 'name' | 'label' | 'customLabel'>[]): VaultAccount[] {
    return items.flatMap(item => (item.kind === 'service' && item.slug && item.status === 'active' ? [{ id: item.id, slug: item.slug, label: vaultAccountLabel(item) ?? item.name, name: item.name }] : []))
}

// The accounts one coworker can be lent, and whether the caller may lend them (they manage its Box).
export const coworkerVaultAccountsSchema = z.object({ canAttach: z.boolean(), accounts: z.array(vaultAccountSchema) })
export type CoworkerVaultAccounts = z.infer<typeof coworkerVaultAccountsSchema>

export const attachVaultAccountInputSchema = z.object({ itemId: z.string().regex(VAULT_ITEM_ID_RE) })

// `GET /vault/:id/oauth-client`, the one read that carries a stored value back: the hub needs the
// secret of the person's own OAuth app to sign in and exchange the code.
export const vaultOAuthClientSchema = z.object({
    clientId: z.string(),
    tokenAuthMethod: tokenAuthMethodSchema,
    clientSecret: z.string().optional(),
})
export type VaultOAuthClient = z.infer<typeof vaultOAuthClientSchema>
