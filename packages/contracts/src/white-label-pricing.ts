import type { BillingInterval } from './billing.js'

// The white label's price, per client workspace and per month, read by the landing, the app and the
// script that writes it into Stripe. Every workspace pays the price the agency's count reaches:
// 20 cents less per workspace from $20 at 5 to $19 at 10, then 10 cents less per workspace down to $14
// from 60 on, so each stop of the slider is $1 below the one before (RER-1833). Billed in USD before
// tax, monthly only. An agency that subscribed on an older grid keeps it (`tieredWorkspaceCents`).
export const WHITE_LABEL_MIN_WORKSPACES = 5

// Bought alone up to here; beyond it, the agency talks to the team first.
export const WHITE_LABEL_SELF_SERVE_MAX = 100

// What a rule that buys workspaces by itself may be set to, its ceiling aside (WHITE_LABEL_SELF_SERVE_MAX).
export const AUTO_TOP_UP_MAX_THRESHOLD = 50
export const AUTO_TOP_UP_MAX_BATCH = 100

const FROM_CENTS = 2000
const FIRST_STEP_CENTS = 20
const BREAK_AT = 10
const BREAK_CENTS = FROM_CENTS - (BREAK_AT - WHITE_LABEL_MIN_WORKSPACES) * FIRST_STEP_CENTS
const SECOND_STEP_CENTS = 10
const FLOOR_CENTS = 1400

// The rule in words' numbers, for the copy that tells it (the landing's FAQ and calculator).
export const WHITE_LABEL_PRICE_RULE = {
    fromCents: FROM_CENTS,
    firstStepCents: FIRST_STEP_CENTS,
    breakAt: BREAK_AT,
    breakCents: BREAK_CENTS,
    secondStepCents: SECOND_STEP_CENTS,
    floorCents: FLOOR_CENTS,
    floorFrom: BREAK_AT + (BREAK_CENTS - FLOOR_CENTS) / SECOND_STEP_CENTS,
} as const

export function whiteLabelWorkspaceCents(workspaces: number): number {
    const count = Math.max(workspaces, WHITE_LABEL_MIN_WORKSPACES)
    if (count < BREAK_AT) return FROM_CENTS - (count - WHITE_LABEL_MIN_WORKSPACES) * FIRST_STEP_CENTS
    return Math.max(FLOOR_CENTS, BREAK_CENTS - (count - BREAK_AT) * SECOND_STEP_CENTS)
}

export function whiteLabelMonthlyCents(workspaces: number): number {
    return Math.max(workspaces, WHITE_LABEL_MIN_WORKSPACES) * whiteLabelWorkspaceCents(workspaces)
}

// The slider's stops.
export const WHITE_LABEL_TIERS: readonly { from: number; cents: number }[] = [5, 10, 20, 30, 40, 50, 60].map(from => ({ from, cents: whiteLabelWorkspaceCents(from) }))

export function whiteLabelTier(workspaces: number): { from: number; cents: number } {
    return WHITE_LABEL_TIERS.findLast(tier => workspaces >= tier.from) ?? WHITE_LABEL_TIERS[0]!
}

// The tiers sit evenly along the slider whatever their width in workspaces, in the app's picker as on the
// landing: each tier is one segment of SLIDER_SEGMENT positions, and a position inside a segment is a count
// between that tier and the next.
const SLIDER_SEGMENT = 10
const LAST_TIER = WHITE_LABEL_TIERS.length - 1
export const WHITE_LABEL_SLIDER_MAX = LAST_TIER * SLIDER_SEGMENT

export function whiteLabelSliderCount(position: number): number {
    const segment = Math.min(Math.floor(position / SLIDER_SEGMENT), LAST_TIER)
    const tier = WHITE_LABEL_TIERS[segment]!
    const next = WHITE_LABEL_TIERS[segment + 1]
    if (!next) return tier.from
    return tier.from + Math.round(((position - segment * SLIDER_SEGMENT) / SLIDER_SEGMENT) * (next.from - tier.from))
}

export function whiteLabelSliderPosition(workspaces: number): number {
    const segment = WHITE_LABEL_TIERS.findLastIndex(tier => workspaces >= tier.from)
    const tier = WHITE_LABEL_TIERS[segment]!
    const next = WHITE_LABEL_TIERS[segment + 1]
    if (!next) return WHITE_LABEL_SLIDER_MAX
    return segment * SLIDER_SEGMENT + ((workspaces - tier.from) / (next.from - tier.from)) * SLIDER_SEGMENT
}

