// @vitest-environment happy-dom
import { RERUN_CONNECTION_ID } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type CardProps = { plans: string[]; state: { kind: string; name?: string }; credit: { leftMicros: number; totalMicros: number } | null; onConnect: (plan: string) => void; onApiKey: () => void; onDecline: () => void; onOpenProviders: () => void }

const widget = vi.hoisted(() => ({
    card: null as CardProps | null,
    connections: [] as { id: string; provider: string; name: string; connected: boolean }[],
    opencodeOffered: false,
    grokOffered: false,
    antigravityOffered: false,
    kimiOffered: false,
    claudePlanOffered: true,
    credit: { usedMicros: 160_000, budgetMicros: 2_000_000, resetAt: null, percent: 8 } as { usedMicros: number; budgetMicros: number; resetAt: null; percent: number; none?: boolean },
    answers: null as unknown,
    settings: { addAiProvider: vi.fn(), openAiProviders: vi.fn() },
    decline: vi.fn(async () => {}),
    refreshAnswers: vi.fn(),
}))

vi.mock('./SubscriptionOfferCard', async () => {
    const actual = await vi.importActual<typeof import('./SubscriptionOfferCard')>('./SubscriptionOfferCard')
    return {
        ...actual,
        useOfferedPlanName: () => (plan: string) => `plan:${plan}`,
        SubscriptionOfferCard: (props: CardProps) => {
            widget.card = props
            return null
        },
    }
})
vi.mock('@/hooks/useWorkspaceConnections', () => ({ useWorkspaceConnections: () => ({ connections: widget.connections, opencodeOffered: widget.opencodeOffered, grokOffered: widget.grokOffered, antigravityOffered: widget.antigravityOffered, kimiOffered: widget.kimiOffered }) }))
vi.mock('@/components/connections/NoPlanNotice', () => ({ useClaudePlanOffered: () => widget.claudePlanOffered }))
vi.mock('@/hooks/useRerunCredit', () => ({ useRerunCredit: () => widget.credit }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspaceAnswers: widget.answers, refreshWorkspaceAnswers: widget.refreshAnswers }) }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: { getState: () => widget.settings } }))
vi.mock('@/app/api/_actions/foreman-subscription-offer.actions', () => ({ declineSubscriptionOfferAction: widget.decline }))

const { SubscriptionOfferWidget } = await import('./SubscriptionOfferWidget')

function render(moment: 'first_coworker' | 'low_credit' = 'first_coworker'): CardProps {
    const root = createRoot(document.createElement('div'))
    act(() => root.render(createElement(SubscriptionOfferWidget, { moment })))
    return widget.card!
}

describe('SubscriptionOfferWidget', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        Object.assign(widget, { card: null, connections: [], opencodeOffered: false, grokOffered: false, antigravityOffered: false, kimiOffered: false, claudePlanOffered: true, answers: null })
        widget.credit = { usedMicros: 160_000, budgetMicros: 2_000_000, resetAt: null, percent: 8 }
    })

    it('offers the plans the workspace can run, never more', () => {
        expect(render().plans).toEqual(['claude', 'codex'])
        Object.assign(widget, { grokOffered: true, opencodeOffered: true })
        expect(render().plans).toEqual(['claude', 'codex', 'grok', 'opencode'])
        Object.assign(widget, { antigravityOffered: true })
        expect(render().plans).toEqual(['claude', 'codex', 'grok', 'antigravity', 'opencode'])
        Object.assign(widget, { kimiOffered: true })
        expect(render().plans).toEqual(['claude', 'codex', 'grok', 'antigravity', 'kimi', 'opencode'])
    })

    it('leaves Claude out of a restricted lifetime workspace', () => {
        Object.assign(widget, { claudePlanOffered: false, grokOffered: true })
        expect(render().plans).toEqual(['codex', 'grok'])
    })

    it('shows what is left of the credit, and no meter where none is metered', () => {
        expect(render().credit).toEqual({ leftMicros: 1_840_000, totalMicros: 2_000_000 })
        widget.credit = { usedMicros: 0, budgetMicros: 0, resetAt: null, percent: 0 }
        expect(render().credit).toBeNull()
        widget.credit = { usedMicros: 0, budgetMicros: 0, resetAt: null, percent: 0, none: true }
        expect(render().credit).toBeNull()
    })

    it('opens AI providers on the plan picked, and on the API keys for a key', () => {
        const card = render()
        card.onConnect('grok')
        expect(widget.settings.addAiProvider).toHaveBeenCalledWith('grok')
        card.onApiKey()
        expect(widget.settings.openAiProviders).toHaveBeenCalledWith('keys')
    })

    it('reads as connected once a plan of their own is plugged in, whatever moment it was left at', () => {
        widget.connections = [
            { id: RERUN_CONNECTION_ID, provider: 'rerun', name: 'Rerun', connected: true },
            { id: 'c1', provider: 'grok', name: 'me@example.com', connected: true },
        ]
        expect(render().state).toEqual({ kind: 'connected', name: 'plan:grok' })
    })

    it('folds on "Not now", keeps it for the moment it was said at, and only that one', async () => {
        const card = render()
        await act(async () => card.onDecline())
        expect(widget.decline).toHaveBeenCalledWith('first_coworker')
        expect(widget.card!.state).toEqual({ kind: 'declined' })
        expect(widget.refreshAnswers).toHaveBeenCalledOnce()

        widget.answers = { foreman: { subscriptionOffer: { declined: ['first_coworker'] } } }
        expect(render('first_coworker').state).toEqual({ kind: 'declined' })
        expect(render('low_credit').state).toEqual({ kind: 'open' })
    })
})
