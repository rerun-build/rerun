import type { BrainFileMeta, BrainPageSummary } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { addedByOf, allTags, coworkerOfAuthor, fileMetaOf } from './items'

const page = (slug: string, spaceId: string | null, extra: Partial<BrainPageSummary> = {}): BrainPageSummary => ({ slug, title: slug, type: 'note', hash: slug, updatedAt: '', updatedBy: 'user:theo', tags: [], createdBy: null, spaceId, access: null, ...extra })
const file = (path: string, spaceId: string | null, tags: string[] = []): BrainFileMeta => ({ path, kind: 'file', tags, createdBy: 'user:theo', spaceId, createdAt: '' })

describe('filing in the Brain', () => {
    it('names the coworker behind an agent author, and falls back to the last author for an old page', () => {
        const coworkers = [{ id: 'a1', name: 'Lead Finder', handle: 'lead-finder', spaceId: 'sales' }]
        expect(coworkerOfAuthor('agent:lead-finder', coworkers)).toEqual(coworkers[0])
        expect(coworkerOfAuthor('routine:lead-finder:Weekly export', coworkers)).toEqual(coworkers[0])
        expect(coworkerOfAuthor('user:theo', coworkers)).toBeNull()
        expect(addedByOf(page('x', null, { createdBy: 'agent:lead-finder' }))).toBe('agent:lead-finder')
        expect(addedByOf(page('x', null))).toBe('user:theo')
    })

    it('gives a file with no filing of its own the filing of the folder it came in', () => {
        const files = [file('brand-kit', 'marketing', ['brand']), file('brand-kit/logo.svg', 'sales')]
        expect(fileMetaOf('brand-kit/fonts/Inter.ttf', files)).toMatchObject({ path: 'brand-kit', tags: ['brand'] })
        expect(fileMetaOf('brand-kit/logo.svg', files)).toMatchObject({ spaceId: 'sales' })
        expect(fileMetaOf('elsewhere.txt', files)).toBeNull()
    })

    it('gathers every tag once, sorted', () => {
        expect(allTags([page('a', null, { tags: ['pricing', 'acme'] })], [file('f', null, ['acme', 'faq'])])).toEqual(['acme', 'faq', 'pricing'])
    })
})
