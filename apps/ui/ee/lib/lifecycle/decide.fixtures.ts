import type { LifecycleSnapshot } from './decide'

// One recipient the ladder can read, quiet by default: onboarded, in no trial window an email reacts to.
export const NOW = new Date('2026-09-03T12:00:00.000Z')
export const HOUR = 60 * 60_000
export const DAY = 24 * HOUR

export function ago(ms: number): Date {
    return new Date(NOW.getTime() - ms)
}

export function ahead(ms: number): Date {
    return new Date(NOW.getTime() + ms)
}

export function snapshot(overrides: Partial<LifecycleSnapshot> = {}): LifecycleSnapshot {
    return {
        userId: 'user-1',
        workspaceId: 1,
        isFounder: true,
        storeBilled: false,
        signedUpAt: ago(30 * HOUR),
        lastActiveAt: ago(HOUR),
        trialStartedAt: null,
        onboardingStep: null,
        onboardingCompletedAt: ago(30 * HOUR),
        trialEndsAt: ahead(5 * DAY),
        subscriptionEntitled: true,
        trialLapsed: false,
        trialPaymentFailed: false,
        subscriptionPaid: false,
        firstPaidAt: null,
        planInterval: null,
        lifetimeSince: null,
        agencySignal: false,
        inOrganization: false,
        organizationCheckout: null,
        cancelRequestedAt: null,
        subscriptionCancelAt: null,
        boxesArchivedAt: null,
        paymentFailedAt: null,
        pausedArchive: null,
        pauseStartsAt: null,
        pauseEndsAt: null,
        renewalReminderAt: null,
        memberCount: 2,
        agentCount: 1,
        successfulRuns: 0,
        idleAgents: [],
        firstAgent: null,
        activeDays: new Set(),
        moreTimeClaimedAt: null,
        cardScreenShownAt: null,
        recommendationCount: 0,
        sent: [],
        stepsDone: new Set(),
        whatsappReachable: false,
        whatsappSent: new Map(),
        wantsProduct: true,
        wantsBilling: true,
        ...overrides,
    }
}

export function sent(sequenceKey: LifecycleSnapshot['sent'][number]['sequenceKey'], overrides: Partial<LifecycleSnapshot['sent'][number]> = {}) {
    return { sequenceKey, agentId: null, sentAt: ago(30 * DAY), recipientId: 'user-1', ...overrides }
}
