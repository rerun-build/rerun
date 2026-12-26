import type { BrainFileMeta, BrainPageSummary } from '@rerun/contracts'

import { blocksOf, filesInBox, markdownOf, matches, pagesTab, slugOf, uniqueSlug, withPageLinks } from '@/components/brain/brain-model'

const page = (slug: string, patch: Partial<BrainPageSummary> = {}): BrainPageSummary => ({ slug, title: slug, type: 'note', hash: 'h', updatedAt: '2026-12-01T00:00:00Z', updatedBy: 'seed', tags: [], createdBy: null, spaceId: null, access: null, ...patch })

describe('the Pages tab', () => {
    it('lists the latest pages, the identity card in its order, the products apart and the rest by title', () => {
        const pages = [page('team', { type: 'team', updatedAt: '2026-12-03T00:00:00Z' }), page('company', { type: 'company' }), page('zeta'), page('alpha'), page('widget', { type: 'product' }), page('boxed', { spaceId: 'box-1', updatedAt: '2026-12-09T00:00:00Z' })]
        const tab = pagesTab(pages, [{ id: 'box-1', name: 'Sales' }])
        expect(tab.recent.map(entry => entry.slug).slice(0, 2)).toEqual(['boxed', 'team'])
        expect(tab.cards.map(entry => entry.slug)).toEqual(['company', 'team'])
        expect(tab.products.map(entry => entry.slug)).toEqual(['widget'])
        expect(tab.others.map(entry => entry.slug)).toEqual(['alpha', 'zeta'])
    })

    it('lists a page filed under a Box the person cannot open with the pages for everyone', () => {
        const tab = pagesTab([page('mission'), page('board-notes', { spaceId: 'private' }), page('acme', { spaceId: 'box-1' })], [{ id: 'box-1', name: 'Sales' }])
        expect(tab.others.map(entry => entry.slug)).toEqual(['board-notes', 'mission'])
    })

    it("lists a Box's files as the web does: a filed folder once, not each file inside it", () => {
        const file = (path: string, spaceId: string | null): BrainFileMeta => ({ path, kind: 'file', tags: [], createdBy: null, spaceId, createdAt: '' })
        expect(filesInBox([file('kit', 'box-1'), file('kit/logo.svg', 'box-1'), file('dir/b.pdf', 'box-1'), file('a.pdf', 'box-1'), file('c.pdf', null)], 'box-1').map(entry => entry.path)).toEqual(['a.pdf', 'dir/b.pdf', 'kit'])
    })

    it('finds a page whatever its accents and case', () => {
        expect(matches('Équipe produit', 'equipe')).toBe(true)
        expect(matches('Offre', 'tarif')).toBe(false)
    })
})

describe('links between pages', () => {
    it('reads [[slug]], [[slug|label]] and [[slug#heading]] as links the reader follows', () => {
        const titles: Record<string, string> = { offering: 'Offering', market: 'Market' }
        expect(withPageLinks('See [[offering]], [[market|our market]] and [[offering#price]].', slug => titles[slug])).toBe('See [Offering](brain-page:offering), [our market](brain-page:market) and [Offering](brain-page:offering).')
    })

    it('leaves a link to a page the Brain does not hold as plain text', () => {
        expect(withPageLinks('See [[gone]] and [[old|the old plan]].', () => undefined)).toBe('See gone and the old plan.')
    })

    it('names a new page after its title, without taking a slug already used', () => {
        expect(slugOf('Équipe & Produit 2027')).toBe('equipe-produit-2027')
        expect(uniqueSlug('Note', new Set(['note', 'note-2']))).toBe('note-3')
    })
})

describe('the blocks of a page', () => {
    it('goes from markdown to blocks and back without a change', () => {
        const markdown = ['## Tone', 'Warm and **plain**.\nShort lines.', '- one\n- two', '1. first\n2. second', '- [x] done\n- [ ] to do', '> A quote', '---', '```\ncode\n```', '### Small'].join('\n\n')
        const blocks = blocksOf(markdown)
        expect(blocks.map(block => block.kind)).toEqual(['heading', 'text', 'bullet', 'bullet', 'number', 'number', 'todo', 'todo', 'quote', 'divider', 'code', 'subheading'])
        expect(blocks[6]).toEqual({ kind: 'todo', text: 'done', checked: true })
        expect(markdownOf(blocks)).toBe(markdown)
    })

    it('keeps the language of a code block and the lines of one quote', () => {
        const markdown = ['```ts\nconst a = 1\n```', '> first line\n> second line'].join('\n\n')
        expect(blocksOf(markdown)[0]).toEqual({ kind: 'code', text: 'const a = 1', info: 'ts' })
        expect(markdownOf(blocksOf(markdown))).toBe(markdown)
    })
})
