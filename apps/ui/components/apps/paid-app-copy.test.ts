import { describe, expect, it, vi } from 'vitest'

import { leavesTrialSlot } from './paid-app-copy'

vi.mock('@rerun/cloud/billing', () => ({ isStoreBilled: (workspace: { billing_provider: string }) => workspace.billing_provider !== 'stripe' }))

describe('the slot announced to leave with its account', () => {
    it.each([
        ['a trial on Stripe', 'whatsapp', 'stripe', 'trialing', true],
        ['a paid plan', 'whatsapp', 'stripe', 'active', false],
        ['a trial taken in the App Store', 'whatsapp', 'apple', 'trialing', false],
        ['an app that takes no slot', 'slack', 'stripe', 'trialing', false],
    ] as const)('%s', (_label, slug, billing_provider, subscription_status, leaves) => {
        expect(leavesTrialSlot(slug, { billing_provider, subscription_status })).toBe(leaves)
    })
})
