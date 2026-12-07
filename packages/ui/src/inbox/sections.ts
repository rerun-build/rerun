import { NEEDS_YOU_STATUSES } from '@rerun/contracts'

import type { InboxEntry } from './types'

type InboxSection = { key: 'needsYou' | 'headsUps' | 'errors' | 'done'; statuses: readonly string[] }

export type ShownSection<T extends InboxEntry> = InboxSection & { items: T[] }

const SECTIONS: InboxSection[] = [
    { key: 'needsYou', statuses: [...NEEDS_YOU_STATUSES, 'mentioned'] },
    { key: 'headsUps', statuses: ['awaiting_ack'] },
    { key: 'errors', statuses: ['error'] },
    { key: 'done', statuses: ['done'] },
]

export const sectionsOf = <T extends InboxEntry>(items: T[]): ShownSection<T>[] =>
    SECTIONS.map(section => ({ ...section, items: items.filter(i => section.statuses.includes(i.status)) })).filter(section => section.items.length > 0)
