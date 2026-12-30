import { describe, expect, it } from 'vitest'

import { ZERO_QUANTITIES } from '@rerun/contracts'
import { fakeTables } from '@/test/supabase-fake'
import { syncWorkspaceAppSlots } from './slots-sync'

describe('syncWorkspaceAppSlots', () => {
    it('pauses nothing of Slack and Telegram at a renewal without a slot, and still pauses LinkedIn', async () => {
        const connection = (app_slug: string) => ({ id: app_slug, workspace_id: 7, app_slug, status: 'connected', pause_reason: null, created_at: '2026-12-01T00:00:00Z' })
        const tables = {
            workspace_apps: ['slack', 'telegram', 'linkedin'].map(app_slug => ({ workspace_id: 7, app_slug, slots: 1, trial_ends_at: null, trial_settled_at: null })),
            app_connections: ['slack', 'telegram', 'linkedin'].map(connection),
            store_purchases: [],
        }
        await syncWorkspaceAppSlots(fakeTables(tables).client, 7, ZERO_QUANTITIES, { periodAdvanced: true })
        expect(tables.app_connections.map(({ app_slug, status }) => [app_slug, status])).toEqual([
            ['slack', 'connected'],
            ['telegram', 'connected'],
            ['linkedin', 'paused'],
        ])
    })
})
