import type { BrainPage, BrainPageSave, BrainPageType } from '@rerun/contracts'

import { blocksOf, markdownOf, uniqueSlug, type Block } from '@/components/brain/brain-model'

export type Draft = { title: string; type: BrainPageType; blocks: Block[] }

type Answer = { page: Pick<BrainPage, 'hash' | 'sources'> }

type SaveOutcome<A> = { kind: 'saved'; slug: string; answer: A } | { kind: 'unchanged' } | { kind: 'conflict' } | { kind: 'failed' }

type SaverInput<A extends Answer> = {
    // The page the draft was opened on, null for a new page.
    origin: Pick<BrainPage, 'slug' | 'hash' | 'title' | 'type' | 'content' | 'sources'> | null
    takenSlugs: () => ReadonlySet<string>
    // The Box a new page is filed under.
    spaceId: () => string | null
    untitled: string
    write: (slug: string, body: BrainPageSave) => Promise<A>
    isConflict: (error: unknown) => boolean
}

export type PageSaver<A> = { save: (draft: Draft, final: boolean) => Promise<SaveOutcome<A>>; changed: (draft: Draft) => boolean; slug: () => string | null }

const NEW_SLUG_ATTEMPTS = 3

// One page's writes, one at a time: each names the version the previous one answered, so the person's own
// saves never conflict, and a version changed elsewhere since the draft was opened still does. Text the
// person did not touch goes back as it was read, not as the editor would rewrite it.
export function createPageSaver<A extends Answer>({ origin, takenSlugs, spaceId, untitled, write, isConflict }: SaverInput<A>): PageSaver<A> {
    const markdownAtStart = origin ? markdownOf(blocksOf(origin.content)) : ''
    let slug = origin?.slug ?? null
    let hash = origin?.hash ?? null
    let sources = origin?.sources ?? []
    let last = { title: origin?.title.trim() ?? '', type: origin?.type ?? 'note', markdown: markdownAtStart }
    let queue: Promise<unknown> = Promise.resolve()
    // Slugs a new page was refused under: written meanwhile elsewhere, out of the list the screen holds.
    const refused = new Set<string>()

    // An emptied title keeps the page's; a new page waits for one, and is named Untitled only when closed with text.
    const titleOf = (draft: Draft, final: boolean) => draft.title.trim() || (slug ? last.title : final ? untitled : '')
    const isBlank = (draft: Draft, markdown: string) => slug === null && !draft.title.trim() && !markdown.trim()
    // A new page is written once its text has begun, or on Done: never on a pause in its title, whose
    // first words would become its slug for good.
    const waitsForText = (markdown: string, final: boolean) => slug === null && !final && !markdown.trim()
    const changed = (draft: Draft) => {
        const markdown = markdownOf(draft.blocks)
        return !isBlank(draft, markdown) && !waitsForText(markdown, false) && (titleOf(draft, false) !== last.title || draft.type !== last.type || markdown !== last.markdown)
    }

    const run = async (draft: Draft, final: boolean): Promise<SaveOutcome<A>> => {
        const markdown = markdownOf(draft.blocks)
        const title = titleOf(draft, final)
        if (isBlank(draft, markdown) || waitsForText(markdown, final) || !title) return { kind: 'unchanged' }
        if (title === last.title && draft.type === last.type && markdown === last.markdown) return { kind: 'unchanged' }
        const box = slug ? null : spaceId()
        const content = origin && markdown === markdownAtStart ? origin.content : markdown
        for (let attempt = 1; ; attempt++) {
            const fresh = slug === null
            const target = slug ?? uniqueSlug(title, new Set([...takenSlugs(), ...refused]))
            try {
                const answer = await write(target, { title, type: draft.type, content, sources, baseHash: hash, ...(box ? { spaceId: box } : {}) })
                slug = target
                hash = answer.page.hash
                sources = answer.page.sources
                last = { title, type: draft.type, markdown }
                return { kind: 'saved', slug: target, answer }
            } catch (error) {
                if (!isConflict(error)) return { kind: 'failed' }
                if (!fresh || attempt >= NEW_SLUG_ATTEMPTS) return { kind: 'conflict' }
                refused.add(target)
            }
        }
    }

    return {
        save: (draft, final) => {
            const next = queue.then(() => run(draft, final))
            queue = next
            return next
        },
        changed,
        slug: () => slug,
    }
}
