import { workspaceEdition } from '@/lib/services/editions'
import { ComposioApiError, type ComposioActingAccount, type ComposioConnectedAccount, type ComposioProject, composioConfigured, deleteConnectedAccount, getConnectedAccount, signInProject } from './client'

// The project a workspace signs in through today. A connection made before stays in the project that
// made it: an agency's from before its workspaces had their own project, or one made before the
// workspace joined or left an organization. Every call about an existing connection asks Composio
// where it lives rather than assuming, so none of them is lost.
export async function composioProjectOf(workspaceId: number | undefined): Promise<ComposioProject> {
    if (workspaceId === undefined) return 'rerun'
    return signInProject(await workspaceEdition(workspaceId))
}

function otherProject(project: ComposioProject): ComposioProject | null {
    const other: ComposioProject = project === 'rerun' ? 'white_label' : 'rerun'
    return composioConfigured(other) ? other : null
}

const isNotFound = (err: unknown) => err instanceof ComposioApiError && err.status === 404

const PINNED_CACHE_TTL_MS = 10 * 60 * 1000

export async function findConnectedAccount(workspaceId: number | undefined, connectedAccountId: string): Promise<{ project: ComposioProject; account: ComposioConnectedAccount }> {
    const primary = await composioProjectOf(workspaceId)
    try {
        return { project: primary, account: await getConnectedAccount(primary, connectedAccountId) }
    } catch (err) {
        const other = otherProject(primary)
        if (!other || !isNotFound(err)) throw err
        return { project: other, account: await getConnectedAccount(other, connectedAccountId) }
    }
}

const pinnedAccounts = new Map<string, { project: ComposioProject; userId: string; at: number }>()

// Where the account a sign-in pinned lives, once it is proven to be the user's own: the box names the
// account, and the box's registry is a file its coworker can write. Null for an account gone or held
// by another user. An account never moves to another project nor another user, hence the cache.
async function pinnedAccountProject(workspaceId: number, userId: string, connectedAccountId: string): Promise<ComposioProject | null> {
    let pinned = pinnedAccounts.get(connectedAccountId)
    if (!pinned || Date.now() - pinned.at >= PINNED_CACHE_TTL_MS) {
        try {
            const { project, account } = await findConnectedAccount(workspaceId, connectedAccountId)
            pinned = { project, userId: account.userId, at: Date.now() }
            pinnedAccounts.set(connectedAccountId, pinned)
        } catch (err) {
            if (isNotFound(err)) return null
            throw err
        }
    }
    return pinned.userId === userId ? pinned.project : null
}

// An account Composio no longer answers for is asked again next time.
export function forgetPinnedAccount(connectedAccountId: string): void {
    pinnedAccounts.delete(connectedAccountId)
}

// What a coworker's or a Vault entry's call acts through: the account its finished sign-in pinned, in
// the project that holds it. Null while no finished sign-in pinned one, whatever Composio holds for
// the user: an account someone else approved on this user's sign-in page is never acted through.
export async function actingAccount(workspaceId: number, userId: string, connectedAccountId: string | null | undefined): Promise<{ project: ComposioProject; account: ComposioActingAccount } | null> {
    if (!connectedAccountId) return null
    const project = await pinnedAccountProject(workspaceId, userId, connectedAccountId)
    return project ? { project, account: { userId, connectedAccountId } } : null
}

// A connection read without its workspace is looked for in Rerun's project first.
export async function deleteConnectedAccountOf(workspaceId: number | undefined, connectedAccountId: string): Promise<void> {
    const primary = await composioProjectOf(workspaceId)
    try {
        await deleteConnectedAccount(primary, connectedAccountId)
    } catch (err) {
        const other = otherProject(primary)
        if (!other || !isNotFound(err)) throw err
        await deleteConnectedAccount(other, connectedAccountId)
    }
}
