import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { CreditSoldApp } from '@/components/vault/useCreditSoldApps'

// X is sold per call on the Rerun credit, not by the slot: Billing lists it with the paid apps, with
// what a post costs and a way to open it, and no stepper.

const X: CreditSoldApp = {
    slug: 'x',
    name: 'X (Twitter)',
    icon: null,
    category: 'marketing',
    summary: '',
    multiInstance: true,
    thirdParty: false,
    authMethods: [],
    usagePrice: { operation: 'post', billedMicros: 18_750 },
}

vi.mock('@/components/vault/useCreditSoldApps', () => ({ useCreditSoldApps: () => [X], openCreditSoldApp: vi.fn() }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: {}, refreshWorkspace: vi.fn() }) }))
vi.mock('@/hooks/useCan', () => ({ useCan: () => true }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => ({ access: 'live' }) }))
vi.mock('@/ee/actions/billing.actions', () => ({ resumeSubscriptionAction: vi.fn(), resumePausedSubscriptionAction: vi.fn() }))
vi.mock('./MachineUsage', () => ({ MachineUsage: () => null }))

const { AppsTile } = await import('./Home')
const { AppSlotRows } = await import('./AppsPanel')

const QUANTITIES = { linkedin_slot: 1, whatsapp_slot: 0, slack_slot: 0, telegram_slot: 0, storage_pack: 0 }

describe('an app sold on the Rerun credit in Billing', () => {
    it('sits on the Paid apps tile with the price of a post', () => {
        const html = renderToStaticMarkup(createElement(AppsTile, { state: { status: 'active', quantities: QUANTITIES, interval: 'monthly' }, data: { apps: ['linkedin'] }, go: () => {} }))
        expect(html).toContain('LinkedIn Pro')
        expect(html).toContain('X (Twitter)')
        expect(html).toContain('2 credits per post')
    })

    it('sits under the slot apps of the Apps page, paid with the credit, with Open and no stepper', () => {
        const html = renderToStaticMarkup(
            createElement(AppSlotRows, {
                apps: ['linkedin'],
                appSlots: {},
                slots: { linkedin: 1, whatsapp: 0, slack: 0, telegram: 0 },
                interval: 'monthly',
                limitsOf: () => ({ min: 0, max: 5 }),
                onChange: () => {},
            }),
        )
        const xRow = html.slice(html.indexOf('X (Twitter)'))
        expect(html.indexOf('LinkedIn Pro')).toBeLessThan(html.indexOf('X (Twitter)'))
        expect(xRow).toContain('Paid with Rerun credits')
        expect(xRow).toContain('2 credits per post')
        expect(xRow).toMatch(/>Open<\/button>/)
        expect(xRow).not.toContain('One X (Twitter) slot')
    })
})
