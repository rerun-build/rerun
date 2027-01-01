import { RERUN_MODELS } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))

import { ADMIN, CLIENT, HAVRE, organizationContext, organizationRow, organizationWorld, RIVAL, workspaceRow, type OrganizationWorld } from '@/ee/test/organization-world'
import { withServiceRole } from '@/test/service-role'

const { createModelKey, deleteModelKey, listModelKeys, organizationModelKeySealer, organizationModelPayers, updateModelKey } = await import('./organization-model-keys.service')
const { createAiProfile, updateAiProfile } = await import('./organization-ai-profiles.service')

process.env.SUPABASE_SECRET_KEY ??= 'test-service-key'

const KEY = 'sk-or-v1-agency-key-aaaa'
const OTHER = 'sk-or-v1-other-key-bbbb'

let world: OrganizationWorld
const ctx = () => organizationContext(world)
const member = () => organizationContext(world, { role: 'admin', userId: ADMIN })
const rival = () => organizationContext(world, { organizationId: HAVRE, userId: RIVAL })
const stored = (id: string) => world.rows('organization_model_keys').find(row => row.id === id)!
const smartOn = (keyId: string) => [{ id: RERUN_MODELS.smart, name: null, description: null, model: null, keyId }]

beforeEach(() => {
    world = withServiceRole(organizationWorld({ organizations: [organizationRow(), organizationRow({ id: HAVRE, name: 'Havre', slug: 'havre' })], workspaces: [workspaceRow(CLIENT)] }))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ data: {} }))
})

afterEach(() => vi.restoreAllMocks())

describe('a key of an organization', () => {
    it('is kept sealed, and shown by its name and last 4 characters', async () => {
        const key = await createModelKey(ctx(), { name: 'Agency', key: KEY })

        expect(key).toEqual({ id: expect.any(String), name: 'Agency', hint: 'aaaa', error: null, profileIds: [] })
        expect(JSON.stringify(stored(key.id))).not.toContain(KEY)
        expect(organizationModelKeySealer.open(stored(key.id).key_sealed as string)).toBe(KEY)
        expect(JSON.stringify(await listModelKeys(ctx()))).not.toContain(stored(key.id).key_sealed)
    })

    it('is refused when OpenRouter refuses it, and under a name already taken', async () => {
        await createModelKey(ctx(), { name: 'Agency', key: KEY })
        await expect(createModelKey(ctx(), { name: 'Agency', key: OTHER })).rejects.toMatchObject({ code: 'organizationModelKeyNameTaken' })

        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 401 }))
        await expect(createModelKey(ctx(), { name: 'Other', key: OTHER })).rejects.toMatchObject({ code: 'organizationModelKeyRefused' })
        expect(await listModelKeys(ctx())).toHaveLength(1)
    })

    it('forgets its refusal once replaced, and keeps the other key as it is', async () => {
        const [agency, other] = [await createModelKey(ctx(), { name: 'Agency', key: KEY }), await createModelKey(ctx(), { name: 'Other', key: OTHER })]
        stored(agency.id).key_error = 'refused'
        stored(other.id).key_error = 'out_of_funds'

        expect(await updateModelKey(ctx(), agency.id, { name: 'Main', key: 'sk-or-v1-fresh-key-cccc' })).toMatchObject({ name: 'Main', hint: 'cccc', error: null })
        expect((await listModelKeys(ctx())).find(key => key.id === other.id)).toMatchObject({ hint: 'bbbb', error: 'out_of_funds' })
    })

    it('is deleted only once no profile spends it', async () => {
        const key = await createModelKey(ctx(), { name: 'Agency', key: KEY })
        const profile = await createAiProfile(ctx(), { name: 'Premium', levels: smartOn(key.id) })
        expect((await listModelKeys(ctx()))[0].profileIds).toEqual([profile.id])
        await expect(deleteModelKey(ctx(), key.id)).rejects.toMatchObject({ code: 'organizationModelKeyInUse' })

        await updateAiProfile(ctx(), profile.id, { levels: [{ id: RERUN_MODELS.smart, name: null, description: null, model: null, keyId: null }] })
        await deleteModelKey(ctx(), key.id)
        expect(await listModelKeys(ctx())).toEqual([])
    })

    it('is written by an owner alone, and never by another organization', async () => {
        const key = await createModelKey(ctx(), { name: 'Agency', key: KEY })
        for (const write of [() => createModelKey(member(), { name: 'New', key: OTHER }), () => updateModelKey(member(), key.id, { name: 'New' }), () => deleteModelKey(member(), key.id)]) await expect(write()).rejects.toMatchObject({ code: 'organizationOwnerOnly' })
        for (const write of [() => updateModelKey(rival(), key.id, { name: 'New' }), () => deleteModelKey(rival(), key.id)]) await expect(write()).rejects.toMatchObject({ code: 'organizationModelKeyNotFound' })
        expect(stored(key.id).name).toBe('Agency')
    })
})

describe('organizationModelPayers', () => {
    it('names the keys the default profile spends, and the credits while a level is on them', async () => {
        expect(await organizationModelPayers(ctx())).toEqual({ keys: [], credit: true })

        const key = await createModelKey(ctx(), { name: 'Agency', key: KEY })
        await createModelKey(ctx(), { name: 'Unused', key: OTHER })
        const premium = await createAiProfile(ctx(), { name: 'Premium', levels: smartOn(key.id) })
        expect(await organizationModelPayers(ctx())).toEqual({ keys: [], credit: true })

        await updateAiProfile(ctx(), premium.id, { isDefault: true })
        expect(await organizationModelPayers(ctx())).toEqual({ keys: [KEY], credit: false })
    })
})
