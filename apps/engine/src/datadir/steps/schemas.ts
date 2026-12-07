import { z } from 'zod'

// Frozen: the shapes of `config.json`, `connection.json` and `item.json` as the steps read and wrote
// them, copied from `@rerun/contracts` on 07/12/2026. See `steps/io.ts`.

const providerSchema = z.enum(['rerun', 'anthropic', 'claude', 'codex', 'openai', 'google', 'openrouter', 'opencode', 'custom', 'grok'])
export type Provider = z.infer<typeof providerSchema>

export const MCP_SERVER_NAME_RE = /^[a-zA-Z0-9_-]{1,64}$/
const mcpServerNameSchema = z.string().regex(MCP_SERVER_NAME_RE, 'must be 1-64 characters: letters, digits, underscores, or hyphens')

const mcpServerSchema = z.object({
    name: z.string(),
    transport: z.enum(['stdio', 'sse', 'http']).optional(),
    command: z.string().optional(),
    args: z.array(z.string()).default([]),
    url: z.string().optional(),
    env: z.record(z.string(), z.string()).default({}),
    headers: z.record(z.string(), z.string()).default({}),
})
export type McpServer = z.infer<typeof mcpServerSchema>
const strictMcpServerSchema = mcpServerSchema.extend({ name: mcpServerNameSchema })

const toolsSchema = z.object({
    filesystem: z.boolean().default(true),
    shared: z.boolean().default(true),
    shell: z.boolean().default(true),
    web: z.boolean().default(true),
    memory: z.boolean().default(true),
    db: z.boolean().default(true),
    sharedDb: z.boolean().default(true),
    skills: z.boolean().default(true),
    schedule: z.boolean().default(true),
    trigger: z.boolean().default(true),
    delegate: z.boolean().default(true),
    callAgent: z.boolean().default(true),
    team: z.boolean().default(true),
    aiProviders: z.boolean().default(true),
    browser: z.boolean().default(true),
    vision: z.boolean().default(true),
    notify: z.boolean().default(true),
    askUser: z.boolean().default(true),
    requestApproval: z.boolean().default(true),
    suggestService: z.boolean().default(true),
    requestSecret: z.boolean().default(true),
    hub: z.boolean().default(true),
    cards: z.boolean().default(true),
    quickReplies: z.boolean().default(true),
    brain: z.boolean().default(true),
    computer: z.boolean().default(true),
    remoteComputers: z.boolean().default(true),
    paidData: z.boolean().default(true),
})

const selfImprovementSchema = z.object({
    enabled: z.boolean().default(true),
    allowToolInstall: z.boolean().default(true),
    allowSoulEdit: z.boolean().default(true),
    autoMemory: z.boolean().default(true),
})

const reasoningEffortSchema = z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra'])

const verbositySchema = z.enum(['minimal', 'concise', 'normal', 'detailed'])

const agentSetupSchema = z.object({
    required: z.boolean().nullable().default(null),
    completedAt: z.string().nullable().default(null),
    sessionId: z.string().nullable().default(null),
})

const proactiveSchema = z.object({
    enabled: z.boolean().default(true),
    connectionId: z.string().nullable().default(null),
    model: z.string().nullable().default(null),
})

export const agentConfigSchema = z.object({
    name: z.string(),
    kind: z.enum(['user', 'foreman']).default('user'),
    ephemeral: z.boolean().default(false),
    enabled: z.boolean().default(true),
    displayName: z.string().optional(),
    description: z.string().default(''),
    connectionId: z.string().nullable().default(null),
    provider: providerSchema.nullable().default(null),
    model: z.string().nullable().default(null),
    effort: reasoningEffortSchema.nullable().default(null),
    verbosity: verbositySchema.default('normal'),
    language: z.string().nullable().default(null),
    timezone: z.string().nullable().default(null),
    tools: toolsSchema.prefault({}),
    mcpServers: z.array(mcpServerSchema).default([]),
    selfImprovement: selfImprovementSchema.prefault({}),
    setup: agentSetupSchema.prefault({}),
    paidDataAlwaysAllow: z.boolean().default(false),
    proactive: proactiveSchema.prefault({}),
    pinnedDisplay: z
        .string()
        .regex(/^:\d+$/)
        .nullable()
        .default(null),
})

