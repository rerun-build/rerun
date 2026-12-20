import type { SettingsPage, SettingsScope } from '@/lib/settings/panels'
import type { ComponentType } from 'react'

// The titles the workspace's pages sit under, in the order of the navigation. The person's side is one
// group without a title.
const SETTINGS_GROUPS = ['workspace', 'team', 'plan', 'developers', 'activity', 'account'] as const

export type SettingsGroup = (typeof SETTINGS_GROUPS)[number]

export type SettingsEntry = {
    id: SettingsPage
    scope: SettingsScope
    group: SettingsGroup
    icon: ComponentType<{ className?: string }>
    label: string
    description: string
    // `wide`: a matrix, a chart or a table takes the whole surface; otherwise the page is a column you read.
    wide?: boolean
    disabledReason?: string
    // An entry without a page of its own (the billing page of an organization, the plan that opens the
    // API): choosing it does this instead.
    action?: () => void
}

export const opensPage = (entry: SettingsEntry) => !entry.disabledReason && !entry.action

// The page shown when none is asked for: the first one the person may open.
export function firstOpenEntry(entries: SettingsEntry[]): SettingsEntry | undefined {
    return entries.find(opensPage) ?? entries[0]
}

export function resolveEntry(entries: SettingsEntry[], id: string | null): SettingsEntry | undefined {
    return entries.find(entry => entry.id === id)
}

// The entries of one side, under their group in the order of SETTINGS_GROUPS.
export function groupEntries(entries: SettingsEntry[], scope: SettingsScope): { group: SettingsGroup; entries: SettingsEntry[] }[] {
    const own = entries.filter(entry => entry.scope === scope)
    return SETTINGS_GROUPS.map(group => ({ group, entries: own.filter(entry => entry.group === group) })).filter(section => section.entries.length > 0)
}
