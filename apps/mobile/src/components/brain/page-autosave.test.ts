import type { BrainPageSave } from '@rerun/contracts'

import { blocksOf } from '@/components/brain/brain-model'
import { createPageSaver, type Draft } from '@/components/brain/page-autosave'

const origin = { slug: 'tone', hash: 'h0', title: 'Tone', type: 'voice' as const, content: '```ts\nconst a = 1\n```\n\n# Our tone', sources: [] }

function saverWith(write: (slug: string, body: BrainPageSave) => Promise<{ page: { hash: string; sources: string[] } }>, start = origin as typeof origin | null) {
    return createPageSaver({ origin: start, takenSlugs: () => new Set(['note']), spaceId: () => 'box-1', untitled: 'Untitled', write, isConflict: error => error === 'conflict' })
}

const draftOf = (title: string, markdown: string, type: Draft['type'] = 'voice'): Draft => ({ title, type, blocks: blocksOf(markdown) })

describe('the saves of a page', () => {
    it('writes nothing for a page opened and closed as it was, even where the editor would rewrite its markdown', async () => {
        const write = jest.fn()
        const saver = saverWith(write)
        const draft = draftOf('Tone', origin.content)
        expect(saver.changed(draft)).toBe(false)
        expect(await saver.save(draft, true)).toEqual({ kind: 'unchanged' })
        expect(write).not.toHaveBeenCalled()
    })

    it('sends the text as it was read when only the type changed', async () => {
        const write = jest.fn(async () => ({ page: { hash: 'h1', sources: [] } }))
        await saverWith(write).save(draftOf('Tone', origin.content, 'note'), true)
        expect(write).toHaveBeenCalledWith('tone', expect.objectContaining({ type: 'note', content: origin.content, baseHash: 'h0' }))
    })

    it('writes one save at a time, each on the version the previous one answered', async () => {
        let release: () => void = () => {}
        const hashes: (string | null)[] = []
        let inFlight = 0
        const write = jest.fn(async (_slug: string, body: BrainPageSave) => {
            inFlight += 1
            expect(inFlight).toBe(1)
            hashes.push(body.baseHash)
            if (hashes.length === 1) await new Promise<void>(resolve => (release = resolve))
            inFlight -= 1
            return { page: { hash: `h${hashes.length}`, sources: [] } }
        })
        const saver = saverWith(write)
        const first = saver.save(draftOf('Tone', 'one'), false)
        const second = saver.save(draftOf('Tone', 'one two'), true)
        while (hashes.length === 0) await Promise.resolve()
        release()
        expect((await first).kind).toBe('saved')
        expect((await second).kind).toBe('saved')
        expect(hashes).toEqual(['h0', 'h1'])
    })

    it('names a new page once, in the Box it was opened from, and waits for its title', async () => {
        const write = jest.fn(async () => ({ page: { hash: 'h1', sources: [] } }))
        const saver = saverWith(write, null)
        expect(saver.changed(draftOf('', ''))).toBe(false)
        expect(await saver.save(draftOf('', 'Some text'), false)).toEqual({ kind: 'unchanged' })
        await saver.save(draftOf('Note', 'Some text'), false)
        await saver.save(draftOf('Note renamed', 'Some text'), false)
        expect(write).toHaveBeenNthCalledWith(1, 'note-2', expect.objectContaining({ baseHash: null, spaceId: 'box-1' }))
        expect(write).toHaveBeenNthCalledWith(2, 'note-2', expect.not.objectContaining({ spaceId: expect.anything() }))
        expect(saver.slug()).toBe('note-2')
    })

    it('writes nothing for a new page while only its title is typed, and writes it once its text begins or on Done', async () => {
        const write = jest.fn(async () => ({ page: { hash: 'h1', sources: [] } }))
        const saver = saverWith(write, null)
        expect(saver.changed(draftOf('Pri', ''))).toBe(false)
        expect(await saver.save(draftOf('Pri', ''), false)).toEqual({ kind: 'unchanged' })
        expect(write).not.toHaveBeenCalled()
        expect(saver.changed(draftOf('Pricing', 'Our prices'))).toBe(true)
        await saver.save(draftOf('Pricing', 'Our prices'), false)
        expect(write).toHaveBeenCalledWith('pricing', expect.anything())

        const onDone = jest.fn(async () => ({ page: { hash: 'h1', sources: [] } }))
        await saverWith(onDone, null).save(draftOf('Pricing', ''), true)
        expect(onDone).toHaveBeenCalledWith('pricing', expect.objectContaining({ content: '' }))
    })

    it('takes the next slug when a new page is refused under one written elsewhere meanwhile', async () => {
        const write = jest.fn(async (slug: string) => (slug === 'pricing' ? Promise.reject('conflict') : { page: { hash: 'h1', sources: [] } }))
        const outcome = await saverWith(write, null).save(draftOf('Pricing', 'Our prices'), true)
        expect(outcome).toMatchObject({ kind: 'saved', slug: 'pricing-2' })
        expect(write).toHaveBeenCalledTimes(2)
    })

    it('gives up after three refused slugs, and never retries an existing page on another one', async () => {
        const fresh = jest.fn(async () => Promise.reject('conflict'))
        expect(await saverWith(fresh, null).save(draftOf('Pricing', 'Our prices'), true)).toEqual({ kind: 'conflict' })
        expect(fresh).toHaveBeenCalledTimes(3)
        const existing = jest.fn(async () => Promise.reject('conflict'))
        expect(await saverWith(existing).save(draftOf('Tone', 'new'), true)).toEqual({ kind: 'conflict' })
        expect(existing).toHaveBeenCalledTimes(1)
    })

    it('names a new page closed with text but no title Untitled, and writes nothing for a blank one', async () => {
        const write = jest.fn(async () => ({ page: { hash: 'h1', sources: [] } }))
        expect(await saverWith(write, null).save(draftOf('', ''), true)).toEqual({ kind: 'unchanged' })
        await saverWith(write, null).save(draftOf('', 'Some text'), true)
        expect(write).toHaveBeenCalledWith('untitled', expect.objectContaining({ title: 'Untitled' }))
    })

    it('tells a conflict from a failure', async () => {
        expect(await saverWith(async () => Promise.reject('conflict')).save(draftOf('Tone', 'new'), true)).toEqual({ kind: 'conflict' })
        expect(await saverWith(async () => Promise.reject(new Error('down'))).save(draftOf('Tone', 'new'), true)).toEqual({ kind: 'failed' })
    })
})