// Where the slider was moved to. The first segment has more positions than workspaces, so a step of the
// keyboard can round back to the count it left: it moves by one workspace instead. So does one step back
// from past the last tier, where every count sits on the slider's end.
export function whiteLabelSliderStep(position: number, current: number): number {
    const count = whiteLabelSliderCount(position)
    const oneStepFromPastTheEnd = position === WHITE_LABEL_SLIDER_MAX - 1 && current > WHITE_LABEL_TIERS[LAST_TIER]!.from
    if (count !== current && !oneStepFromPastTheEnd) return count
    return current + Math.sign(position - whiteLabelSliderPosition(current))
}

export function isSelfServeWorkspaceCount(workspaces: number): boolean {
    return Number.isInteger(workspaces) && workspaces >= WHITE_LABEL_MIN_WORKSPACES && workspaces <= WHITE_LABEL_SELF_SERVE_MAX
}

export type WhiteLabelStripeTier = { up_to: number | 'inf'; unit_amount: number }

// The volume tiers of the Stripe price: one per count the price changes at, the last one open. Stripe
// bills every unit at the tier the whole quantity falls in, which is "everyone pays the price of the
// total". Below the minimum, the first tier: the app never sells fewer. They stop where the price does,
// whatever is sold alone: a tier more would be another Stripe price.
export function whiteLabelStripeTiers(): WhiteLabelStripeTier[] {
    const tiers: WhiteLabelStripeTier[] = []
    for (let workspaces = WHITE_LABEL_MIN_WORKSPACES; workspaces < WHITE_LABEL_PRICE_RULE.floorFrom; workspaces++) tiers.push({ up_to: workspaces, unit_amount: whiteLabelWorkspaceCents(workspaces) })
    tiers.push({ up_to: 'inf', unit_amount: whiteLabelWorkspaceCents(WHITE_LABEL_PRICE_RULE.floorFrom) })
    return tiers
}

// The price of a count on the tiers of the Stripe price an agency subscribed on: an agency keeps the
// grid it signed up with, which the formula above no longer tells once it changes.
export function tieredWorkspaceCents(tiers: readonly WhiteLabelStripeTier[], workspaces: number): number {
    const count = Math.max(workspaces, WHITE_LABEL_MIN_WORKSPACES)
    const tier = tiers.find(candidate => candidate.up_to === 'inf' || count <= candidate.up_to) ?? tiers.at(-1)
    return tier?.unit_amount ?? whiteLabelWorkspaceCents(count)
}

export function tieredMonthlyCents(tiers: readonly WhiteLabelStripeTier[], workspaces: number): number {
    return Math.max(workspaces, WHITE_LABEL_MIN_WORKSPACES) * tieredWorkspaceCents(tiers, workspaces)
}

// After an organization's subscription ends, its workspaces and their archives are kept this long,
// and its owners are told this many days before they go.
export const WHITE_LABEL_RETENTION_DAYS = 90
export const WHITE_LABEL_DELETION_NOTICE_DAYS = 14

// A new organization tries the white label for TRIAL_DAYS on this many workspaces before Stripe bills
// the ones it chose (RER-1149). A trial never paid is deleted this many days after it ended.
export const WHITE_LABEL_TRIAL_WORKSPACES = 1
export const WHITE_LABEL_TRIAL_RETENTION_DAYS = 30

// An agency's own apps under its brand (RER-1254), billed yearly or monthly (RER-1720). The pack is
// both for less than the two.
export const WHITE_LABEL_APPS_PACKS = ['mobile', 'desktop', 'pack'] as const
export type WhiteLabelAppsPack = (typeof WHITE_LABEL_APPS_PACKS)[number]

export const WHITE_LABEL_APPS_YEARLY_CENTS: Record<WhiteLabelAppsPack, number> = { mobile: 480_000, desktop: 120_000, pack: 540_000 }

export const WHITE_LABEL_APPS_MONTHLY_CENTS: Record<WhiteLabelAppsPack, number> = { mobile: 40_000, desktop: 10_000, pack: 45_000 }

// Billed once, on the first invoice, when the apps are bought monthly; offered when they are bought
// yearly. The pack's is the mobile one: its desktop setup is offered.
export const WHITE_LABEL_APPS_SETUP_CENTS: Record<WhiteLabelAppsPack, number> = { mobile: 100_000, desktop: 25_000, pack: 100_000 }

// Bought monthly, the apps are paid for this many months at least, then month to month.
export const WHITE_LABEL_APPS_COMMITMENT_MONTHS = 12

export function whiteLabelAppsPriceCents(pack: WhiteLabelAppsPack, interval: BillingInterval): number {
    return (interval === 'monthly' ? WHITE_LABEL_APPS_MONTHLY_CENTS : WHITE_LABEL_APPS_YEARLY_CENTS)[pack]
}
