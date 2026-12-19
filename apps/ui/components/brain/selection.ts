import type { KnowledgeBaseTab } from '@/lib/settings/panels'

export type BrainSelection =
    | { kind: 'page'; slug: string }
    | { kind: 'history'; slug: string }
    // A page not written yet, filed under this Box once it has a title (Everyone without one).
    | { kind: 'new-page'; spaceId?: string | null }
    | { kind: 'proposals' }
    | { kind: 'published' }
    | { kind: 'folder'; path: string }
    | { kind: 'file'; path: string }
    // The database before a table is picked: lands on its first table, or says there is none yet.
    | { kind: 'database' }
    | { kind: 'table'; name: string }
    // A Box: what its coworkers read first, and everything filed under it.
    | { kind: 'box'; spaceId: string }
    // The skills every coworker uses: their list, one of them, a new one, or a coworker's to share.
    | { kind: 'skills' }
    | { kind: 'skill'; slug: string }
    | { kind: 'skill-history'; slug: string }
    | { kind: 'new-skill' }
    | { kind: 'share-skill' }

export function selectionKey(selection: BrainSelection | null): string {
    if (!selection) return 'none'
    switch (selection.kind) {
        case 'page':
        case 'history':
            return `${selection.kind}:${selection.slug}`
        case 'folder':
        case 'file':
            return `${selection.kind}:${selection.path}`
        case 'table':
            return `table:${selection.name}`
        case 'box':
            return `box:${selection.spaceId}`
        case 'skill':
        case 'skill-history':
            return `${selection.kind}:${selection.slug}`
        case 'new-page':
            return `new-page:${selection.spaceId ?? ''}`
        default:
            return selection.kind
    }
}

// How far the main panel has drilled in, so a step back slides the other way.
export function selectionDepth(selection: BrainSelection | null): number {
    if (!selection) return 0
    if (selection.kind === 'history' || selection.kind === 'skill' || selection.kind === 'new-skill' || selection.kind === 'share-skill') return 1
    if (selection.kind === 'skill-history') return 2
    if (selection.kind === 'folder') return selection.path.split('/').filter(Boolean).length
    if (selection.kind === 'file') return selection.path.split('/').filter(Boolean).length + 1
    return 0
}

export type BrainTabValue = 'pages' | 'skills' | 'files' | 'data'

// The sidebar tab that lists what is selected.
export function brainTabOf(selection: BrainSelection | null): BrainTabValue {
    switch (selection?.kind) {
        case 'skills':
        case 'skill':
        case 'skill-history':
        case 'new-skill':
        case 'share-skill':
            return 'skills'
        case 'folder':
        case 'file':
            return 'files'
        case 'database':
        case 'table':
            return 'data'
        default:
            return 'pages'
    }
}

// A file or folder filed under a Box is listed in Pages too: opened from there, the tab stays.
export function brainTabFor(selection: BrainSelection | null, current: BrainTabValue, filedUnderBox: (path: string) => boolean): BrainTabValue {
    if (current === 'pages' && (selection?.kind === 'file' || selection?.kind === 'folder') && filedUnderBox(selection.path)) return 'pages'
    return brainTabOf(selection)
}

// The tabs the rest of the app still opens the Brain on.
export function selectionForTab(tab: KnowledgeBaseTab): BrainSelection | null {
    if (tab === 'proposals') return { kind: 'proposals' }
    if (tab === 'published') return { kind: 'published' }
    if (tab === 'files') return { kind: 'folder', path: '' }
    if (tab === 'database') return { kind: 'database' }
    return null
}
