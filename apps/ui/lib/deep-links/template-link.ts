import type { ForemanFunnel } from '@/stores/foreman.store'

type LinkWorkspace = { onboarded_at: string | null; is_sandbox: boolean }

// A workspace never onboarded goes through the arrival funnel: its column presents what the link
// brought, the link's own dialog would sit on top of it.
function inArrivalFunnel(workspace: LinkWorkspace): boolean {
    return !workspace.onboarded_at && !workspace.is_sandbox
}

export type PurchaseReturnStep =
    | { kind: 'cancelled'; reopenSlug: string | null }
    | { kind: 'confirm'; sessionId: string }
    | { kind: 'show_purchase'; slug: string; sessionId: string | null }
    | { kind: 'none' }

// Bought from the arrival funnel, the purchase card of its column waits for this return and installs
// the template: the session is only confirmed, the template's page has nothing to do there.
export function purchaseReturnStepOf({ outcome, slug, sessionId, pendingTemplateLink }: { outcome: string; slug: string | null; sessionId: string | null; pendingTemplateLink: string | null }): PurchaseReturnStep {
    const cancelled = outcome === 'cancel'
    if (pendingTemplateLink === slug) {
        if (cancelled) return { kind: 'cancelled', reopenSlug: null }
        return sessionId ? { kind: 'confirm', sessionId } : { kind: 'none' }
    }
    if (cancelled) return { kind: 'cancelled', reopenSlug: slug }
    return slug ? { kind: 'show_purchase', slug, sessionId } : { kind: 'none' }
}

// `park`: the slug waits for a later load. With the Chief of Staff, the page also waits for its phase
// (`unknown` until it answers) and never opens by itself during the funnel.
export function templateLinkStepOf(workspace: LinkWorkspace, { waitlisted, funnel }: { waitlisted: boolean; funnel: ForemanFunnel }): 'park' | 'wait' | 'open' {
    if (waitlisted || inArrivalFunnel(workspace)) return 'park'
    return funnel === 'companion' ? 'open' : 'wait'
}

// Behind the waitlist wall, the page would stay open over it with its trial button: it is closed too.
export function shareLinkStepOf(workspace: LinkWorkspace, waitlisted: boolean): 'park_and_close' | 'park' | 'open' {
    if (waitlisted) return 'park_and_close'
    return inArrivalFunnel(workspace) ? 'park' : 'open'
}