export const connectionConfigSchema = z.object({
    name: z.string().min(1),
    provider: providerSchema,
    models: z.array(z.string()).default([]),
    baseUrl: z.url().or(z.literal('')).optional(),
    extraModels: z.array(z.string()).default([]),
    contextWindow: z.number().int().positive().nullable().optional(),
    vision: z.boolean().optional(),
    wire: z.enum(['chat', 'responses']).optional(),
    createdAt: z.string(),
})
export type ConnectionConfig = z.infer<typeof connectionConfigSchema>

const vaultSkillSchema = z.object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    name: z.string().min(1),
    description: z.string().default(''),
    body: z.string().min(1),
})

const vaultOAuthSchema = z.object({
    serverName: z.string(),
    url: z.string(),
    extraScopes: z.array(z.string()).optional(),
    missingScopes: z.array(z.string()).optional(),
})
const vaultManagedSchema = z.object({ provider: z.string(), serverName: z.string(), accountEmail: z.string().optional() })
const vaultComposioSchema = z.object({
    toolkit: z.string(),
    serverName: z.string(),
    connectedAccountId: z.string().optional(),
    accountLabel: z.string().optional(),
    userId: z.string().optional(),
})
const vaultAppSchema = z.object({ appSlug: z.string(), serverName: z.string(), accountLabel: z.string().optional() })

const vaultItemHealthSchema = z.object({
    signedInAt: z.string().nullable().default(null),
    testedAt: z.string().nullable().default(null),
    passedAt: z.string().nullable().default(null),
    toolCount: z.number().int().nonnegative().nullable().default(null),
    problem: z.enum(['masked', 'rejected', 'forbidden', 'unreachable', 'outage', 'failed']).nullable().default(null),
    error: z.string().max(500).optional(),
    host: z.string().nullable().default(null),
    lostAt: z.string().nullable().default(null),
})

const itemFields = {
    kind: z.enum(['service', 'mcp', 'secret']),
    slug: z.string().min(1).nullable().default(null),
    name: z.string().trim().min(1).max(120),
    label: z.string().trim().max(200).optional(),
    customLabel: z.string().trim().min(1).max(60).optional(),
    status: z.enum(['active', 'needs_config', 'needs_auth']).default('active'),
    authMethodId: z.string().optional(),
    config: z.record(z.string(), z.string()).default({}),
    mcpServers: z.array(mcpServerSchema).default([]),
    skills: z.array(vaultSkillSchema).default([]),
    oauth: vaultOAuthSchema.optional(),
    managed: vaultManagedSchema.optional(),
    composio: vaultComposioSchema.optional(),
    app: vaultAppSchema.optional(),
    instanceId: z.string().optional(),
}

export const vaultItemConfigSchema = z.object({
    ...itemFields,
    agentIds: z.array(z.string()).default([]),
    sharedWithAll: z.boolean().default(false),
    createdBy: z.string().nullable().default(null),
    createdAt: z.string(),
    updatedAt: z.string(),
    health: vaultItemHealthSchema.optional(),
})
export type VaultItemConfig = z.infer<typeof vaultItemConfigSchema>

export const createVaultItemSchema = z.object({
    ...itemFields,
    mcpServers: z
        .array(strictMcpServerSchema)
        .refine(servers => new Set(servers.map(server => server.name)).size === servers.length, 'two servers of one item cannot share a name')
        .default([]),
    agentIds: z.array(z.string()).default([]),
    sharedWithAll: z.boolean().default(false),
    createdBy: z.string().nullable().default(null),
    env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, 'must start with a letter or an underscore, then letters, digits or underscores'), z.string()).default({}),
})
export type CreateVaultItemInput = z.input<typeof createVaultItemSchema>
