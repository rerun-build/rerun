import { z } from 'zod'

import type { HubMethod } from './hub-endpoint.js'
import { CREDITS_PER_USD } from './credits.js'
import { WEBHOOK_MAX_ENDPOINTS } from './webhooks.js'
import { COWORKER_IMAGE_LIMIT, organizationCoworkerImageSchema } from './organization-images.js'
import { organizationModelsSchema, updateOrganizationModelsSchema, updateWorkspaceModelsSchema, workspaceModelSettingsSchema, workspaceModelsSchema } from './organization-models.js'
import { workspaceSettingsSchema } from './workspace-features.js'
import { organizationThemeSchema } from './theme-variables.js'

// The API of an organization: what an agency runs from its own code (a script, Zapier, its backend) or
// from an AI agent, on its clients' workspaces. Every operation is declared once here, and the hub
// serves it twice from that declaration: as a REST route under ORGANIZATION_API_BASE and as a tool of
// the organization's MCP server, both answering through the same handler.

export const ORGANIZATION_API_BASE = '/api/organization/v1'

export const ORGANIZATION_MCP_PATH = '/api/mcp/organization'

// Told apart from a workspace key (`rk_`) at a glance, in a log or a leak report.
export const ORGANIZATION_API_KEY_PREFIX = 'rko_'

// A read key lists and reads; a write key also changes. The console creates both.
export const ORGANIZATION_API_ACCESS = ['read', 'write'] as const
export type OrganizationApiAccess = (typeof ORGANIZATION_API_ACCESS)[number]

export const ORGANIZATION_API_ERROR_CODES = [
    'unauthorized',
    'forbidden',
    'not_found',
    'method_not_allowed',
    'invalid_request',
    'read_only_key',
    'organization_suspended',
    'workspace_limit_reached',
    'rate_limited',
    'conflict',
    'refused',
    'internal',
] as const
export type OrganizationApiErrorCode = (typeof ORGANIZATION_API_ERROR_CODES)[number]

// The body of every failure. `reason` is the hub's own code for a refusal (`seatLimit`,
// `alreadyMember`…), stable enough to branch on; `message` is English, meant for a person.
export const organizationApiErrorSchema = z.object({
    error: z.object({
        code: z.enum(ORGANIZATION_API_ERROR_CODES),
        message: z.string(),
        reason: z.string().optional(),
        issues: z.array(z.unknown()).optional(),
    }),
})
export type OrganizationApiError = z.infer<typeof organizationApiErrorSchema>

// Booleans and numbers reach a REST route as query strings and an MCP tool as JSON: both read.
const queryBoolean = () => z.preprocess(value => (value === 'true' ? true : value === 'false' ? false : value), z.boolean())
const confirmation = z.preprocess(value => (value === 'true' ? true : value), z.literal(true)).describe('Must be true: the change cannot be undone.')

export const organizationWorkspaceIdSchema = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)

// The partner's own id for a client, unique within the organization: a second creation with the same
// one answers the workspace already made instead of a new one.
export const externalIdSchema = z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\p{C}]+$/u, 'No control characters')

const emailSchema = z.string().trim().toLowerCase().max(320).email()
const workspaceRoleSchema = z.enum(['admin', 'member'])
const boxScopeSchema = z.enum(['all', 'assigned']).describe('`all`: every Box open to the workspace; `assigned`: only the Boxes the member is given.')
const teamRoleSchema = z.enum(['owner', 'admin'])
const creditsSchema = z.number().int().min(1).max(10_000_000).describe(`Whole credits: ${CREDITS_PER_USD} credits = $1.`)
const requestIdSchema = z.guid().describe('Drawn once per intent and sent again on every retry of it: the same id never moves credit twice.')

const pageQuery = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(200).optional().describe('The `nextCursor` of the previous page.'),
})

function pageOf<T extends z.ZodType>(item: T) {
    return z.object({ data: z.array(item), nextCursor: z.string().nullable() })
}

const workspacePath = { workspaceId: organizationWorkspaceIdSchema }

