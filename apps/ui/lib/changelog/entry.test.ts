import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ANNOUNCEMENT_NEEDS_VISUAL, changelogEntrySchema, changelogLevelProblem, toRow, upsertChangelogEntry, type ChangelogEntryInput } from './entry'

const { selectMaybeSingle, after, translateChangelogEntryInBackground } = vi.hoisted(() => ({
    selectMaybeSingle: vi.fn(),
    after: vi.fn((task: () => unknown) => task()),
    translateChangelogEntryInBackground: vi.fn(async () => undefined),
}))

vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle }))
vi.mock('@/lib/landing-revalidate', () => ({ revalidateLanding: vi.fn() }))
vi.mock('./images', () => ({ normalizeChangelogImage: vi.fn(async (_supabase: unknown, url: string) => url) }))
vi.mock('next/server', () => ({ after }))
vi.mock('./translate', () => ({ translateChangelogEntryInBackground }))

const input: ChangelogEntryInput = {
    slug: 'agents-read-your-drive',
    title: 'Your agents can read your Drive',
    body_md: 'Body.',
    image_url: '',
    image_dark_url: '',
    dialog_image_url: '',
    dialog_image_dark_url: '',
    image_alt: '',
    publish: false,
}

function fakeClient() {
    const single = vi.fn(async () => ({ data: { id: 'entry-id', slug: input.slug }, error: null }))
    const upsert = vi.fn(() => ({ select: () => ({ single }) }))
    return { client: { from: vi.fn(() => ({ upsert })) }, upsert }
}

describe('upsertChangelogEntry with draftsOnly', () => {
    beforeEach(() => {
        selectMaybeSingle.mockReset()
    })

    it('refuses to overwrite an entry that is already published', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { id: 1, published_at: '2026-11-01T00:00:00.000Z' }, error: null })
        const { client, upsert } = fakeClient()

        const result = await upsertChangelogEntry(client as never, input, { draftsOnly: true })

        expect(result).toEqual({ ok: false, status: 409, error: expect.any(String) })
        expect(upsert).not.toHaveBeenCalled()
    })

    it('saves a draft over an unpublished entry', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { id: 1, published_at: null }, error: null })
        const { client, upsert } = fakeClient()

        const result = await upsertChangelogEntry(client as never, input, { draftsOnly: true })

        expect(result.ok).toBe(true)
        expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ published_at: null }), { onConflict: 'slug' })
    })

    it('lets an admin overwrite a published entry', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { id: 1, published_at: '2026-11-01T00:00:00.000Z' }, error: null })
        const { client, upsert } = fakeClient()

        const result = await upsertChangelogEntry(client as never, { ...input, publish: true, image_url: 'https://example.com/a.png' })

        expect(result.ok).toBe(true)
        expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ published_at: '2026-11-01T00:00:00.000Z' }), { onConflict: 'slug' })
    })
})

describe('the translations of an entry', () => {
    it('are made once the entry is saved, out of the answer', async () => {
        selectMaybeSingle.mockResolvedValue({ data: null, error: null })
        translateChangelogEntryInBackground.mockClear()
        const { client } = fakeClient()

        await upsertChangelogEntry(client as never, input)

        expect(after).toHaveBeenCalled()
        expect(translateChangelogEntryInBackground).toHaveBeenCalledWith(client, 'entry-id')
    })

    it('are not made when the entry is refused', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { id: 1, published_at: '2026-11-01T00:00:00.000Z' }, error: null })
        translateChangelogEntryInBackground.mockClear()
        const { client } = fakeClient()

        await upsertChangelogEntry(client as never, input, { draftsOnly: true })

        expect(translateChangelogEntryInBackground).not.toHaveBeenCalled()
    })
})

describe('the audience of an entry', () => {
    beforeEach(() => {
        selectMaybeSingle.mockReset()
        selectMaybeSingle.mockResolvedValue({ data: null, error: null })
    })

    it('writes the audience it is given', async () => {
        const { client, upsert } = fakeClient()

        await upsertChangelogEntry(client as never, { ...input, audience: 'white_label' })

        expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ audience: 'white_label' }), { onConflict: 'slug' })
    })

    it('leaves the column alone when none is given, so an upsert never sends an entry back to the app', async () => {
        const { client, upsert } = fakeClient()

        await upsertChangelogEntry(client as never, input)

        expect(upsert).toHaveBeenCalledWith(expect.not.objectContaining({ audience: expect.anything() }), { onConflict: 'slug' })
    })

    it('refuses an audience it does not know', () => {
        expect(changelogEntrySchema.safeParse({ ...input, audience: 'everyone' }).success).toBe(false)
        expect(changelogEntrySchema.safeParse({ ...input, audience: 'both' }).success).toBe(true)
    })
})

