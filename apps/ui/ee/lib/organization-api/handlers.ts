import 'server-only'
import { COWORKER_IMAGE_LIMIT, EMPTY_THEME, ownAiData, rolePermissions, withUnsentFeaturesOf, parseCoworkerImageLibrary, parseMachineSize, workspaceSetupSchema, type OrganizationApi, type OrganizationCoworkerImage, type OrganizationOperationName, type OrganizationView, type OrganizationWorkspace, type WorkspaceSetup } from '@rerun/contracts'
import { listWorkspaceRegions } from '@rerun/cloud/engines'
import type { z } from 'zod'

import { workspaceActor } from '@/app/api/_auth/access'
import { AuthorizationError } from '@/app/api/_auth/errors'
import type { WorkspaceRole } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { resolveWorkspaceRole } from '@/app/api/_services/roles.service'
import { createOrganizationRole, deleteOrganizationRole, listOrganizationRoles, listOrganizationWorkspaceRoles, updateOrganizationRole } from '@/ee/services/organization-roles.service'
import { roleLabelOf } from '@/lib/auth/role-permissions'
import { changeMemberBoxScope } from '@/app/api/_services/members.service'
import { grantSpaceAccess, listSpaceGrants, revokeSpaceAccess } from '@/app/api/_services/space-access.service'
import { getCreditUsage } from '@/ee/services/credit-usage.service'
import type { OrganizationApiKey } from '@/ee/services/organization-api-keys.service'
import { countActiveWorkspaces, readOrganization, readOrganizationWorkspaces, requireOrganizationWorkspace, type OrganizationContext, type OrganizationWorkspaceRow } from '@/ee/services/organization-context.service'
import { allocateOrganizationCredit, loadOrganizationCredit, reserveBalanceMicros, takeBackOrganizationCredit } from '@/ee/services/organization-credit.service'
import { inviteOrganizationWorkspaceMember, listOrganizationWorkspaceMembers, pendingInvitationUrl, removeOrganizationWorkspaceMember, resendOrganizationWorkspaceInvitation, revokeOrganizationWorkspaceInvitation, setOrganizationWorkspaceMemberRole } from '@/ee/services/organization-members.service'
import { hostCoworkerImage, readCoworkerImageLibrary, writeCoworkerImageLibrary } from '@/ee/services/organization-coworker-images.service'
import { brandSettingsOf, saveOrganizationBrand } from '@/ee/services/organization-settings.service'
import { addOrganizationDomain, checkOrganizationDomain, listOrganizationDomains, removeOrganizationDomain } from '@/ee/services/organization-domains.service'
import { checkOrganizationEmailDomain, removeOrganizationEmailDomain, setOrganizationEmailDomain } from '@/ee/services/organization-email-domain.service'
import { BRAND_ICON_MIN } from '@/ee/components/organization/input'
import { fetchLogoBytes, rasterizeVectorLogo } from '@/lib/workspace/fetch-logo'
import { safeSharp } from '@/lib/images/safe-sharp'
import { saveOrganizationTheme } from '@/ee/services/organization-theme.service'
import { forgetOrganizationBrands, storedTheme } from '@/ee/services/organization-brand.service'
import { assignAiProfile, createAiProfile, deleteAiProfile, listAiProfiles, updateAiProfile } from '@/ee/services/organization-ai-profiles.service'
import { createModelKey, deleteModelKey, listModelKeys, updateModelKey } from '@/ee/services/organization-model-keys.service'
import { loadOrganizationModels, saveOrganizationModels } from '@/ee/services/organization-models.service'
import { assignAccessProfile, createAccessProfile, deleteAccessProfile, listAccessProfiles, requireAccessProfile, updateAccessProfile } from '@/ee/services/organization-access-profiles.service'
import { loadOrganizationDefaults, loadWorkspaceAccess, saveOrganizationDefaults, saveWorkspaceAccess } from '@/ee/services/organization-workspace-access.service'
import { loadOrganizationAiData, loadWorkspaceAiDataFor, saveOrganizationAiData, saveWorkspaceAiDataFor } from '@/ee/services/organization-ai-data.service'
import { checkWorkspaceModelSettings, loadWorkspaceModels, saveWorkspaceModels, type WorkspaceModelsView } from '@/ee/services/organization-workspace-models.service'
import { addWorkspaceAiConnection, deleteWorkspaceAiConnection, replaceWorkspaceAiConnectionKey } from '@/ee/services/organization-ai-connections.service'
import { createOrganizationWebhook, deleteOrganizationWebhook, listOrganizationWebhooks } from '@/ee/services/organization-webhooks.service'
import { inviteTeamMember, listOrganizationTeam, removeTeamMember, revokeTeamInvitation } from '@/ee/services/organization-team.service'
import {
    archiveOrganizationWorkspace,
    createOrganizationWorkspaceFor,
    deleteOrganizationWorkspace,
    restoreOrganizationWorkspace,
    summarizeOrganizationWorkspaces,
    updateOrganizationWorkspaceDetails,
    type OrganizationWorkspaceSummary,
} from '@/ee/services/organization-workspaces.service'
import { resizeOrganizationWorkspace } from '@/ee/services/organization-machines.service'
import { organizationWorkspaceStatus } from '@/ee/lib/organizations/workspace-state'
import { AppError, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'
import { keyAllows } from '@/lib/mcp/key-access'
import { randomUuid } from '@/lib/random-uuid'
import { selectAll } from '@/supabase/supabase-helpers'
import { quotePaidWorkspaces, readBillingView, setAutoTopUp, setPaidWorkspaces } from './billing'
import { OrganizationApiFailure } from './errors'
import { SETUP_STALE_AFTER_MS, startWorkspaceSetup, stoppedSetup } from './setup'
import { addLibraryTemplate, listLibraryTemplates } from '@/ee/services/organization-library-templates.service'
import { listTemplateInstalls, startTemplateInstalls } from '@/ee/services/organization-template-installs.service'
import { createOrganizationTemplate, deleteOrganizationTemplate, installOrganizationTemplates, listOrganizationTemplates, loadOrganizationTemplate, recaptureOrganizationTemplate, toApiTemplate, updateOrganizationTemplate } from '@/ee/services/organization-templates.service'
import { keyReachOf, ORGANIZATION_AUDIT_CALL, runAccountTool, WORKSPACE_TOOL_DEFS, workspaceToolAccess } from './workspace-tools'

const BY_ORGANIZATION = ORGANIZATION_AUDIT_CALL.by

export type OrganizationApiCall = { ctx: OrganizationContext; key: OrganizationApiKey }

type Op<N extends OrganizationOperationName> = OrganizationApi[N]
type ParamsOf<O> = O extends { params: infer P extends z.ZodRawShape } ? z.output<z.ZodObject<P>> : Record<string, never>
type QueryOf<O> = O extends { query: infer Q extends z.ZodType } ? z.output<Q> : Record<string, never>
type BodyOf<O> = O extends { body: infer B extends z.ZodType } ? z.output<B> : undefined
type ResultOf<O> = O extends { response: infer R extends z.ZodType } ? z.input<R> : void

export type OperationInput<N extends OrganizationOperationName> = { params: ParamsOf<Op<N>>; query: QueryOf<Op<N>>; body: BodyOf<Op<N>> }

type Handler<N extends OrganizationOperationName> = (call: OrganizationApiCall, input: OperationInput<N>) => Promise<ResultOf<Op<N>>>

// A refusal a service folds into its result, thrown the way every other one is.
function settled(change: { ok: true } | ActionFailure | { ok: false; code: ErrorCode } | { ok: false; error: string }): void {
    if (change.ok) return
    if ('code' in change && change.code) throw new AppError(change.code, 'params' in change ? change.params : undefined)
    throw new Error('error' in change ? change.error : 'The change failed')
}

async function organizationView(ctx: OrganizationContext): Promise<OrganizationView> {
    const { organization } = ctx
    const [used, balanceMicros] = await Promise.all([countActiveWorkspaces(ctx.supabase, organization.id), reserveBalanceMicros(ctx.supabase, organization.id)])
    return {
        id: organization.id,
        name: organization.name,
        slug: organization.slug,
        status: organization.status === 'active' ? 'active' : 'suspended',
        brand: {
            name: organization.name,
            color: organization.color,
            iconUrl: organization.icon_url,
            supportEmail: organization.support_email,
            docsUrl: organization.docs_url,
            termsUrl: organization.terms_url,
            privacyUrl: organization.privacy_url,
            billingUrl: organization.billing_url,
            theme: storedTheme(organization.theme),
        },
        workspaces: { used, max: organization.max_workspaces },
        credit: { balanceMicros },
    }
}

// A setup whose task died without ending it (killed, never started) reads as failed once nothing has
// been written to it for longer than the task can last.
function setupOf(value: unknown): WorkspaceSetup | null {
    const parsed = workspaceSetupSchema.safeParse(value)
    if (!parsed.success) return null
    const setup = parsed.data
    const ended = setup.status === 'ready' || setup.status === 'failed'
    return !ended && Date.now() - Date.parse(setup.updatedAt) > SETUP_STALE_AFTER_MS ? stoppedSetup(setup) : setup
}

function workspaceView(row: OrganizationWorkspaceRow, summary: OrganizationWorkspaceSummary, organizationAiData: unknown): OrganizationWorkspace {
    return {
        id: row.id,
        name: row.name,
        externalId: row.external_id,
        locale: row.locale,
        status: summary.status,
        machine: summary.machine,
        machineSize: parseMachineSize(row.machine_size),
        createdAt: row.created_at,
        lastActiveAt: row.last_active_at,
        memberCount: summary.memberCount,
        coworkerCount: summary.coworkerCount,
        credit: { usedMicros: summary.usedMicros, leftMicros: summary.leftMicros, given: summary.creditGiven },
        setup: setupOf(row.organization_setup),
        region: row.region,
        aiData: ownAiData(row.ai_data, organizationAiData),
    }
}

async function readWorkspace(ctx: OrganizationContext, workspaceId: number): Promise<OrganizationWorkspace> {
    const row = await requireOrganizationWorkspace(ctx, workspaceId)
    const [summary] = await summarizeOrganizationWorkspaces(ctx.supabase, ctx.organization.id, [row])
    return workspaceView(row, summary, ctx.organization.ai_data)
}

async function invitationUrl(ctx: OrganizationContext, workspaceId: number, email: string): Promise<string | null> {
    return pendingInvitationUrl(ctx, workspaceId, email).catch(() => null)
}

// Read again right before each write: the library in `ctx` is as old as the request, and an upload
// takes long enough for another call to change it meanwhile.
const freshLibrary = (ctx: OrganizationContext) => readCoworkerImageLibrary(ctx.supabase, ctx.organization.id)
const imageFile = ({ data, contentType }: { data: string; contentType: string }) => ({ bytes: new Uint8Array(Buffer.from(data, 'base64')), type: contentType })

// A link is downloaded like a workspace logo (public addresses only) and a vector drawn at the icon's
// size; the hosting then checks it like an upload of the console.
async function brandIconFile(icon: { url: string } | { data: string; contentType: string }): Promise<File> {
    if ('data' in icon) return new File([Buffer.from(icon.data, 'base64')], 'icon', { type: icon.contentType })
    const fetched = await fetchLogoBytes(icon.url)
    if (!fetched.ok) throw new AppError(fetched.code ?? 'noLogoFound', fetched.params)
    const bytes = await rasterizeVectorLogo(fetched.bytes, BRAND_ICON_MIN)
    const format = (await (await safeSharp(bytes)).metadata().catch(() => null))?.format
    return new File([Buffer.from(bytes)], 'icon', { type: format ? `image/${format}` : 'application/octet-stream' })
}

function libraryImage(library: OrganizationCoworkerImage[], imageId: string) {
    const image = library.find(candidate => candidate.id === imageId)
    if (!image) throw new AppError('coworkerImageNotFound')
    return image
}

const coworkerTool = (call: OrganizationApiCall, workspaceId: number, name: string, args: Record<string, unknown>) => runAccountTool(call.ctx, call.key.access, workspaceId, name, args) as Promise<Record<string, unknown>>

// The API answers what its schema says, without the catalogue the console draws the section with.
async function workspaceModelsView(ctx: OrganizationContext, workspaceId: number, { settings, keyHint, keyError, spentThisMonthUsd }: WorkspaceModelsView) {
    const profile = (await listAiProfiles(ctx)).find(candidate => candidate.workspaceIds.includes(workspaceId))
    return { profile: profile ? { id: profile.id, name: profile.name } : null, settings, keyHint, keyError, spentThisMonthUsd }
}

export const ORGANIZATION_HANDLERS: { [N in OrganizationOperationName]: Handler<N> } = {
    getOrganization: async ({ ctx }) => organizationView(ctx),

    getBilling: async ({ ctx }) => readBillingView(ctx),
    quotePaidWorkspaces: async ({ ctx }, { query }) => quotePaidWorkspaces(ctx, query.workspaces),
    setPaidWorkspaces: async ({ ctx }, { body }) => setPaidWorkspaces(ctx, body.workspaces),
    setAutoTopUp: async ({ ctx }, { body }) => setAutoTopUp(ctx, body),

    updateOrganizationBrand: async ({ ctx }, { body }) => {
        const { theme, icon, ...sent } = body
        const iconFile = icon ? await brandIconFile(icon) : null
        if (Object.keys(sent).length > 0 || iconFile) {
            const fields = brandSettingsOf(ctx.organization).fields
            await saveOrganizationBrand(ctx, { ...fields, ...Object.fromEntries(Object.entries(sent).map(([field, value]) => [field, value ?? ''])) }, iconFile)
        }
        if (theme !== undefined) await saveOrganizationTheme(ctx, theme ?? EMPTY_THEME)
        const { data: organization, error } = await readOrganization(ctx.supabase, ctx.organization.id)
        if (error || !organization) throw new Error(error?.message ?? 'The organization could not be read')
        return organizationView({ ...ctx, organization })
    },

    getDomains: async ({ ctx }) => listOrganizationDomains(ctx),
    addDomain: async ({ ctx }, { body }) => {
        await addOrganizationDomain(ctx, body.hostname, body.kind)
        return listOrganizationDomains(ctx)
    },
    checkDomain: async ({ ctx }, { params }) => {
        await checkOrganizationDomain(ctx, params.domainId)
        return listOrganizationDomains(ctx)
    },
    removeDomain: async ({ ctx }, { params }) => {
        await removeOrganizationDomain(ctx, params.domainId)
        return listOrganizationDomains(ctx)
    },
    setEmailDomain: async ({ ctx }, { params, body }) => {
        await setOrganizationEmailDomain(ctx, body.domain, params.purpose)
        return listOrganizationDomains(ctx)
    },
    checkEmailDomain: async ({ ctx }, { params }) => {
        await checkOrganizationEmailDomain(ctx, params.purpose)
        return listOrganizationDomains(ctx)
    },
    removeEmailDomain: async ({ ctx }, { params }) => {
        await removeOrganizationEmailDomain(ctx, params.purpose)
        return listOrganizationDomains(ctx)
    },

    listCoworkerImages: async ({ ctx }) => ({ images: parseCoworkerImageLibrary(ctx.organization.coworker_images), chiefOfStaffImageUrl: ctx.organization.chief_of_staff_image_url }),
    addCoworkerImage: async ({ ctx }, { body }) => {
        if ((await freshLibrary(ctx)).length >= COWORKER_IMAGE_LIMIT) throw new AppError('coworkerImageLimit', { max: COWORKER_IMAGE_LIMIT })
        const image = { id: randomUuid(), name: body.name, url: await hostCoworkerImage(ctx.supabase, ctx.organization.id, 'library', imageFile(body)) }
        await writeCoworkerImageLibrary(ctx.supabase, ctx.organization.id, [...(await freshLibrary(ctx)), image])
        return image
    },
    renameCoworkerImage: async ({ ctx }, { params, body }) => {
        const library = await freshLibrary(ctx)
        const renamed = { ...libraryImage(library, params.imageId), name: body.name }
        await writeCoworkerImageLibrary(
            ctx.supabase,
            ctx.organization.id,
            library.map(image => (image.id === renamed.id ? renamed : image)),
        )
        return renamed
    },
    removeCoworkerImage: async ({ ctx }, { params }) => {
        const library = await freshLibrary(ctx)
        libraryImage(library, params.imageId)
        await writeCoworkerImageLibrary(
            ctx.supabase,
            ctx.organization.id,
            library.filter(image => image.id !== params.imageId),
        )
    },
    setChiefOfStaffImage: async ({ ctx }, { body }) => {
        const url = body.image ? await hostCoworkerImage(ctx.supabase, ctx.organization.id, 'chief-of-staff', imageFile(body.image)) : null
        const { error } = await ctx.supabase.from('organizations').update<Database['public']['Tables']['organizations']['Update']>({ chief_of_staff_image_url: url }).eq('id', ctx.organization.id)
        if (error) throw new Error(error.message)
        forgetOrganizationBrands()
        return { images: await freshLibrary(ctx), chiefOfStaffImageUrl: url }
    },

    listWorkspaces: async ({ ctx }, { query }) => {
        const rows = (await readOrganizationWorkspaces(ctx)).filter(row => (query.externalId === undefined || row.external_id === query.externalId) && (query.status === undefined || organizationWorkspaceStatus(row) === query.status))
        let start = 0
        if (query.cursor !== undefined) {
            const after = rows.findIndex(row => String(row.id) === query.cursor)
            if (after < 0) throw new OrganizationApiFailure(400, 'invalid_request', 'This cursor does not name a workspace of the list: start again without it.')
            start = after + 1
        }
        const page = rows.slice(start, start + query.limit)
        const summaries = await summarizeOrganizationWorkspaces(ctx.supabase, ctx.organization.id, page)
        const more = start + query.limit < rows.length
        return { data: page.map((row, index) => workspaceView(row, summaries[index], ctx.organization.ai_data)), nextCursor: more && page.length > 0 ? String(page[page.length - 1].id) : null }
    },

    listRegions: async () => ({ regions: (await listWorkspaceRegions()).map(({ id, country, city, timeZone, available }) => ({ id, country, city, timeZone, available })) }),

    createWorkspace: async ({ ctx }, { body }) => {
        // Models of its own spend the organization's money, as on the Models page: an owner's key, and
        // checked against the catalogue before anything is made.
        const models = body.models ? await checkWorkspaceModelSettings(ctx, body.models) : null
        const created = await createOrganizationWorkspaceFor(ctx, { name: body.name, locale: body.locale, externalId: body.externalId ?? null, region: body.region ?? null, aiData: body.aiData ?? null, members: body.members }, body.credits ? { credits: body.credits, requestId: randomUuid() } : null)
        if (!created.replayed && models) await saveWorkspaceModels(ctx, created.workspaceId, { settings: models })
        if (!created.replayed && (body.boxes.length > 0 || body.coworkers.length > 0 || body.templates.length > 0)) await startWorkspaceSetup(ctx, created.workspaceId, { boxes: body.boxes, coworkers: body.coworkers, templates: body.templates })
        const members = await Promise.all(created.invited.map(async email => ({ email, inviteUrl: await invitationUrl(ctx, created.workspaceId, email) })))
        return { workspace: await readWorkspace(ctx, created.workspaceId), members, replayed: created.replayed, creditMoved: !created.creditFailed }
    },

    getWorkspace: async ({ ctx }, { params }) => readWorkspace(ctx, params.workspaceId),

    updateWorkspace: async ({ ctx }, { params, body }) => {
        await updateOrganizationWorkspaceDetails(ctx, params.workspaceId, body)
        return readWorkspace(ctx, params.workspaceId)
    },

    archiveWorkspace: async ({ ctx }, { params }) => {
        await archiveOrganizationWorkspace(ctx, params.workspaceId)
        return readWorkspace(ctx, params.workspaceId)
    },

    restoreWorkspace: async ({ ctx }, { params }) => {
        await restoreOrganizationWorkspace(ctx, params.workspaceId)
        return readWorkspace(ctx, params.workspaceId)
    },

    resizeWorkspace: async ({ ctx }, { params, body }) => {
        await resizeOrganizationWorkspace(ctx, params.workspaceId, body.size, randomUuid())
        return readWorkspace(ctx, params.workspaceId)
    },

    deleteWorkspace: async ({ ctx }, { params }) => {
        await deleteOrganizationWorkspace(ctx, params.workspaceId)
    },

    listWorkspaceMembers: async ({ ctx }, { params }) => {
        const { members, invites, roles } = await listOrganizationWorkspaceMembers(ctx, params.workspaceId)
        const names = new Map(roles.map(role => [role.id, roleLabelOf(role)]))
        const roleOf = ({ role, roleId }: { role: WorkspaceRole; roleId: string | null }) => ({ role, roleId: roleId ?? null, roleName: roleId ? (names.get(roleId) ?? null) : null })
        return {
            members: members.map(member => ({ userId: member.userId, email: member.email, name: member.name, ...roleOf(member), boxScope: member.boxScope })),
            invitations: invites.map(invite => ({ id: invite.id, email: invite.email, ...roleOf(invite), boxScope: invite.boxScope, createdAt: invite.createdAt })),
        }
    },

    addWorkspaceMember: async ({ ctx }, { params, body }) => {
        settled(await inviteOrganizationWorkspaceMember(ctx, params.workspaceId, body.email, body.roleId ?? body.role, body.boxScope, { notify: body.notify }))
        return { email: body.email, inviteUrl: await invitationUrl(ctx, params.workspaceId, body.email) }
    },

    updateWorkspaceMember: async ({ ctx }, { params, body }) => {
        await requireOrganizationWorkspace(ctx, params.workspaceId)
        const roleRef = body.roleId ?? body.role
        // Refused before the role is written, so a refusal leaves the member as they were.
        if (roleRef !== undefined && body.boxScope !== undefined) {
            const next = await resolveWorkspaceRole(ctx.supabase, params.workspaceId, roleRef)
            if (next ? rolePermissions(next).has('boxes.manageAll') : roleRef === 'admin') throw new AppError('adminsReachEveryBox')
        }
        if (roleRef !== undefined) settled(await setOrganizationWorkspaceMemberRole(ctx, params.workspaceId, params.userId, roleRef))
        if (body.boxScope !== undefined) settled(await changeMemberBoxScope(ctx.supabase, params.workspaceId, params.userId, body.boxScope, BY_ORGANIZATION))
    },

    removeWorkspaceMember: async ({ ctx }, { params }) => {
        settled(await removeOrganizationWorkspaceMember(ctx, params.workspaceId, params.userId))
    },

    resendWorkspaceInvitation: async ({ ctx }, { params, query }) => {
        const result = await resendOrganizationWorkspaceInvitation(ctx, params.workspaceId, params.invitationId, { notify: query.notify })
        settled(result)
        const { invites } = await listOrganizationWorkspaceMembers(ctx, params.workspaceId)
        const email = invites.find(invite => invite.id === params.invitationId)?.email ?? ''
        return { email, inviteUrl: result.ok && result.inviteUrl ? result.inviteUrl : await invitationUrl(ctx, params.workspaceId, email) }
    },

    revokeWorkspaceInvitation: async ({ ctx }, { params }) => {
        settled(await revokeOrganizationWorkspaceInvitation(ctx, params.workspaceId, params.invitationId))
    },

    listBoxes: async ({ ctx }, { params }) => {
        await requireOrganizationWorkspace(ctx, params.workspaceId)
        const [{ data: spaces, error }, { data: agents, error: agentsError }] = await Promise.all([
            selectAll(ctx.supabase, 'spaces', ['id', 'name', 'created_at'] as const, { workspace_id: params.workspaceId }, { column: 'created_at', ascending: true }),
            selectAll(ctx.supabase, 'agents', ['space_id'] as const, { workspace_id: params.workspaceId, kind: 'coworker' }),
        ])
        if (error ?? agentsError) throw new Error((error ?? agentsError)?.message)
        const counts = Map.groupBy(agents ?? [], agent => agent.space_id)
        return { boxes: (spaces ?? []).map(space => ({ id: space.id, name: space.name ?? 'Box', coworkerCount: counts.get(space.id)?.length ?? 0, createdAt: space.created_at })) }
    },

    createBoxes: async (call, { params, body }) => coworkerTool(call, params.workspaceId, 'create_boxes', { names: body.names }),
    renameBox: async (call, { params, body }) => coworkerTool(call, params.workspaceId, 'rename_box', { spaceId: params.boxId, name: body.name }),
    deleteBox: async (call, { params }) => coworkerTool(call, params.workspaceId, 'delete_box', { spaceId: params.boxId, confirm: true }),

    listBoxMembers: async ({ ctx }, { params }) => {
        await requireOrganizationWorkspace(ctx, params.workspaceId)
        const grants = await listSpaceGrants(ctx.supabase, params.workspaceId, params.boxId)
        if (!grants) throw new AuthorizationError('boxNotFound')
        return { members: grants }
    },

    setBoxMemberAccess: async ({ ctx }, { params, body }) => {
        await requireOrganizationWorkspace(ctx, params.workspaceId)
        if (body.access === 'none') settled(await revokeSpaceAccess(ctx.supabase, params.workspaceId, params.boxId, params.userId, BY_ORGANIZATION))
        else settled(await grantSpaceAccess(ctx.supabase, { workspaceId: params.workspaceId, spaceId: params.boxId, grantor: ctx.userId, by: BY_ORGANIZATION }, [params.userId], body.access))
    },

    listCoworkers: async (call, { params, query }) => coworkerTool(call, params.workspaceId, 'list_agents', query.spaceId ? { spaceId: query.spaceId } : {}),
    getCoworker: async (call, { params }) => coworkerTool(call, params.workspaceId, 'get_agent', { agentId: params.coworkerId }),
    createCoworker: async (call, { params, body }) => coworkerTool(call, params.workspaceId, 'create_agent', body),
    updateCoworker: async (call, { params, body }) => coworkerTool(call, params.workspaceId, 'update_agent', { ...body, agentId: params.coworkerId }),
    deleteCoworker: async (call, { params }) => coworkerTool(call, params.workspaceId, 'delete_agent', { agentId: params.coworkerId, confirm: true }),

    listTemplates: async ({ ctx }) => ({ data: (await listOrganizationTemplates(ctx)).map(toApiTemplate) }),

    getTemplate: async ({ ctx }, { params }) => toApiTemplate(await loadOrganizationTemplate(ctx, params.templateId)),

    createTemplate: async ({ ctx }, { body }) => {
        const { coworkerIds, workspaceId, ...template } = body
        return toApiTemplate(await createOrganizationTemplate(ctx, { ...template, capture: { workspaceId, coworkerIds } }))
    },

    captureTemplate: async ({ ctx }, { params, body }) => toApiTemplate(await recaptureOrganizationTemplate(ctx, params.templateId, body)),

    updateTemplate: async ({ ctx }, { params, body }) => toApiTemplate(await updateOrganizationTemplate(ctx, params.templateId, body)),

    deleteTemplate: async ({ ctx }, { params }) => {
        await deleteOrganizationTemplate(ctx, params.templateId)
    },

    installTemplates: async ({ ctx }, { params, body }) => ({ installed: await installOrganizationTemplates(ctx, params.workspaceId, body.templates) }),

    listLibraryTemplates: async ({ ctx }) => ({ data: await listLibraryTemplates(ctx) }),

    copyLibraryTemplate: async ({ ctx }, { params }) => toApiTemplate(await addLibraryTemplate(ctx, params.libraryTemplateId)),

    installTemplateInWorkspaces: async ({ ctx }, { params, body }) => {
        const { workspaceIds, ...keepOff } = body
        return { data: await startTemplateInstalls(ctx, params.templateId, workspaceIds, keepOff) }
    },

    listTemplateInstalls: async ({ ctx }, { params }) => ({ data: await listTemplateInstalls(ctx, params.templateId) }),

    listRoles: async ({ ctx }) => ({ data: await listOrganizationRoles(ctx) }),
    createRole: async ({ ctx }, { body }) => createOrganizationRole(ctx, body),
    updateRole: async ({ ctx }, { params, body }) => updateOrganizationRole(ctx, params.roleId, body),
    deleteRole: async ({ ctx }, { params }) => {
        await deleteOrganizationRole(ctx, params.roleId)
    },
    listWorkspaceRoles: async ({ ctx }, { params }) => ({
        roles: (await listOrganizationWorkspaceRoles(ctx, params.workspaceId)).map(role => ({ id: role.id, kind: role.kind, name: roleLabelOf(role), permissions: [...rolePermissions(role)], organizationRoleId: role.templateId })),
    }),

    listWorkspaceTools: async ({ ctx, key }, { params }) => {
        await requireOrganizationWorkspace(ctx, params.workspaceId)
        const reach = keyReachOf(key.access)
        return { tools: WORKSPACE_TOOL_DEFS.filter(def => keyAllows(reach, def.name)).map(def => ({ name: def.name, description: def.description, access: workspaceToolAccess(def.name), inputSchema: { ...def.inputSchema } })) }
    },

    runWorkspaceTool: async (call, { params, body }) => {
        await requireOrganizationWorkspace(call.ctx, params.workspaceId)
        return coworkerTool(call, params.workspaceId, params.tool, body)
    },

    getCredit: async ({ ctx }, { query }) => {
        const before = query.cursor === undefined ? undefined : Number(query.cursor)
        if (before !== undefined && !(Number.isInteger(before) && before > 0)) throw new OrganizationApiFailure(400, 'invalid_request', 'This cursor is not one the API gave: start again without it.')
        const credit = await loadOrganizationCredit(ctx, before)
        return {
            balanceMicros: credit.balanceMicros,
            movements: credit.movements.map(movement => ({ id: movement.id, kind: movement.kind, micros: movement.micros, balanceAfterMicros: movement.balanceAfter, workspaceId: movement.workspaceId, createdAt: movement.createdAt })),
            nextCursor: credit.nextBeforeSeq === null ? null : String(credit.nextBeforeSeq),
        }
    },

    allocateCredit: async ({ ctx }, { params, body }) => {
        await allocateOrganizationCredit(ctx, { workspaceId: params.workspaceId, ...body })
        return { balanceMicros: await reserveBalanceMicros(ctx.supabase, ctx.organization.id) }
    },

    takeBackCredit: async ({ ctx }, { params, body }) => {
        const micros = await takeBackOrganizationCredit(ctx, { workspaceId: params.workspaceId, ...body })
        return { micros, balanceMicros: await reserveBalanceMicros(ctx.supabase, ctx.organization.id) }
    },

    getUsage: async ({ ctx }) => {
        const rows = await readOrganizationWorkspaces(ctx)
        const summaries = await summarizeOrganizationWorkspaces(ctx.supabase, ctx.organization.id, rows)
        return { workspaces: summaries.map(summary => ({ workspaceId: summary.id, name: summary.name, usedMicros: summary.usedMicros, leftMicros: summary.leftMicros, spentPerDayMicros: summary.spentPerDayMicros })) }
    },

    getWorkspaceUsage: async ({ ctx }, { params }) => {
        await requireOrganizationWorkspace(ctx, params.workspaceId)
        const usage = await getCreditUsage(ctx.supabase, workspaceActor(params.workspaceId))
        return {
            period: usage.period,
            days: usage.days,
            bySource: usage.bySource.map(({ source, micros, calls }) => ({ kind: source.kind, source: source.kind === 'ai' ? source.tier : source.capability, micros, calls })),
            byCoworker: usage.byCoworker,
        }
    },

    listAccessProfiles: async ({ ctx }) => ({ data: await listAccessProfiles(ctx) }),
    createAccessProfile: async ({ ctx }, { body }) => createAccessProfile(ctx, { name: body.name, settings: withUnsentFeaturesOf(body.settings, await loadOrganizationDefaults(ctx)) }),
    updateAccessProfile: async ({ ctx }, { params, body: { settings, ...change } }) =>
        updateAccessProfile(ctx, params.profileId, { ...change, ...(settings && { settings: withUnsentFeaturesOf(settings, (await requireAccessProfile(ctx, params.profileId)).settings) }) }),
    deleteAccessProfile: async ({ ctx }, { params }) => deleteAccessProfile(ctx, params.profileId),
    assignAccessProfile: async ({ ctx }, { params, body }) => assignAccessProfile(ctx, params.profileId, body.workspaceIds),
    getAccessDefaults: async ({ ctx }) => ({ settings: await loadOrganizationDefaults(ctx) }),
    updateAccessDefaults: async ({ ctx }, { body }) => ({ settings: await saveOrganizationDefaults(ctx, withUnsentFeaturesOf(body.settings, await loadOrganizationDefaults(ctx))) }),
    getWorkspaceAccess: async ({ ctx }, { params }) => loadWorkspaceAccess(ctx, params.workspaceId),
    getAiDataDefaults: async ({ ctx }) => ({ aiData: await loadOrganizationAiData(ctx) }),
    updateAiDataDefaults: async ({ ctx }, { body }) => ({ aiData: await saveOrganizationAiData(ctx, body.aiData) }),
    getWorkspaceAiData: async ({ ctx }, { params }) => loadWorkspaceAiDataFor(ctx, params.workspaceId),
    updateWorkspaceAiData: async ({ ctx }, { params, body }) => saveWorkspaceAiDataFor(ctx, params.workspaceId, body.settings),
    updateWorkspaceAccess: async ({ ctx }, { params, body }) => saveWorkspaceAccess(ctx, params.workspaceId, body.settings && withUnsentFeaturesOf(body.settings, (await loadWorkspaceAccess(ctx, params.workspaceId)).settings)),

    getModels: async ({ ctx }) => loadOrganizationModels(ctx),
    updateModels: async ({ ctx }, { body }) => saveOrganizationModels(ctx, body),
    getWorkspaceModels: async ({ ctx }, { params }) => workspaceModelsView(ctx, params.workspaceId, await loadWorkspaceModels(ctx, params.workspaceId)),
    updateWorkspaceModels: async ({ ctx }, { params, body }) => workspaceModelsView(ctx, params.workspaceId, await saveWorkspaceModels(ctx, params.workspaceId, body)),
    listAiProfiles: async ({ ctx }) => ({ data: await listAiProfiles(ctx) }),
    createAiProfile: async ({ ctx }, { body }) => createAiProfile(ctx, body),
    updateAiProfile: async ({ ctx }, { params, body }) => updateAiProfile(ctx, params.profileId, body),
    deleteAiProfile: async ({ ctx }, { params }) => deleteAiProfile(ctx, params.profileId),
    assignAiProfile: async ({ ctx }, { params, body }) => assignAiProfile(ctx, params.profileId, body.workspaceIds),
    listModelKeys: async ({ ctx }) => ({ data: await listModelKeys(ctx) }),
    createModelKey: async ({ ctx }, { body }) => createModelKey(ctx, body),
    updateModelKey: async ({ ctx }, { params, body }) => updateModelKey(ctx, params.keyId, body),
    deleteModelKey: async ({ ctx }, { params }) => deleteModelKey(ctx, params.keyId),

    addWorkspaceAiConnection: async ({ ctx }, { params, body }) => addWorkspaceAiConnection(ctx, params.workspaceId, body),
    replaceWorkspaceAiConnectionKey: async ({ ctx }, { params, body }) => replaceWorkspaceAiConnectionKey(ctx, params.workspaceId, params.connectionId, body.apiKey),
    deleteWorkspaceAiConnection: async ({ ctx }, { params }) => ({ released: await deleteWorkspaceAiConnection(ctx, params.workspaceId, params.connectionId) }),

    listWebhooks: async ({ ctx }) => ({ webhooks: await listOrganizationWebhooks(ctx) }),
    createWebhook: async ({ ctx }, { body }) => createOrganizationWebhook(ctx, body),
    deleteWebhook: async ({ ctx }, { params }) => {
        await deleteOrganizationWebhook(ctx, params.webhookId)
    },

    listTeam: async ({ ctx }) => {
        const team = await listOrganizationTeam(ctx)
        return { members: team.members.map(({ userId, email, name, role }) => ({ userId, email, name, role })), invitations: team.invitations.map(({ id, email, role, createdAt, expiresAt }) => ({ id, email, role, createdAt, expiresAt })) }
    },

    inviteTeamMember: async ({ ctx }, { body }) => {
        const { inviteUrl } = await inviteTeamMember(ctx, body.email, body.role)
        return { inviteUrl: inviteUrl ?? null }
    },

    revokeTeamInvitation: async ({ ctx }, { params }) => {
        await revokeTeamInvitation(ctx, params.invitationId)
    },

    removeTeamMember: async ({ ctx }, { params }) => {
        await removeTeamMember(ctx, params.userId)
    },
}