export const organizationBrandSchema = z.object({
    name: z.string(),
    color: z.string().nullable(),
    iconUrl: z.string().nullable(),
    supportEmail: z.string().nullable(),
    docsUrl: z.string().nullable(),
    termsUrl: z.string().nullable(),
    privacyUrl: z.string().nullable(),
    billingUrl: z.string().nullable(),
    theme: organizationThemeSchema.nullable(),
})

export const organizationViewSchema = z.object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    status: z.enum(['active', 'suspended']),
    brand: organizationBrandSchema,
    // `max` is the quantity paid for: creating past it answers `workspace_limit_reached`.
    workspaces: z.object({ used: z.number().int(), max: z.number().int() }),
    credit: z.object({ balanceMicros: z.number().int() }),
})
export type OrganizationView = z.infer<typeof organizationViewSchema>

const httpsUrl = z.string().trim().max(500).url().startsWith('https://')

const THEME_DESCRIPTION =
    'The full theme: `light` and `dark` map a variable of the app (`background`, `primary`, `radius`, `relief-solid`…) to its value, `fonts` sets `text`, `heading` and `code` (`{ "source": "google", "family": "Fraunces" }`; a font file is uploaded from the console only and kept while its `fileName` is sent again), `css` is added after it as it is, without `@import` nor links to other sites. Every value is checked against its kind. Null goes back to the single `color`.'

export const updateOrganizationBrandSchema = z
    .object({
        name: z.string().trim().min(1).max(40),
        color: z
            .string()
            .regex(/^#[0-9a-fA-F]{6}$/)
            .nullable(),
        supportEmail: emailSchema.nullable(),
        docsUrl: httpsUrl.nullable(),
        termsUrl: httpsUrl.nullable(),
        privacyUrl: httpsUrl.nullable(),
        billingUrl: httpsUrl.nullable(),
        theme: organizationThemeSchema.nullable().describe(THEME_DESCRIPTION),
    })
    .partial()
    .refine(input => Object.keys(input).length > 0, { message: 'Send at least one field' })

export const WORKSPACE_SETUP_STATES = ['pending', 'running', 'ready', 'failed'] as const

// Where the provisioning of a workspace created with Boxes or coworkers stands, step by step.
export const workspaceSetupSchema = z.object({
    status: z.enum(WORKSPACE_SETUP_STATES),
    steps: z.array(z.object({ name: z.string(), status: z.enum(WORKSPACE_SETUP_STATES), error: z.string().optional() })),
    updatedAt: z.string(),
})
export type WorkspaceSetup = z.infer<typeof workspaceSetupSchema>

export const organizationWorkspaceSchema = z.object({
    id: z.number().int(),
    name: z.string().nullable(),
    externalId: z.string().nullable(),
    locale: z.string(),
    // `suspended`: cut off with the whole organization, not put away on its own.
    status: z.enum(['active', 'archived', 'suspended']),
    // `none` until a first Box claims a machine for it.
    machine: z.enum(['none', 'running', 'archiving', 'archived', 'restoring', 'error']),
    createdAt: z.string(),
    lastActiveAt: z.string().nullable(),
    memberCount: z.number().int(),
    coworkerCount: z.number().int(),
    // Spent since its month began and what it can still spend, in millionths of a dollar.
    credit: z.object({ usedMicros: z.number(), leftMicros: z.number(), given: z.boolean() }),
    setup: workspaceSetupSchema.nullable(),
})
export type OrganizationWorkspace = z.infer<typeof organizationWorkspaceSchema>

export const newWorkspaceMemberSchema = z.object({
    email: emailSchema,
    role: workspaceRoleSchema.default('member'),
    boxScope: boxScopeSchema.default('all'),
    notify: z
        .boolean()
        .default(true)
        .describe('False: Rerun sends no email. The person joins by signing in with this address on your address, or with `inviteUrl`, which you pass on yourself.'),
})

const workspaceInvitationSchema = z.object({
    id: z.string(),
    email: z.string(),
    role: workspaceRoleSchema,
    boxScope: boxScopeSchema,
    createdAt: z.string(),
})

const workspaceMemberSchema = z.object({
    userId: z.string(),
    email: z.string().nullable(),
    name: z.string().nullable(),
    role: workspaceRoleSchema,
    boxScope: boxScopeSchema,
})

const invitedMemberSchema = z.object({ email: z.string(), inviteUrl: z.string().nullable() })

export const newBoxSchema = z.object({ name: z.string().trim().min(1).max(60) })

export const newCoworkerSchema = z
    .looseObject({
        name: z.string().trim().min(1).max(60),
        box: z.string().trim().min(1).max(60).describe('The name of a Box of `boxes`, or of one the workspace already has.'),
        soul: z.string().max(50_000).optional().describe('Who the coworker is: its system prompt.'),
    })
    .describe('Every other argument of the MCP tool create_agent is accepted too.')

// Who may install a template of the organization: its own team only, every one of its workspaces, or
// a few of them. Its team installs any of them anywhere in the organization.
export const ORGANIZATION_TEMPLATE_REACHES = ['internal', 'all', 'chosen'] as const
export type OrganizationTemplateReachKind = (typeof ORGANIZATION_TEMPLATE_REACHES)[number]

export const organizationTemplateReachSchema = z
    .discriminatedUnion('kind', [
        z.object({ kind: z.literal('internal') }),
        z.object({ kind: z.literal('all') }),
        z.object({ kind: z.literal('chosen'), workspaceIds: z.array(organizationWorkspaceIdSchema).min(1).max(500) }),
    ])
    .describe('`internal`: your team only; `all`: every workspace of the organization finds it in its library; `chosen`: only `workspaceIds`.')
export type OrganizationTemplateReach = z.infer<typeof organizationTemplateReachSchema>

export const organizationTemplateSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    coworkers: z.array(z.object({ name: z.string(), role: z.string() })),
    // The workspace it was captured from, null once that workspace is deleted.
    sourceWorkspaceId: z.number().int().nullable(),
    reach: organizationTemplateReachSchema,
    // Workspaces that have coworkers installed from it.
    installCount: z.number().int(),
    capturedAt: z.string(),
})
export type OrganizationTemplate = z.infer<typeof organizationTemplateSchema>

