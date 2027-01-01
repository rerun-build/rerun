import { z } from 'zod'

import { aiDataSchema, organizationAiDataSchema } from './ai-data.js'

import type { HubMethod } from './hub-endpoint.js'
import { WEBHOOK_MAX_ENDPOINTS } from './webhooks.js'
import { COWORKER_IMAGE_LIMIT, organizationCoworkerImageSchema } from './organization-images.js'
import { organizationModelsSchema, updateOrganizationModelsSchema, updateWorkspaceModelsSchema, workspaceModelsSchema } from './organization-models.js'
import { workspaceSettingsInputSchema, workspaceSettingsSchema } from './workspace-features.js'

import { captureOrganizationTemplateSchema, confirmation, createOrganizationTemplateSchema, creditChangeSchema, creditMovementSchema, emailSchema, imageUploadSchema, installedOrganizationTemplatesSchema, installOrganizationTemplatesSchema, operation, organizationTemplateSchema, organizationUsageSchema, organizationViewSchema, organizationWebhookSchema, pageQuery, teamInvitationSchema, teamMemberSchema, teamRoleSchema, toolArgumentsSchema, toolResultSchema, updateOrganizationBrandSchema, updateOrganizationTemplateSchema, templatePath, workspacePath, workspaceToolSchema, workspaceUsageSchema } from './organization-api-schemas.js'
import { aiConnectionOperations } from './organization-ai-connections.js'
import { billingOperations } from './organization-api-billing.js'
import { domainOperations } from './organization-api-domains.js'
import { workspaceOperations } from './organization-api-workspaces.js'
import { roleOperations } from './organization-api-roles.js'
import { accessProfileOperations, workspaceAccessProfileSchema } from './organization-api-access.js'
import { templateOperations } from './organization-api-templates.js'
import { aiProfileOperations } from './organization-api-ai-profiles.js'
import { workspaceAiProfileSchema } from './organization-ai-profiles.js'

// The API of an organization: what an agency runs from its own code (a script, Zapier, its backend) or
// from an AI agent, on its clients' workspaces. Every operation is declared once here, and the hub
// serves it twice from that declaration: as a REST route under ORGANIZATION_API_BASE and as a tool of
// the organization's MCP server, both answering through the same handler.

export {
    ORGANIZATION_API_BASE,
    ORGANIZATION_MCP_PATH,
    ORGANIZATION_API_KEY_PREFIX,
    ORGANIZATION_API_ACCESS,
    ORGANIZATION_API_ERROR_CODES,
    organizationApiErrorSchema,
    organizationWorkspaceIdSchema,
    externalIdSchema,
    organizationBrandSchema,
    organizationViewSchema,
    updateOrganizationBrandSchema,
    WORKSPACE_SETUP_STATES,
    workspaceSetupSchema,
    organizationWorkspaceSchema,
    newWorkspaceMemberSchema,
    newBoxSchema,
    newCoworkerSchema,
    ORGANIZATION_TEMPLATE_REACHES,
    organizationTemplateReachSchema,
    organizationTemplateSchema,
    templateNameSchema,
    templateDescriptionSchema,
    createOrganizationTemplateSchema,
    captureOrganizationTemplateSchema,
    updateOrganizationTemplateSchema,
    templateToInstallSchema,
    installOrganizationTemplatesSchema,
    installedOrganizationTemplatesSchema,
    createOrganizationWorkspaceSchema,
    createdOrganizationWorkspaceSchema,
    updateOrganizationWorkspaceSchema,
    workspaceListQuerySchema,
    teamMemberSchema,
    teamInvitationSchema,
    creditMovementSchema,
    workspaceUsageSchema,
    organizationUsageSchema,
    boxSummarySchema,
    BOX_ACCESS_LEVELS,
    workspaceToolSchema,
    organizationWebhookSchema,
} from './organization-api-schemas.js'
export type {
    OrganizationApiAccess,
    OrganizationApiErrorCode,
    OrganizationApiError,
    OrganizationView,
    WorkspaceSetup,
    OrganizationWorkspace,
    OrganizationRegion,
    OrganizationTemplateReachKind,
    OrganizationTemplateReach,
    OrganizationTemplate,
    CreateOrganizationTemplateInput,
    CreateOrganizationWorkspaceInput,
} from './organization-api-schemas.js'
export { ACCESS_PROFILE_NAME_MAX, accessProfileNameSchema, accessProfileSchema } from './organization-api-access.js'
export type { AccessProfile } from './organization-api-access.js'
export { INSTALL_WORKSPACES_MAX } from './organization-api-templates.js'
export { autoTopUpRuleSchema } from './organization-api-billing.js'
export type { OrganizationBillingView } from './organization-api-billing.js'
export { permissionKeySchema, organizationRoleReachSchema, organizationRoleTemplateSchema, organizationRoleTemplateInputSchema, workspaceRoleViewSchema } from './organization-api-roles.js'
export type { OrganizationRoleReach, OrganizationRoleTemplate, OrganizationRoleTemplateInput } from './organization-api-roles.js'

