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
    /** A `system` row, written by the team behind the app and not by a coworker: its mark stands where a face would, `title` heads it and `message` is its whole text. */
    system?: SystemSender
}

/** Who signs a system message. `action` words the button that opens the right screen, none when there is nothing to open. */
export type SystemSender = { name: string; action?: string }

/** What the Chief of Staff has to tell on its own: `id` names its conversation, `items` are its points, none when it gave only a title. */
export type ChiefOfStaffRecap = { id: string; title: string; items: string[] }

export type InboxAnnouncement = {
    key: string
    item: InboxEntry
    /** More than one: the arrivals are announced together, as a count. */
    bundled: number
    /** A loud announcement carries a beam in its status tone. */
    loud: boolean
}

export type RowMenuProps<T extends InboxEntry> = { item: T; onOpenChange: (open: boolean) => void }

/**
 * What settles a row on the spot: `onDecided` takes the receipt the row shows before it folds away; `onGone`
 * folds it away at once, its request answered elsewhere; `onOpen` opens it as the row does.
 */
// `onHold(true)` as an answer leaves: the list keeps the row as it is until its receipt is read (`onDecided`
// then settles it), `onHold(false)` when the answer did not go.
export type RowDecisionProps<T extends InboxEntry> = { item: T; onHold: (held: boolean) => void; onDecided: (receipt: string) => void; onGone: () => void; onOpen: () => void }

/** What the open card shows: the list, or a detail named by `key`, sliding in `direction`. */
export type CardStep = { key: string; direction: number; showsDetail: boolean; detail: ReactNode; detailClassName: string }

export type AnnouncementProps = {
    announcement: InboxAnnouncement | null
    onAnnouncementClick?: () => void
    onAnnouncementHoldChange?: (held: boolean) => void
}