export const templateNameSchema = z.string().trim().min(1).max(50)
export const templateDescriptionSchema = z.string().trim().max(500)
const coworkerIdsSchema = z.array(z.guid()).min(1).max(20).describe('Coworkers of the workspace, captured as they are now: their soul, skills, files, schedules and tools.')

export const createOrganizationTemplateSchema = z.object({
    name: templateNameSchema,
    description: templateDescriptionSchema.default(''),
    workspaceId: organizationWorkspaceIdSchema.describe('The workspace of the organization the coworkers are captured from.'),
    coworkerIds: coworkerIdsSchema,
    reach: organizationTemplateReachSchema.default({ kind: 'internal' }),
})
export type CreateOrganizationTemplateInput = z.infer<typeof createOrganizationTemplateSchema>

export const captureOrganizationTemplateSchema = z.object({
    workspaceId: organizationWorkspaceIdSchema.optional().describe('Defaults to the workspace it was captured from.'),
    coworkerIds: coworkerIdsSchema,
})

export const updateOrganizationTemplateSchema = z
    .object({ name: templateNameSchema, description: templateDescriptionSchema, reach: organizationTemplateReachSchema })
    .partial()
    .refine(input => Object.keys(input).length > 0, { message: 'Send at least one field' })

export const templateToInstallSchema = z.object({
    id: z.guid().describe('A template of the organization.'),
    box: z.string().trim().min(1).max(60).optional().describe('The name of the Box its coworkers land in. Defaults to the first Box of the workspace.'),
})

export const installOrganizationTemplatesSchema = z.object({ templates: z.array(templateToInstallSchema).min(1).max(20) })

export const installedOrganizationTemplatesSchema = z.object({
    installed: z.array(z.object({ templateId: z.string(), coworkerIds: z.array(z.string()), alreadyInstalled: z.boolean() })),
})