const coworkerImagesViewSchema = z.object({ images: z.array(organizationCoworkerImageSchema), chiefOfStaffImageUrl: z.string().nullable() })
const coworkerImagePath = { imageId: z.string().min(1).max(64) }

export const organizationApi = {
    getOrganization: operation({
        method: 'GET',
        path: '/organization',
        access: 'read',
        description: 'Read the organization: its name, brand and status, how many workspaces it holds against the quantity paid for (`workspaces.used` / `workspaces.max`), and the credit left in its reserve.',
        response: organizationViewSchema,
    }),
    updateOrganizationBrand: operation({
        method: 'PATCH',
        path: '/organization/brand',
        access: 'write',
        ownerOnly: true,
        description: 'Change what the clients read under the brand: the name of the product, its icon, its colour, the support address, the links to the docs, terms, privacy and billing pages, and the full theme. Only the fields sent change; null clears one. Owner keys only.',
        body: updateOrganizationBrandSchema,
        response: organizationViewSchema,
    }),
    ...billingOperations,
    ...domainOperations,

    listCoworkerImages: operation({
        method: 'GET',
        path: '/organization/coworker-images',
        access: 'read',
        description: 'List the images the clients give their coworkers in place of a character, in the order they are offered, and the picture of the Chief of Staff (null shows its initials). Every organization starts with 20 base images it can rename or remove. An `id` here is what `imageId` of create_agent and update_agent take.',
        response: coworkerImagesViewSchema,
    }),
    addCoworkerImage: operation({
        method: 'POST',
        path: '/organization/coworker-images',
        access: 'write',
        ownerOnly: true,
        description: `Add an image to the library, at its end: a PNG, JPEG or WebP file in base64 (some 6 MB at most), cut to its centred square and resized. ${COWORKER_IMAGE_LIMIT} images at most. Owner keys only.`,
        body: imageUploadSchema.extend({ name: z.string().trim().max(40) }),
        response: organizationCoworkerImageSchema,
        status: 201,
    }),
    renameCoworkerImage: operation({
        method: 'PATCH',
        path: '/organization/coworker-images/{imageId}',
        access: 'write',
        ownerOnly: true,
        description: 'Rename an image of the library. Owner keys only.',
        params: coworkerImagePath,
        body: z.object({ name: z.string().trim().max(40) }),
        response: organizationCoworkerImageSchema,
    }),
    removeCoworkerImage: operation({
        method: 'DELETE',
        path: '/organization/coworker-images/{imageId}',
        access: 'write',
        ownerOnly: true,
        description: 'Take an image out of the library: it is no longer offered, and the coworkers that wear it keep it. Owner keys only.',
        params: coworkerImagePath,
        response: 'none',
    }),
    setChiefOfStaffImage: operation({
        method: 'PUT',
        path: '/organization/chief-of-staff-image',
        access: 'write',
        ownerOnly: true,
        description: 'Set the picture of the Chief of Staff in the workspaces of the organization that have one: a PNG, JPEG or WebP file in base64 (some 6 MB at most), cut to its centred square. `image: null` goes back to its initials. Owner keys only.',
        body: z.object({ image: imageUploadSchema.nullable() }),
        response: coworkerImagesViewSchema,
    }),

    ...workspaceOperations,
    ...roleOperations,
    ...accessProfileOperations,
    ...templateOperations,
    ...aiProfileOperations,

    listTemplates: operation({
        method: 'GET',
        path: '/templates',
        access: 'read',
        description: 'List the templates of your organization: their coworkers, who may install them and how many workspaces did.',
        response: z.object({ data: z.array(organizationTemplateSchema) }),
    }),
    getTemplate: operation({
        method: 'GET',
        path: '/templates/{templateId}',
        access: 'read',
        description: 'Read one template of your organization.',
        params: templatePath,
        response: organizationTemplateSchema,
    }),
    createTemplate: operation({
        method: 'POST',
        path: '/templates',
        access: 'write',
        description:
            'Make a template of coworkers of one of your workspaces: they are captured as they are now (soul, skills, files, schedules, tools), minus their secrets and the files the capture leaves out by default. Never reviewed, never public: only your organization sees it. Internal unless `reach` says otherwise.',
        body: createOrganizationTemplateSchema,
        response: organizationTemplateSchema,
        status: 201,
    }),
    captureTemplate: operation({
        method: 'POST',
        path: '/templates/{templateId}/capture',
        access: 'write',
        description: 'Capture the template again: it becomes these coworkers as they are now. The coworkers already installed from it do not change, an installation is a copy.',
        params: templatePath,
        body: captureOrganizationTemplateSchema,
        response: organizationTemplateSchema,
    }),
    updateTemplate: operation({
        method: 'PATCH',
        path: '/templates/{templateId}',
        access: 'write',
        description: 'Rename a template, change its description, or who may install it (`reach`).',
        params: templatePath,
        body: updateOrganizationTemplateSchema,
        response: organizationTemplateSchema,
    }),
    deleteTemplate: operation({
        method: 'DELETE',
        path: '/templates/{templateId}',
        access: 'write',
        description: 'Delete a template. The coworkers installed from it stay. Requires confirm: true.',
        params: templatePath,
        query: z.object({ confirm: confirmation }),
        response: 'none',
    }),
    installTemplates: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/templates',
        access: 'write',
        description:
            'Install templates of your organization in a workspace, whoever they are offered to: each adds a copy of its coworkers to a Box (the first one unless `box` names another; one is made if the workspace has none). A template already installed there answers the coworkers it put in.',
        params: workspacePath,
        body: installOrganizationTemplatesSchema,
        response: installedOrganizationTemplatesSchema,
    }),

    listWorkspaceTools: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/tools',
        access: 'read',
        description: 'List the tools of the workspace MCP server that runWorkspaceTool reaches: skills, scheduled tasks, triggers, Vault, Brain, conversations, databases, published pages. A read key sees the read tools only.',
        params: workspacePath,
        response: z.object({ tools: z.array(workspaceToolSchema) }),
    }),
    runWorkspaceTool: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/tools/{tool}',
        access: 'read',
        description: 'Run one tool of the workspace MCP server in a workspace, as your team. Its arguments are the body; what it answers is the tool result. A read key runs the read tools only.',
        params: { ...workspacePath, tool: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/) },
        body: toolArgumentsSchema,
        response: toolResultSchema,
    }),

    getCredit: operation({
        method: 'GET',
        path: '/credit',
        access: 'read',
        description: 'The credit left in the reserve of the organization and its movements, newest first: purchases, adjustments, credit given to a workspace and taken back.',
        query: pageQuery.pick({ cursor: true }),
        response: z.object({ balanceMicros: z.number(), movements: z.array(creditMovementSchema), nextCursor: z.string().nullable() }),
    }),
    allocateCredit: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/credit',
        access: 'write',
        description: 'Move credit from the reserve of the organization to a workspace.',
        params: workspacePath,
        body: creditChangeSchema,
        response: z.object({ balanceMicros: z.number() }),
    }),
    takeBackCredit: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/credit/take-back',
        access: 'write',
        description: 'Take unspent credit back from a workspace into the reserve: at most what it was given and has not spent. Answers how much moved.',
        params: workspacePath,
        body: creditChangeSchema,
        response: z.object({ micros: z.number(), balanceMicros: z.number() }),
    }),

    getUsage: operation({
        method: 'GET',
        path: '/usage',
        access: 'read',
        description: 'What each workspace spent of its credit since its month began, what it has left and its pace per day.',
        response: organizationUsageSchema,
    }),
    getWorkspaceUsage: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/usage',
        access: 'read',
        description: 'Where the credit of one workspace went this month: by day, by model or paid data source, and by coworker.',
        params: workspacePath,
        response: workspaceUsageSchema,
    }),

    getAccessDefaults: operation({
        method: 'GET',
        path: '/access',
        access: 'read',
        description: 'Read what the clients of your workspaces may do by default: each feature on or off, and how much of a coworker (its instructions, skills, memory and tools) they reach with `coworkerConfig` (`edit`, `view` or `hidden`). `chiefOfStaff` gives the workspaces the Chief of Staff, off until you turn it on. These are the settings of your default access profile (list_access_profiles).',
        response: z.object({ settings: workspaceSettingsSchema }),
    }),
    updateAccessDefaults: operation({
        method: 'PUT',
        path: '/access',
        access: 'write',
        description: 'Replace the settings of your default access profile: every workspace on it takes the change at once. A closed feature disappears from the app of the client and the hub refuses it; your own team keeps everything but a Chief of Staff the workspace was not given. `chiefOfStaff` left out keeps the value it has now. `coworkerConfig: hidden` also closes `computer`, `shareLinks` and `apiKeys`.',
        body: z.object({ settings: workspaceSettingsInputSchema }),
        response: z.object({ settings: workspaceSettingsSchema }),
    }),
    getWorkspaceAccess: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/access',
        access: 'read',
        description: 'Read what the client of one workspace may do: `profile` is the access profile it is on, null while it has settings of its own; `followsDefaults` is true while that profile is the default one.',
        params: workspacePath,
        response: z.object({ followsDefaults: z.boolean(), profile: workspaceAccessProfileSchema, settings: workspaceSettingsSchema }),
    }),
    updateWorkspaceAccess: operation({
        method: 'PUT',
        path: '/workspaces/{workspaceId}/access',
        access: 'write',
        description: 'Give one workspace settings of its own, or `settings: null` to put it on your default access profile (assign_access_profile puts it on another). `chiefOfStaff` left out keeps the value the workspace has now.',
        params: workspacePath,
        body: z.object({ settings: workspaceSettingsInputSchema.nullable() }),
        response: z.object({ followsDefaults: z.boolean(), profile: workspaceAccessProfileSchema, settings: workspaceSettingsSchema }),
    }),

    getAiDataDefaults: operation({
        method: 'GET',
        path: '/ai-data',
        access: 'read',
        description: 'Read where the AI of your workspaces runs and what it reads by default: `region` is the OpenRouter route (`global`, `eu` or `us`) of the Rerun credit and of the hub, `helpers` the features that read workspace content (off on `eu`, which has no provider for them), and `workspacesMayChange` whether the admins of a workspace may change it themselves. A workspace with no settings of its own follows these.',
        response: z.object({ aiData: organizationAiDataSchema }),
    }),
    updateAiDataDefaults: operation({
        method: 'PUT',
        path: '/ai-data',
        access: 'write',
        ownerOnly: true,
        description: 'Replace these defaults: every workspace that follows them takes the change at once. A regional route is refused when the key that pays for it (your own OpenRouter key, when you use one) is not of an OpenRouter Business account.',
        body: z.object({ aiData: organizationAiDataSchema }),
        response: z.object({ aiData: organizationAiDataSchema }),
    }),
    getWorkspaceAiData: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/ai-data',
        access: 'read',
        description: 'Read the OpenRouter route and the features of one workspace: `followsDefaults` is true while it has no settings of its own.',
        params: workspacePath,
        response: z.object({ followsDefaults: z.boolean(), settings: aiDataSchema }),
    }),
    updateWorkspaceAiData: operation({
        method: 'PUT',
        path: '/workspaces/{workspaceId}/ai-data',
        access: 'write',
        description: 'Give one workspace a route and features of its own, or `settings: null` to put it back on your defaults.',
        params: workspacePath,
        body: z.object({ settings: aiDataSchema.nullable() }),
        response: z.object({ followsDefaults: z.boolean(), settings: aiDataSchema }),
    }),

    getModels: operation({
        method: 'GET',
        path: '/models',
        access: 'read',
        description: 'Read the models of your default AI profile (list_ai_profiles), the one a workspace with nothing of its own follows: `source` is `rerun_credit` (the credit you hand out, or a profile that spends it on some of its levels) or `own_key` (your OpenRouter key, called by Rerun for them; the credit then only pays for paid data), the last 4 characters of the key, your `catalog` and the default monthly cap of a workspace in dollars. The catalogue starts with the three Rerun tiers (`rerun-fast`, `rerun-max`, `rerun-smart`), then your own OpenRouter models; a null `name`, `description` or `model` on a tier is Rerun\'s own. On the credit, your clients pick from the three tiers on Rerun\'s models. `tiers` repeats the models of the tiers for clients written before the catalogue.',
        response: organizationModelsSchema,
    }),
    updateModels: operation({
        method: 'PATCH',
        path: '/models',
        access: 'write',
        ownerOnly: true,
        description: 'Change your default AI profile. `key` sets your OpenRouter key (checked with OpenRouter first, never returned) or removes it with null, which puts the levels it paid for back on the credit; a key another AI profile uses is kept, take it off there first. `catalog` replaces your catalogue: each entry has an `id` your clients\' coworkers are pinned on (lowercase letters, digits, dots and dashes), a `name`, a short `description` and an OpenRouter `model`, checked against OpenRouter\'s list, which also gives its context window. The three tiers always stay first, whatever you send. `tiers` only changes the model behind `fast`, `balanced` and `smart` (null keeps Rerun\'s). `monthlyCapUsd` stops a workspace that follows your defaults for the rest of the calendar month once it spent that much on a key. Owner keys only.',
        body: updateOrganizationModelsSchema,
        response: organizationModelsSchema,
    }),
    getWorkspaceModels: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/models',
        access: 'read',
        description: 'Read the models of one workspace: `profile` is the AI profile it is on, null while it has models or a key of its own; `settings` is null while it follows that profile, else the entries of your catalogue it may pick (`allowed`, null for all), its default model and its monthly cap. Also the last 4 characters of its own OpenRouter key, why OpenRouter refused it if it did, and what it spent on a key since the month began, in dollars.',
        params: workspacePath,
        response: workspaceModelsSchema.extend({ profile: workspaceAiProfileSchema }),
    }),
    updateWorkspaceModels: operation({
        method: 'PUT',
        path: '/workspaces/{workspaceId}/models',
        access: 'write',
        ownerOnly: true,
        description: 'Give one workspace models of its own (`settings`), or `settings: null` to have it follow its AI profile again (assign_ai_profile puts it on another). `key` gives it its own OpenRouter key, which pays for its models instead of yours (checked with OpenRouter first, never returned, never reaches the client), or removes it with null. Either may be left out. A model it is not allowed is refused by Rerun and leaves its pickers. A new default model is set on its machine first: a machine that does not answer refuses the change, try again once it is up. Owner keys only.',
        params: workspacePath,
        body: updateWorkspaceModelsSchema,
        response: workspaceModelsSchema.extend({ profile: workspaceAiProfileSchema }),
    }),

    ...aiConnectionOperations,

    listWebhooks: operation({
        method: 'GET',
        path: '/webhooks',
        access: 'read',
        description: 'List the webhooks of the organization. Each hears the events of every workspace you run, plus `workspace.ready` and `workspace.setup_failed`.',
        response: z.object({ webhooks: z.array(organizationWebhookSchema) }),
    }),
    createWebhook: operation({
        method: 'POST',
        path: '/webhooks',
        access: 'write',
        description: `Have Rerun POST events to your URL, signed with the secret it answers (header Rerun-Signature, as for a workspace's webhooks). Events are the types of the workspace webhooks plus workspace.ready and workspace.setup_failed. ${WEBHOOK_MAX_ENDPOINTS} webhooks at most.`,
        body: z.object({ name: z.string().trim().min(1).max(80), url: z.string().trim().max(2048), events: z.array(z.string()).min(1).max(100) }),
        response: organizationWebhookSchema.extend({ secret: z.string() }),
        status: 201,
    }),
    deleteWebhook: operation({
        method: 'DELETE',
        path: '/webhooks/{webhookId}',
        access: 'write',
        description: 'Delete a webhook of the organization: nothing more is sent to it.',
        params: { webhookId: z.guid() },
        response: 'none',
    }),

    listTeam: operation({
        method: 'GET',
        path: '/team',
        access: 'read',
        description: 'List the people of your organization (owners and admins) and the invitations still pending.',
        response: z.object({ members: z.array(teamMemberSchema), invitations: z.array(teamInvitationSchema) }),
    }),
    inviteTeamMember: operation({
        method: 'POST',
        path: '/team/invitations',
        access: 'write',
        ownerOnly: true,
        description: 'Invite someone into your organization: an `admin` runs the workspaces, an `owner` also the team, the brand, the domains and the API keys. Owner keys only.',
        body: z.object({ email: emailSchema, role: teamRoleSchema }),
        response: z.object({ inviteUrl: z.string().nullable() }),
        status: 201,
    }),
    revokeTeamInvitation: operation({
        method: 'DELETE',
        path: '/team/invitations/{invitationId}',
        access: 'write',
        ownerOnly: true,
        description: 'Cancel a pending invitation into the organization. Owner keys only.',
        params: { invitationId: z.guid() },
        response: 'none',
    }),
    removeTeamMember: operation({
        method: 'DELETE',
        path: '/team/members/{userId}',
        access: 'write',
        ownerOnly: true,
        description: 'Take someone out of your organization and of every workspace they opened; the API keys they created stop working. The last owner cannot leave. Owner keys only.',
        params: { userId: z.guid() },
        response: 'none',
    }),
}

