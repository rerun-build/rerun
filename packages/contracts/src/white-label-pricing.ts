// The white label's price, per client workspace and per month, read by the landing, the app and the
// script that writes it into Stripe. Every workspace pays the price the agency's count reaches:
// 20 cents less per workspace from $20 at 5 to $19 at 10, then 10 cents less per workspace down to $14
// from 60 on, so each stop of the slider is $1 below the one before (RER-1833). Billed in USD before
// tax, monthly only. An agency that subscribed on an older grid keeps it (`tieredWorkspaceCents`).
export const WHITE_LABEL_MIN_WORKSPACES = 5

// Bought alone up to here; beyond it, the agency talks to the team first.
export const WHITE_LABEL_SELF_SERVE_MAX = 60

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

export function isSelfServeWorkspaceCount(workspaces: number): boolean {
    return Number.isInteger(workspaces) && workspaces >= WHITE_LABEL_MIN_WORKSPACES && workspaces <= WHITE_LABEL_SELF_SERVE_MAX
}

export type WhiteLabelStripeTier = { up_to: number | 'inf'; unit_amount: number }

// The volume tiers of the Stripe price: one per count the price changes at, the last one open. Stripe
// bills every unit at the tier the whole quantity falls in, which is "everyone pays the price of the
// total". Below the minimum, the first tier: the app never sells fewer.
export function whiteLabelStripeTiers(): WhiteLabelStripeTier[] {
    const tiers: WhiteLabelStripeTier[] = []
    for (let workspaces = WHITE_LABEL_MIN_WORKSPACES; workspaces < WHITE_LABEL_SELF_SERVE_MAX; workspaces++) tiers.push({ up_to: workspaces, unit_amount: whiteLabelWorkspaceCents(workspaces) })
    tiers.push({ up_to: 'inf', unit_amount: whiteLabelWorkspaceCents(WHITE_LABEL_SELF_SERVE_MAX) })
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

// An agency's own apps under its brand (RER-1254), billed yearly. The pack is both for less than the two.
export const WHITE_LABEL_APPS_PACKS = ['mobile', 'desktop', 'pack'] as const
export type WhiteLabelAppsPack = (typeof WHITE_LABEL_APPS_PACKS)[number]

export const WHITE_LABEL_APPS_YEARLY_CENTS: Record<WhiteLabelAppsPack, number> = { mobile: 480_000, desktop: 120_000, pack: 540_000 }

// Shown as offered: nothing of it is billed.
export const WHITE_LABEL_APPS_SETUP_CENTS = 100_000
