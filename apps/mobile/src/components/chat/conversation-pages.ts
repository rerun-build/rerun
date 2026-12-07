// Stands for the General in the route until its first message gives it a session.
export const GENERAL_PAGE_ID = 'general'
// Older links and pushes open the Foreman on `last`: its General.
export const LAST_CONVERSATION = 'last'

// A coworker opens on its General. Its session, when the Home already knows it, rides along so the
// screen mounts on it at once rather than as an empty General that the list later replaces.
export function generalHref(agentId: string, generalSessionId: string | null | undefined) {
    return { pathname: '/chat/[id]' as const, params: { id: GENERAL_PAGE_ID, to: agentId, ...(generalSessionId ? { general: generalSessionId } : {}) } }
}

// The key of the General's pane. A General the list names without this pane having created it (it was
// born on another device) mounts the pane again, on that session; one born from this pane's first send
// keeps its pane, and the run it is streaming.
export function generalPaneKey(generalId: string | null, bornHere: string | null): string {
    return generalId && generalId !== bornHere ? generalId : GENERAL_PAGE_ID
}