export type OrganizationApi = typeof organizationApi
export type OrganizationOperationName = keyof OrganizationApi
export type OrganizationOperation = OrganizationApi[OrganizationOperationName]

export const ORGANIZATION_OPERATION_NAMES = Object.keys(organizationApi) as OrganizationOperationName[]

// The MCP tool of an operation: `createWorkspace` is `create_workspace`.
export function organizationToolName(name: OrganizationOperationName): string {
    return name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)
}

const TOOL_OPERATIONS = new Map(ORGANIZATION_OPERATION_NAMES.map(name => [organizationToolName(name), name]))

export function organizationOperationOfTool(tool: string): OrganizationOperationName | null {
    return TOOL_OPERATIONS.get(tool) ?? null
}

export function operationParams(op: OrganizationOperation): z.ZodRawShape {
    return 'params' in op && op.params ? op.params : {}
}

export function operationQuery(op: OrganizationOperation): z.ZodObject | null {
    return 'query' in op && op.query ? op.query : null
}

export function operationBody(op: OrganizationOperation): z.ZodObject | null {
    return 'body' in op && op.body instanceof z.ZodObject ? op.body : null
}

// The arguments of an operation's tool: its path parameters, query and body in one flat object. The
// hub splits them back and checks each part with its own schema, refinements included.
export function organizationToolInput(op: OrganizationOperation): z.ZodObject {
    const query = operationQuery(op)
    const body = operationBody(op)
    const merged = z.object({ ...operationParams(op), ...(query?.shape ?? {}), ...(body?.shape ?? {}) })
    return body && body._zod.def.catchall ? merged.loose() : merged
}