describe('the level of an entry', () => {
    const fix = { ...input, level: 'fix' as const, body_md: '' }
    const savedFix = { level: 'fix', audience: 'rerun' }

    beforeEach(() => {
        selectMaybeSingle.mockReset()
        selectMaybeSingle.mockResolvedValue({ data: null, error: null })
    })

    it('lets a fix go without a body nor a visual, even published', () => {
        expect(changelogLevelProblem({ ...fix, publish: true }, null)).toBeNull()
    })

    it('asks a body of an announcement and of an improvement', () => {
        expect(changelogLevelProblem({ ...input, body_md: '' }, null)).not.toBeNull()
        expect(changelogLevelProblem({ ...input, level: 'improvement', body_md: '' }, null)).not.toBeNull()
    })

    it('publishes an announcement only with a visual, and keeps a draft without one', () => {
        expect(changelogLevelProblem({ ...input, publish: true }, null)).toBe(ANNOUNCEMENT_NEEDS_VISUAL)
        expect(changelogLevelProblem({ ...input, publish: true, image_url: 'https://example.com/a.png' }, null)).toBeNull()
        expect(changelogLevelProblem({ ...input, publish: false }, null)).toBeNull()
        expect(changelogLevelProblem({ ...input, level: 'improvement', publish: true }, null)).toBeNull()
    })

    it('refuses an improvement or a fix meant for white label admins only, since it shows only on the public page', () => {
        expect(changelogLevelProblem({ ...fix, audience: 'white_label' }, null)).not.toBeNull()
        expect(changelogLevelProblem({ ...fix, audience: 'both' }, null)).toBeNull()
        expect(changelogLevelProblem({ ...input, audience: 'white_label' }, null)).toBeNull()
    })

    it('reads a level or an audience left out on the saved entry', () => {
        expect(changelogLevelProblem({ ...input, body_md: '', publish: true }, savedFix)).toBeNull()
        expect(changelogLevelProblem(fix, { level: 'highlight', audience: 'white_label' })).not.toBeNull()
        expect(changelogLevelProblem({ ...input, audience: 'white_label' }, savedFix)).not.toBeNull()
    })

    it('saves a fix sent again without its level nor a body', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { id: 1, published_at: null, ...savedFix }, error: null })
        const { client, upsert } = fakeClient()

        const result = await upsertChangelogEntry(client as never, { ...input, body_md: '' })

        expect(result.ok).toBe(true)
        expect(upsert).toHaveBeenCalledWith(expect.not.objectContaining({ level: expect.anything() }), { onConflict: 'slug' })
    })

    it('refuses, before writing, a fix over an entry for white label admins only', async () => {
        selectMaybeSingle.mockResolvedValue({ data: { id: 1, published_at: null, level: 'highlight', audience: 'white_label' }, error: null })
        const { client, upsert } = fakeClient()

        const result = await upsertChangelogEntry(client as never, fix)

        expect(result).toEqual({ ok: false, status: 400, error: expect.any(String) })
        expect(upsert).not.toHaveBeenCalled()
    })

    it('writes the level it is given, and leaves the column alone otherwise', async () => {
        const { client, upsert } = fakeClient()

        await upsertChangelogEntry(client as never, fix)
        expect(upsert).toHaveBeenLastCalledWith(expect.objectContaining({ level: 'fix' }), { onConflict: 'slug' })

        await upsertChangelogEntry(client as never, input)
        expect(upsert).toHaveBeenLastCalledWith(expect.not.objectContaining({ level: expect.anything() }), { onConflict: 'slug' })
    })
})

describe('an entry for agency clients', () => {
    const marked: ChangelogEntryInput = { ...input, for_clients: true, dialog_image_url: 'https://example.com/portrait.png' }

    it('needs its in-app visual when it is an announcement', () => {
        expect(changelogLevelProblem(marked, null)).toBeNull()
        expect(changelogLevelProblem({ ...marked, dialog_image_url: ' ' }, null)).toMatch(/in-app visual/)
        expect(changelogLevelProblem({ ...marked, dialog_image_url: '', level: 'improvement' }, null)).toBeNull()
    })

    it('cannot be for the console only', () => {
        expect(changelogLevelProblem({ ...marked, audience: 'white_label' }, null)).toMatch(/white label admins/)
    })

    it('is refused when they would read nothing of it', () => {
        expect(changelogLevelProblem({ ...marked, title: 'Your free trial is longer' }, null)).toMatch(/read nothing/)
        expect(changelogLevelProblem({ ...marked, title: 'The iPhone app rings' }, null)).toMatch(/read nothing/)
        expect(changelogLevelProblem({ ...marked, title: 'The iPhone app rings', audience: 'mobile' }, null)).toBeNull()
    })

    it.each(['improvement', 'fix'] as const)('is refused as %s when it names the phone app: the sheet of the phone never shows it', level => {
        expect(changelogLevelProblem({ ...marked, title: 'The iPhone app rings', audience: 'mobile', level }, null)).toMatch(/read nothing/)
        expect(changelogLevelProblem({ ...marked, title: 'Calls ring', audience: 'mobile', level }, null)).toBeNull()
    })

    it('keeps the mark it has when the payload says nothing of it', () => {
        const saved = { level: 'highlight', audience: 'rerun', for_clients: true }
        expect(changelogLevelProblem({ ...input }, saved)).toMatch(/in-app visual/)
        expect(changelogLevelProblem({ ...input, for_clients: false }, saved)).toBeNull()
        expect(toRow(input)).not.toHaveProperty('for_clients')
        expect(toRow(marked)).toMatchObject({ for_clients: true })
    })
})