export const createOrganizationWorkspaceSchema = z.object({
    name: z.string().trim().min(1).max(60),
    locale: z.string().max(10).optional().describe('The language of the workspace, as a language code (`fr`, `es`, `zh-TW`…). Defaults to English.'),
    externalId: externalIdSchema.optional(),
    credits: creditsSchema.optional().describe('Credit moved from the organization to the new workspace.'),
    members: z.array(newWorkspaceMemberSchema).max(50).default([]),
    boxes: z.array(newBoxSchema).max(20).default([]).describe('Created once the machine of the workspace is up: follow `setup`.'),
    coworkers: z.array(newCoworkerSchema).max(50).default([]).describe('Created in their Box once the Boxes are up: follow `setup`.'),
    templates: z.array(templateToInstallSchema).max(20).default([]).describe('Templates of the organization, installed after the Boxes and the coworkers: follow `setup`.'),
    models: workspaceModelSettingsSchema.optional().describe('Models of its own: the entries of your catalogue it may pick (`allowed`, null for all), the one its coworkers start on and its monthly cap in dollars. Left out, it follows your Models page. Owner keys only.'),
})
export type CreateOrganizationWorkspaceInput = z.infer<typeof createOrganizationWorkspaceSchema>

export const createdOrganizationWorkspaceSchema = z.object({
    workspace: organizationWorkspaceSchema,
    members: z.array(invitedMemberSchema),
    // True when `externalId` named a workspace made before: nothing was created.
    replayed: z.boolean(),
    // False when the starting credit could not move: give it again with allocateCredit.
    creditMoved: z.boolean(),
})

export const updateOrganizationWorkspaceSchema = z
    .object({
        name: z.string().trim().min(1).max(60),
        locale: z.string().max(10),
        externalId: externalIdSchema.nullable(),
    })
    .partial()
    .refine(input => Object.keys(input).length > 0, { message: 'Send at least one field' })

export const workspaceListQuerySchema = pageQuery.extend({
    externalId: externalIdSchema.optional(),
    status: z.enum(['active', 'archived', 'suspended']).optional(),
})

export const teamMemberSchema = z.object({ userId: z.string(), email: z.string().nullable(), name: z.string().nullable(), role: teamRoleSchema })
export const teamInvitationSchema = z.object({ id: z.string(), email: z.string(), role: teamRoleSchema, createdAt: z.string(), expiresAt: z.string() })

export const creditMovementSchema = z.object({
    id: z.string(),
    kind: z.enum(['purchase', 'adjustment', 'allocation', 'take_back']),
    micros: z.number(),
    balanceAfterMicros: z.number(),
    workspaceId: z.number().int().nullable(),
    createdAt: z.string(),
})

const creditChangeSchema = z.object({ credits: creditsSchema, requestId: requestIdSchema })

export const workspaceUsageSchema = z.object({
    period: z.object({ start: z.string(), end: z.string() }),
    days: z.array(z.object({ day: z.string(), aiMicros: z.number(), dataMicros: z.number() })),
    bySource: z.array(z.object({ kind: z.enum(['ai', 'data']), source: z.string(), micros: z.number(), calls: z.number() })),
    byCoworker: z.array(z.object({ coworker: z.object({ id: z.string(), name: z.string() }).nullable(), aiMicros: z.number(), dataMicros: z.number() })),
})

export const organizationUsageSchema = z.object({
    workspaces: z.array(z.object({ workspaceId: z.number().int(), name: z.string().nullable(), usedMicros: z.number(), leftMicros: z.number(), spentPerDayMicros: z.number() })),
})

export const boxSummarySchema = z.object({ id: z.string(), name: z.string(), coworkerCount: z.number().int(), createdAt: z.string().nullable() })

export const BOX_ACCESS_LEVELS = ['none', 'use', 'manage'] as const

// What the account tools answer: the same objects as the MCP server of a workspace, documented with
// each tool there.
const toolResultSchema = z.looseObject({})
const toolArgumentsSchema = z.looseObject({}).describe('The arguments of the tool, as its inputSchema lists them.')

export const workspaceToolSchema = z.object({ name: z.string(), description: z.string(), access: z.enum(ORGANIZATION_API_ACCESS), inputSchema: z.looseObject({}) })