// The keys of a tool's arguments that are not its body.
export function operationArgumentKeys(op: OrganizationOperation): Set<string> {
    return new Set([...Object.keys(operationParams(op)), ...Object.keys(operationQuery(op)?.shape ?? {})])
}

type CompiledRoute = { name: OrganizationOperationName; method: HubMethod; pattern: RegExp; keys: string[] }

const COMPILED_ROUTES: CompiledRoute[] = ORGANIZATION_OPERATION_NAMES.map(name => {
    const op = organizationApi[name]
    const keys: string[] = []
    const source = op.route.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{(\w+)\\?\}/g, (_, key: string) => {
        keys.push(key)
        return '([^/]+)'
    })
    return { name, method: op.method, pattern: new RegExp(`^${source}/?$`), keys }
})

export type OrganizationRouteMatch = { name: OrganizationOperationName; params: Record<string, string> } | { name: null; allowed: HubMethod[] }

// The operation a REST call names, its path relative to ORGANIZATION_API_BASE. A path that exists
// under another method lists the ones it takes, for a 405.
export function matchOrganizationRoute(method: string, route: string): OrganizationRouteMatch {
    const allowed: HubMethod[] = []
    for (const compiled of COMPILED_ROUTES) {
        const found = compiled.pattern.exec(route)
        if (!found) continue
        if (compiled.method !== method) {
            allowed.push(compiled.method)
            continue
        }
        try {
            return { name: compiled.name, params: Object.fromEntries(compiled.keys.map((key, index) => [key, decodeURIComponent(found[index + 1])])) }
        } catch {
            return { name: null, allowed: [] }
        }
    }
    return { name: null, allowed }
}
