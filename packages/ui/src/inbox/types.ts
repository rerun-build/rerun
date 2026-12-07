import type { ReactNode } from 'react'

export type InboxEntry = {
    id: string
    agentId: string
    agentName: string
    status: string
    title: string
    /** The question, approval, heads-up or error the agent left for the user, when one was recorded. */
    message: string | null
    updatedAt: string | null
    /** The runs folded into a `done` row, every run of one scheduled task being one row. */
    count?: number
    /** The teammate a `mentioned` row comes from: their face stands where the coworker's would, `title` says what they did and `message` what they wrote. */
    actor?: { name: string; avatarUrl: string | null }
}

export type InboxAnnouncement = {
    key: string
    item: InboxEntry
    /** More than one: the arrivals are announced together, as a count. */
    bundled: number
    /** A loud announcement carries a beam in its status tone. */
    loud: boolean
}

export type RowMenuProps<T extends InboxEntry> = { item: T; onOpenChange: (open: boolean) => void }

/** What the open card shows: the list, or a detail named by `key`, sliding in `direction`. */
export type CardStep = { key: string; direction: number; showsDetail: boolean; detail: ReactNode; detailClassName: string }

export type AnnouncementProps = {
    announcement: InboxAnnouncement | null
    onAnnouncementClick?: () => void
    onAnnouncementHoldChange?: (held: boolean) => void
}