export const organizationWebhookSchema = z.object({ id: z.string(), name: z.string(), url: z.string(), events: z.array(z.string()), enabled: z.boolean(), createdAt: z.string() })

const coworkerPath = { ...workspacePath, coworkerId: z.guid() }
const boxPath = { ...workspacePath, boxId: z.guid() }
const memberPath = { ...workspacePath, userId: z.guid() }
const invitationPath = { ...workspacePath, invitationId: z.guid() }
const templatePath = { templateId: z.guid() }

// A picture sent through the API, in base64: the proxy in front of the hub cuts a body past 10 MB,
// so a file of some 6 MB at most. It is cut to its centred square and resized like an upload.
const COWORKER_IMAGE_API_MAX_CHARS = 8_000_000
const imageUploadSchema = z.object({
    contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    data: z.string().min(1).max(COWORKER_IMAGE_API_MAX_CHARS).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Send the file in base64, without a data: prefix'),
})

const coworkerImagesViewSchema = z.object({ images: z.array(organizationCoworkerImageSchema), chiefOfStaffImageUrl: z.string().nullable() })
const coworkerImagePath = { imageId: z.string().min(1).max(64) }

type OperationInput = {
    method: HubMethod
    // Under ORGANIZATION_API_BASE, parameters in braces, each declared in `params`.
    path: `/${string}`
    access: OrganizationApiAccess
    // The tool's description and the OpenAPI summary (its first sentence): the only documentation an
    // AI agent reads, so what is surprising belongs here.
    description: string
    params?: z.ZodRawShape
    query?: z.ZodObject
    body?: z.ZodType
    response: z.ZodType | 'none'
    status?: number
    // Only an owner of the organization may: the team, the brand.
    ownerOnly?: true
    deprecated?: true
    // Runs this account tool in the workspace, its arguments the body: the same code as the workspace's
    // own MCP server, acting as the organization's team.
    accountTool?: string
}

