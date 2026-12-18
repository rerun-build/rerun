// The modules a console screen calls, as mocks a test file hands to `vi.mock`: vitest hoists `vi.mock` only
// in the test file itself, so each one writes its calls and points them here.
import { vi } from 'vitest'

export const actions = Object.fromEntries(
    [
        'loadOrganizationOverviewAction', 'resendOrganizationWorkspaceInvitationAction', 'readOrganizationWorkspaceInvitationUrlAction', 'createOrganizationWorkspaceAction', 'loadOrganizationWorkspaceAction', 'openOrganizationWorkspaceAction', 'archiveOrganizationWorkspaceAction',
        'restoreOrganizationWorkspaceAction', 'restartOrganizationWorkspaceAction', 'deleteOrganizationWorkspaceAction', 'listOrganizationWorkspaceMembersAction', 'inviteOrganizationWorkspaceMemberAction',
        'removeOrganizationWorkspaceMemberAction', 'revokeOrganizationWorkspaceInvitationAction', 'setOrganizationWorkspaceMemberRoleAction', 'loadOrganizationCreditAction', 'allocateOrganizationCreditAction',
        'takeBackOrganizationCreditAction', 'listOrganizationTeamAction', 'inviteOrganizationTeamMemberAction', 'revokeOrganizationTeamInvitationAction', 'setOrganizationTeamRoleAction', 'removeOrganizationTeamMemberAction',
        'loadOrganizationBrandAction', 'updateOrganizationBrandAction', 'listOrganizationDomainsAction', 'addOrganizationDomainAction', 'checkOrganizationDomainAction', 'removeOrganizationDomainAction',
        'buyOrganizationCreditAction', 'confirmOrganizationCreditCheckoutAction', 'loadWorkspaceAccessAction', 'saveWorkspaceAccessAction', 'loadWorkspaceModelsAction', 'saveWorkspaceModelsAction',
        'loadWorkspaceProAppsAction', 'saveWorkspaceProAppsAction', 'createOrganizationApiKeyAction',
    ].map(name => [name, vi.fn()]),
)
export const replayActions = { loadWorkspaceReplaysAction: vi.fn(), saveWorkspaceReplaysAction: vi.fn() }
export const aiDataActions = { loadOrganizationAiDataAction: vi.fn(), saveOrganizationAiDataAction: vi.fn(), loadWorkspaceAiDataAction: vi.fn(), saveWorkspaceAiDataAction: vi.fn() }
export const place = { pathname: '/organization', search: new URLSearchParams() }
export const router = { push: vi.fn(), refresh: vi.fn() }
export const navigation = { useRouter: () => router, usePathname: () => place.pathname, useSearchParams: () => place.search }
export const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() }
export const enterActiveWorkspace = vi.fn()
export const workspaceSwitch = { enterActiveWorkspace, abortWorkspaceSwitch: vi.fn() }
