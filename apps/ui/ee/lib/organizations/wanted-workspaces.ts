import { clampWorkspaces } from './agency-offer'

const KEY = 'rerun:white-label-workspaces'

// How many client workspaces the site's price card was left on: the sign-up asks for no plan, so its payment
// reads it back later. A browser without storage only loses the head start.
export function rememberWantedWorkspaces(count: number): void {
    try {
        sessionStorage.setItem(KEY, String(clampWorkspaces(count)))
    } catch (err) {
        console.warn('[organizations] the workspaces picked on the site were not kept', err)
    }
}

export function wantedWorkspaces(): number | null {
    try {
        const count = Number(sessionStorage.getItem(KEY))
        return count > 0 ? clampWorkspaces(count) : null
    } catch {
        return null
    }
}
