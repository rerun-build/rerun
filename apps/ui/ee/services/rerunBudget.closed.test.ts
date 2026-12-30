import { DEFAULT_WORKSPACE_SETTINGS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ organizationId: 'org' as string | null, credits: true }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', async original => ({
    ...(await original<typeof import('@/supabase/supabase-helpers')>()),
    selectMaybeSingle: async () => ({ data: { id: 42, rerun_topup_micros: 1_000_000, rerun_credit_paused_at: null, organization_id: state.organizationId }, error: null }),
}))
vi.mock('@/lib/workspace/features.server', () => ({ featuresOfWorkspaceRow: async () => ({ ...DEFAULT_WORKSPACE_SETTINGS.features, credits: state.credits }) }))

const { getWorkspaceBudget } = await import('./rerunBudget.service')

beforeEach(() => {
    state.organizationId = 'org'
    state.credits = true
})

describe('the credit of a workspace its organization runs', () => {
    it('is open by default', async () => {
        expect(await getWorkspaceBudget(42)).toMatchObject({ managed: true, closed: false })
    })

    it('is closed once switched off, and keeps what is left for the day it is switched on again', async () => {
        state.credits = false

        expect(await getWorkspaceBudget(42)).toMatchObject({ managed: true, closed: true, topupMicros: 1_000_000 })
    })

    it('is never closed in a workspace of no organization', async () => {
        state.organizationId = null
        state.credits = false

        expect(await getWorkspaceBudget(42)).toMatchObject({ managed: false, closed: false })
    })
})
