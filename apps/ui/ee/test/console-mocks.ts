// The modules a console screen calls, as mocks a test file hands to `vi.mock`: vitest hoists `vi.mock` only
// in the test file itself, so each one writes its calls and points them here.
import { vi } from 'vitest'

export const actions = Object.fromEntries(
    [
        'loadOrganizationOverviewAction', 'resendOrganizationWorkspaceInvitationAction', 'readOrganizationWorkspaceInvitationUrlAction', 'loadOrganizationWorkspaceAction', 'openOrganizationWorkspaceAction', 'archiveOrganizationWorkspaceAction',
        'restoreOrganizationWorkspaceAction', 'restartOrganizationWorkspaceAction', 'deleteOrganizationWorkspaceAction', 'listOrganizationWorkspaceMembersAction', 'inviteOrganizationWorkspaceMemberAction',
        'removeOrganizationWorkspaceMemberAction', 'revokeOrganizationWorkspaceInvitationAction', 'setOrganizationWorkspaceMemberRoleAction', 'loadOrganizationCreditAction', 'allocateOrganizationCreditAction',
        'takeBackOrganizationCreditAction', 'listOrganizationTeamAction', 'inviteOrganizationTeamMemberAction', 'revokeOrganizationTeamInvitationAction', 'setOrganizationTeamRoleAction', 'removeOrganizationTeamMemberAction',
        'loadOrganizationBrandAction', 'updateOrganizationBrandAction', 'listOrganizationDomainsAction', 'addOrganizationDomainAction', 'checkOrganizationDomainAction', 'removeOrganizationDomainAction',
        'buyOrganizationCreditAction', 'confirmOrganizationCreditCheckoutAction', 'saveWorkspaceAccessAction', 'saveWorkspaceModelsAction', 'saveOrganizationModelsAction',
        'saveWorkspaceProAppsAction', 'createOrganizationApiKeyAction', 'revokeOrganizationApiKeyAction',
    ].map(name => [name, vi.fn()]),
)
export const teamActions = { resendOrganizationTeamInvitationAction: vi.fn(), acceptOrganizationInvitationAction: vi.fn() }
export const webhookActions = { createOrganizationWebhookAction: vi.fn(), deleteOrganizationWebhookAction: vi.fn() }
export const accessActions = { listAccessProfilesAction: vi.fn(), createAccessProfileAction: vi.fn(), updateAccessProfileAction: vi.fn(), deleteAccessProfileAction: vi.fn(), assignAccessProfileAction: vi.fn() }
export const roleActions = { listOrganizationRolesAction: vi.fn(), createOrganizationRoleAction: vi.fn(), updateOrganizationRoleAction: vi.fn(), deleteOrganizationRoleAction: vi.fn(), giveOrganizationRoleAction: vi.fn(), resetOrganizationPersonRoleAction: vi.fn() }
export const replayActions = { saveWorkspaceReplaysAction: vi.fn() }
export const aiDataActions = { loadOrganizationAiDataAction: vi.fn(), saveOrganizationAiDataAction: vi.fn(), saveWorkspaceAiDataAction: vi.fn() }
export const billingActions = { loadOrganizationBillingAction: vi.fn(), quoteOrganizationSeatsAction: vi.fn(), resizeOrganizationWorkspaceAction: vi.fn() }
export const startActions = { createWaitingClientAction: vi.fn() }
export const templateActions = { installOrganizationTemplatesAction: vi.fn() }
export const aiProfileActions = { assignAiProfileAction: vi.fn(), updateAiProfileAction: vi.fn(), createModelKeyAction: vi.fn() }
export const hubReads = { readFromHub: vi.fn() }
export const place = { pathname: '/organization', search: new URLSearchParams() }
export const router = { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }
export const navigation = { useRouter: () => router, usePathname: () => place.pathname, useSearchParams: () => place.search }
export const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }
export const enterActiveWorkspace = vi.fn()
export const workspaceSwitch = { enterActiveWorkspace, abortWorkspaceSwitch: vi.fn() }
