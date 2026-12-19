import { describe, expect, it } from 'vitest'
import { brainTabFor, brainTabOf, type BrainSelection, type BrainTabValue } from './selection'

describe('brainTabOf', () => {
    const cases: [BrainSelection | null, BrainTabValue][] = [
        [null, 'pages'],
        [{ kind: 'page', slug: 'company' }, 'pages'],
        [{ kind: 'history', slug: 'company' }, 'pages'],
        [{ kind: 'new-page' }, 'pages'],
        [{ kind: 'new-page', spaceId: 'box-1' }, 'pages'],
        [{ kind: 'box', spaceId: 'box-1' }, 'pages'],
        [{ kind: 'proposals' }, 'pages'],
        [{ kind: 'published' }, 'pages'],
        [{ kind: 'skills' }, 'skills'],
        [{ kind: 'skill', slug: 'invoices' }, 'skills'],
        [{ kind: 'skill-history', slug: 'invoices' }, 'skills'],
        [{ kind: 'new-skill' }, 'skills'],
        [{ kind: 'share-skill' }, 'skills'],
        [{ kind: 'folder', path: '' }, 'files'],
        [{ kind: 'file', path: 'events/menu.pdf' }, 'files'],
        [{ kind: 'database' }, 'data'],
        [{ kind: 'table', name: 'customers' }, 'data'],
    ]

    it.each(cases)('lists %j under the %s tab', (selection, tab) => {
        expect(brainTabOf(selection)).toBe(tab)
    })
})

describe('brainTabFor', () => {
    const filedUnderBox = (path: string) => path.startsWith('bakery')

    it('stays on Pages for a file filed under a Box', () => {
        expect(brainTabFor({ kind: 'file', path: 'bakery/menu.pdf' }, 'pages', filedUnderBox)).toBe('pages')
        expect(brainTabFor({ kind: 'folder', path: 'bakery' }, 'pages', filedUnderBox)).toBe('pages')
    })

    it('moves to Files for a file no Box holds', () => {
        expect(brainTabFor({ kind: 'file', path: 'price-list.md' }, 'pages', filedUnderBox)).toBe('files')
    })

    it('keeps Files for a filed file opened from the Files tab', () => {
        expect(brainTabFor({ kind: 'file', path: 'bakery/menu.pdf' }, 'files', filedUnderBox)).toBe('files')
    })

    it('moves to Files for a filed file opened from another tab', () => {
        expect(brainTabFor({ kind: 'file', path: 'bakery/menu.pdf' }, 'data', filedUnderBox)).toBe('files')
    })

    it('follows the selection for anything else', () => {
        expect(brainTabFor({ kind: 'table', name: 'customers' }, 'pages', filedUnderBox)).toBe('data')
        expect(brainTabFor({ kind: 'page', slug: 'company' }, 'files', filedUnderBox)).toBe('pages')
    })
})