// Also a HubEndpoint, so the hub checks what a route answers against it as it does for the app.
function operation<const O extends OperationInput>(input: O) {
    const { path, status, ...rest } = input
    return {
        ...rest,
        route: path as O['path'],
        path: `${ORGANIZATION_API_BASE}${path}` as `${typeof ORGANIZATION_API_BASE}${O['path']}`,
        status: status ?? (input.response === 'none' ? 204 : 200),
    }
}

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
        description: 'Change what the clients read under the brand: the name of the product, its colour, the support address, the links to the docs, terms, privacy and billing pages, and the full theme. Only the fields sent change; null clears one. Owner keys only.',
        body: updateOrganizationBrandSchema,
        response: organizationViewSchema,
    }),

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
        description: 'Deprecated, does nothing: a workspace the organization runs has no Chief of Staff, so there is no picture to set. Still accepted, and answers the library with `chiefOfStaffImageUrl: null`. Owner keys only.',
        deprecated: true,
        body: z.object({ image: imageUploadSchema.nullable() }),
        response: coworkerImagesViewSchema,
    }),

    listWorkspaces: operation({
        method: 'GET',
        path: '/workspaces',
        access: 'read',
        description: 'List the workspaces of the organization, oldest first, a page at a time. Filter by `externalId` to find the workspace of one of your clients.',
        query: workspaceListQuerySchema,
        response: pageOf(organizationWorkspaceSchema),
    }),
    createWorkspace: operation({
        method: 'POST',
        path: '/workspaces',
        access: 'write',
        description:
            'Create a workspace for a client, with its members, and optionally its Boxes and coworkers. Refused with `workspace_limit_reached` past the quantity paid for: an owner adds workspaces in Billing. With `externalId`, calling again answers the workspace already made (`replayed: true`). Members are invited at once; Boxes and coworkers are created in the background once the machine is up: read `setup` with getWorkspace, or listen to `workspace.ready`.',
        body: createOrganizationWorkspaceSchema,
        response: createdOrganizationWorkspaceSchema,
        status: 201,
    }),
    getWorkspace: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}',
        access: 'read',
        description: 'Read one workspace: its status, its machine, its members and coworkers count, its credit and the state of its setup.',
        params: workspacePath,
        response: organizationWorkspaceSchema,
    }),
    updateWorkspace: operation({
        method: 'PATCH',
        path: '/workspaces/{workspaceId}',
        access: 'write',
        description: 'Rename a workspace, change its language or the external id it is found by. Only the fields sent change.',
        params: workspacePath,
        body: updateOrganizationWorkspaceSchema,
        response: organizationWorkspaceSchema,
    }),
    archiveWorkspace: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/archive',
        access: 'write',
        description: 'Put a workspace away: its people lose access and its machine is archived, nothing is deleted. It stops counting against the quantity paid for.',
        params: workspacePath,
        response: organizationWorkspaceSchema,
    }),
    restoreWorkspace: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/restore',
        access: 'write',
        description: 'Bring an archived workspace back, while the quantity paid for leaves room for it.',
        params: workspacePath,
        response: organizationWorkspaceSchema,
    }),
    deleteWorkspace: operation({
        method: 'DELETE',
        path: '/workspaces/{workspaceId}',
        access: 'write',
        description: 'Delete a workspace and everything in it: its coworkers, their memory, its files and its machine. Its unspent credit goes back to the organization. Refused while a coworker is running. Requires confirm: true.',
        params: workspacePath,
        query: z.object({ confirm: confirmation }),
        response: 'none',
    }),

    listWorkspaceMembers: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/members',
        access: 'read',
        description: 'List the people of a workspace and the invitations still pending. Your own team never shows in it.',
        params: workspacePath,
        response: z.object({ members: z.array(workspaceMemberSchema), invitations: z.array(workspaceInvitationSchema) }),
    }),
    addWorkspaceMember: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/members',
        access: 'write',
        description:
            'Invite a person into a workspace. They join by signing in with this address on your address, or through `inviteUrl`. With `notify: false`, Rerun sends no email: you tell them yourself. Inviting an address already pending updates its role and scope.',
        params: workspacePath,
        body: newWorkspaceMemberSchema,
        response: invitedMemberSchema,
        status: 201,
    }),
    updateWorkspaceMember: operation({
        method: 'PATCH',
        path: '/workspaces/{workspaceId}/members/{userId}',
        access: 'write',
        description: 'Change the role of a member (`admin` runs the workspace, `member` uses it) or the Boxes they see (`boxScope`). A workspace always keeps one admin.',
        params: memberPath,
        body: z
            .object({ role: workspaceRoleSchema, boxScope: boxScopeSchema })
            .partial()
            .refine(input => input.role !== undefined || input.boxScope !== undefined, { message: 'Send a role or a boxScope' }),
        response: 'none',
    }),
    removeWorkspaceMember: operation({
        method: 'DELETE',
        path: '/workspaces/{workspaceId}/members/{userId}',
        access: 'write',
        description: 'Take a person out of a workspace. Their account stays: a workspace of their own is opened for them when they have none.',
        params: memberPath,
        response: 'none',
    }),
    resendWorkspaceInvitation: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/invitations/{invitationId}/resend',
        access: 'write',
        description: 'Send a pending invitation again, valid seven more days from now.',
        params: invitationPath,
        query: z.object({ notify: queryBoolean().default(true).describe('False: extend it without an email, and read the link in `inviteUrl`.') }),
        response: invitedMemberSchema,
    }),
    revokeWorkspaceInvitation: operation({
        method: 'DELETE',
        path: '/workspaces/{workspaceId}/invitations/{invitationId}',
        access: 'write',
        description: 'Cancel a pending invitation: its link stops working.',
        params: invitationPath,
        response: 'none',
    }),

    listBoxes: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/boxes',
        access: 'read',
        description: 'List the Boxes of a workspace. A Box groups the coworkers of a team, a client or a project on the board; it holds no machine nor data of its own.',
        params: workspacePath,
        response: z.object({ boxes: z.array(boxSummarySchema) }),
    }),
    createBoxes: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/boxes',
        access: 'write',
        description: 'Create one Box per name, in the order they read on the board. The first Box of a workspace also claims its machine, which takes a few seconds.',
        params: workspacePath,
        body: z.object({ names: z.array(z.string().trim().min(1).max(60)).min(1).max(20) }),
        response: toolResultSchema,
        status: 201,
        accountTool: 'create_boxes',
    }),
    renameBox: operation({
        method: 'PATCH',
        path: '/workspaces/{workspaceId}/boxes/{boxId}',
        access: 'write',
        description: 'Rename a Box.',
        params: boxPath,
        body: z.object({ name: z.string().trim().min(1).max(60) }),
        response: toolResultSchema,
        accountTool: 'rename_box',
    }),
    deleteBox: operation({
        method: 'DELETE',
        path: '/workspaces/{workspaceId}/boxes/{boxId}',
        access: 'write',
        description: 'Delete a Box. It has to be empty: move or delete its coworkers first. Requires confirm: true.',
        params: boxPath,
        query: z.object({ confirm: confirmation }),
        response: toolResultSchema,
        accountTool: 'delete_box',
    }),
    listBoxMembers: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/boxes/{boxId}/members',
        access: 'read',
        description: 'Who reaches a Box and how: `manage` changes its coworkers, `use` talks to them. Admins manage every Box; a member with `boxScope: all` uses every Box open to the workspace.',
        params: boxPath,
        response: z.object({ members: z.array(z.object({ userId: z.string(), access: z.enum(BOX_ACCESS_LEVELS) })) }),
    }),
    setBoxMemberAccess: operation({
        method: 'PUT',
        path: '/workspaces/{workspaceId}/boxes/{boxId}/members/{userId}',
        access: 'write',
        description: 'Give a member of the workspace `use` or `manage` on a Box, or take it back with `none`. Admins already manage every Box.',
        params: { ...boxPath, userId: z.guid() },
        body: z.object({ access: z.enum(BOX_ACCESS_LEVELS) }),
        response: 'none',
    }),

    listCoworkers: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/coworkers',
        access: 'read',
        description: 'List the coworkers of a workspace: id, name, handle, description and Box.',
        params: workspacePath,
        query: z.object({ spaceId: z.guid().optional().describe('Only the coworkers of this Box.') }),
        response: toolResultSchema,
        accountTool: 'list_agents',
    }),
    getCoworker: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/coworkers/{coworkerId}',
        access: 'read',
        description: 'Read one coworker whole: its SOUL, what it runs on, its tools, skills, scheduled tasks and apps.',
        params: coworkerPath,
        response: toolResultSchema,
        accountTool: 'get_agent',
    }),
    createCoworker: operation({
        method: 'POST',
        path: '/workspaces/{workspaceId}/coworkers',
        access: 'write',
        description: 'Create a coworker in a Box (`spaceId`), with its name and SOUL. Takes every argument of the MCP tool create_agent.',
        params: workspacePath,
        body: toolArgumentsSchema,
        response: toolResultSchema,
        status: 201,
        accountTool: 'create_agent',
    }),
    updateCoworker: operation({
        method: 'PATCH',
        path: '/workspaces/{workspaceId}/coworkers/{coworkerId}',
        access: 'write',
        description: 'Change a coworker: its name, SOUL, model, tools or Box, or switch it off and on (`active`). Takes every argument of the MCP tool update_agent.',
        params: coworkerPath,
        body: toolArgumentsSchema,
        response: toolResultSchema,
        accountTool: 'update_agent',
    }),
    deleteCoworker: operation({
        method: 'DELETE',
        path: '/workspaces/{workspaceId}/coworkers/{coworkerId}',
        access: 'write',
        description: 'Delete a coworker with its memory, skills and conversations. Requires confirm: true.',
        params: coworkerPath,
        query: z.object({ confirm: confirmation }),
        response: toolResultSchema,
        accountTool: 'delete_agent',
    }),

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
        description: 'Read what the clients of your workspaces may do by default: each feature on or off, and how much of a coworker (its instructions, skills, memory and tools) they reach with `coworkerConfig` (`edit`, `view` or `hidden`). A workspace with no settings of its own follows these.',
        response: z.object({ settings: workspaceSettingsSchema }),
    }),
    updateAccessDefaults: operation({
        method: 'PUT',
        path: '/access',
        access: 'write',
        description: 'Replace the default access of your clients: every workspace that follows the defaults takes the change at once. A closed feature disappears from the app of the client and the hub refuses it; your own team keeps everything. `coworkerConfig: hidden` also closes `computer`, `shareLinks` and `apiKeys`.',
        body: z.object({ settings: workspaceSettingsSchema }),
        response: z.object({ settings: workspaceSettingsSchema }),
    }),
    getWorkspaceAccess: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/access',
        access: 'read',
        description: 'Read what the client of one workspace may do: `followsDefaults` is true while it has no settings of its own.',
        params: workspacePath,
        response: z.object({ followsDefaults: z.boolean(), settings: workspaceSettingsSchema }),
    }),
    updateWorkspaceAccess: operation({
        method: 'PUT',
        path: '/workspaces/{workspaceId}/access',
        access: 'write',
        description: 'Give one workspace settings of its own, or `settings: null` to put it back on your defaults.',
        params: workspacePath,
        body: z.object({ settings: workspaceSettingsSchema.nullable() }),
        response: z.object({ followsDefaults: z.boolean(), settings: workspaceSettingsSchema }),
    }),

    getModels: operation({
        method: 'GET',
        path: '/models',
        access: 'read',
        description: 'Read where the coworkers of your workspaces get their models: `rerun_credit` (the credit you hand out) or `own_key` (your OpenRouter key, called by Rerun for them; the credit then only pays for paid data), the last 4 characters of the key, your `catalog` and the default monthly cap of a workspace in dollars. The catalogue starts with the three Rerun tiers (`rerun-fast`, `rerun-max`, `rerun-smart`), then your own OpenRouter models; a null `name`, `description` or `model` on a tier is Rerun\'s own. On the credit, your clients pick from the three tiers on Rerun\'s models. `tiers` repeats the models of the tiers for clients written before the catalogue.',
        response: organizationModelsSchema,
    }),
    updateModels: operation({
        method: 'PATCH',
        path: '/models',
        access: 'write',
        ownerOnly: true,
        description: 'Change where your clients\' models come from. `key` sets your OpenRouter key (checked with OpenRouter first, never returned) or removes it with null, which puts every workspace without a key of its own back on the credit. `catalog` replaces your catalogue: each entry has an `id` your clients\' coworkers are pinned on (lowercase letters, digits, dots and dashes), a `name`, a short `description` and an OpenRouter `model`, checked against OpenRouter\'s list, which also gives its context window. The three tiers always stay first, whatever you send. `tiers` only changes the model behind `fast`, `balanced` and `smart` (null keeps Rerun\'s). `monthlyCapUsd` stops a workspace that follows your defaults for the rest of the calendar month once it spent that much on a key. Owner keys only.',
        body: updateOrganizationModelsSchema,
        response: organizationModelsSchema,
    }),
    getWorkspaceModels: operation({
        method: 'GET',
        path: '/workspaces/{workspaceId}/models',
        access: 'read',
        description: 'Read the models of one workspace: `settings` null while it follows your Models page, else the entries of your catalogue it may pick (`allowed`, null for all), its default model and its monthly cap. Also the last 4 characters of its own OpenRouter key, why OpenRouter refused it if it did, and what it spent on a key since the month began, in dollars.',
        params: workspacePath,
        response: workspaceModelsSchema,
    }),
    updateWorkspaceModels: operation({
        method: 'PUT',
        path: '/workspaces/{workspaceId}/models',
        access: 'write',
        ownerOnly: true,
        description: 'Give one workspace models of its own (`settings`), or `settings: null` to put it back on your Models page. `key` gives it its own OpenRouter key, which pays for its models instead of yours (checked with OpenRouter first, never returned, never reaches the client), or removes it with null. Either may be left out. A model it is not allowed is refused by Rerun and leaves its pickers. A new default model is set on its machine first: a machine that does not answer refuses the change, try again once it is up. Owner keys only.',
        params: workspacePath,
        body: updateWorkspaceModelsSchema,
        response: workspaceModelsSchema,
    }),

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
