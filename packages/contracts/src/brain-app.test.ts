import { describe, expect, it } from 'vitest'
import type { BrainFileMeta, BrainPageSummary } from './brain.js'
import { boxOfItem, filesOfBox, pagesOfBox } from './brain-app.js'

const boxes = [
    { id: 'sales', name: 'Sales' },
    { id: 'support', name: null },
]
const page = (slug: string, spaceId: string | null): BrainPageSummary => ({ slug, title: slug, type: 'note', hash: slug, updatedAt: '', updatedBy: 'user:theo', tags: [], createdBy: null, spaceId, access: null })
const file = (path: string, spaceId: string | null): BrainFileMeta => ({ path, kind: 'file', tags: [], createdBy: 'user:theo', spaceId, createdAt: '' })

describe('filing in the Brain', () => {
    it('reads an item filed under a Box the person cannot open, or one deleted, as filed for everyone', () => {
        expect(boxOfItem('sales', boxes)).toEqual({ id: 'sales', name: 'Sales' })
        expect(boxOfItem('private', boxes)).toBeNull()
        expect(boxOfItem(null, boxes)).toBeNull()
        const pages = [page('acme', 'sales'), page('mission', null), page('board-notes', 'private')]
        expect(pagesOfBox(null, pages, boxes).map(p => p.slug)).toEqual(['mission', 'board-notes'])
        expect(pagesOfBox('sales', pages, boxes).map(p => p.slug)).toEqual(['acme'])
    })

    it('lists an imported folder under its Box once, not each file inside it', () => {
        const files = [file('brand-kit', 'marketing'), file('brand-kit/logo.svg', 'marketing'), file('brand-kit/fonts/Inter.ttf', 'marketing'), file('keywords.xlsx', 'marketing'), file('brand-kit/old.png', 'sales')]
        expect(filesOfBox('marketing', files).map(f => f.path)).toEqual(['brand-kit', 'keywords.xlsx'])
        expect(filesOfBox('sales', files).map(f => f.path)).toEqual(['brand-kit/old.png'])
    })
})
