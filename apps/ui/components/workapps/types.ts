export const WORKAPP_ICONS = ['wallet', 'kanban', 'calendar', 'users', 'bag', 'chart', 'table', 'briefcase', 'heart', 'star'] as const
export type WorkappIconName = (typeof WORKAPP_ICONS)[number]

export type WorkappTableAccess = 'read' | 'write'

export type WorkappTable = { name: string; access: WorkappTableAccess }

export type WorkappVisibility = 'everyone' | 'boxes' | 'members'

// A change in one of its tables that starts a coworker's run: every other action only writes rows.
export type WorkappWake = { id: string; label: string; agentId: string; agentName: string }

export type Workapp = {
    slug: string
    name: string
    icon: WorkappIconName
    // Left out, it wears the colour hashed from its slug, the way a coworker does.
    color?: string
    tables: WorkappTable[]
    wakes: WorkappWake[]
    visibility: WorkappVisibility
    version: number
    // The coworker that last worked on it: the chat that opens beside it.
    lastBuilderId: string | null
}
