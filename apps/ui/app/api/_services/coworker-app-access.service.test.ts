import { describe, expect, it, vi } from 'vitest'

import { fakeTables } from '@/test/supabase-fake'
import { readCoworkerAppAccess } from './coworker-app-access.service'

vi.mock('@rerun/cloud/billing', async () => ({ isMachineEntitled: (await import('@/ee/lib/billing/entitlement')).isMachineEntitled }))

const access = (workspace: Record<string, unknown>) => readCoworkerAppAccess(fakeTables({ workspaces: [{ id: 7, boxes_archived_at: null, asleep_at: null, ...workspace }], workspace_apps: [] }).client, 7, 'slack')

describe('readCoworkerAppAccess', () => {
    it.each(['base', 'lifetime', 'lifetime_restricted', 'organization'])('opens Slack to a workspace on the %s plan, with no add-on at all', async plan => {
        await expect(access({ plan, subscription_status: 'active' })).resolves.toEqual({ entitled: true, boxesArchived: false, app: null })
    })

    it('waits for a workspace to run', async () => {
        await expect(access({ plan: null, subscription_status: 'canceled' })).resolves.toMatchObject({ entitled: false })
        await expect(access({ plan: 'base', subscription_status: 'active', boxes_archived_at: '2026-12-01T00:00:00Z' })).resolves.toMatchObject({ boxesArchived: true })
    })

    it('stays open while the workspace sleeps', async () => {
        await expect(access({ plan: 'base', subscription_status: 'active', boxes_archived_at: '2026-12-01T00:00:00Z', asleep_at: '2026-12-01T00:00:00Z' })).resolves.toMatchObject({ entitled: true, boxesArchived: false })
    })
})
