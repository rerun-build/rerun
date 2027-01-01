import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { EXPERT_DETAILS, expertListingOf, expertPlanOf, missingExpertDetails, type ExpertProfile } from './expert-profile'

const MIGRATIONS = path.join(process.cwd(), '../../supabase/migrations')

// The view as the last migration that writes it leaves it.
function listingRule(): string {
    const files = readdirSync(MIGRATIONS).filter(file => file.endsWith('.sql')).sort()
    const last = files.map(file => readFileSync(path.join(MIGRATIONS, file), 'utf8')).filter(sql => /create (or replace )?view public\.listed_experts/.test(sql)).at(-1)
    return /where e\.status = 'published'[\s\S]*?;/.exec(last ?? '')?.[0].replace(/\s+/g, ' ') ?? ''
}

const STRIPE = { billing: 'stripe', status: 'active', stripe_subscription_id: 'sub_1', subscription_status: 'active', cancel_at: null, ended_at: null, trial_ends_at: null, trial_converted_at: null }
const MANUAL = { ...STRIPE, billing: 'manual', stripe_subscription_id: null, subscription_status: null }

const PROFILE: ExpertProfile = {
    slug: 'nordlys',
    status: 'draft',
    submittedAt: null,
    plan: 'paid',
    planStartsAt: null,
    name: 'Nordlys',
    headline: 'AI coworkers for local businesses',
    type: 'studio',
    location: '',
    logoUrl: 'https://cdn.test/logo.webp',
    ownLogo: false,
    coverUrl: 'https://cdn.test/cover.webp',
    videoUrl: null,
    bio: 'What we build.',
    projects: [{ id: 'p1', imageUrl: 'https://cdn.test/p1.webp', title: 'Lead desk', line: '' }],
    skills: ['Agent Design'],
    languages: ['English'],
    budget: null,
    availability: 'available',
    links: [],
}

describe('expertPlanOf', () => {
    it('reads the rule the site lists by', () => {
        expect(listingRule()).toBe("where e.status = 'published' and o.status = 'active' and o.ended_at is null and case when o.billing = 'manual' then o.expert_listing_manual else o.subscription_status = 'active' end;")
    })

    it.each([
        ['a paid plan', STRIPE, 'paid'],
        ['a paid plan that ends later', { ...STRIPE, cancel_at: '2027-01-20T00:00:00.000Z' }, 'paid'],
        ['no plan yet', { ...STRIPE, stripe_subscription_id: null, subscription_status: null }, 'none'],
        ['a trial', { ...STRIPE, subscription_status: 'trialing', trial_ends_at: '2027-01-10T00:00:00.000Z' }, 'trial'],
        ['a trial already cancelled', { ...STRIPE, subscription_status: 'trialing', cancel_at: '2027-01-10T00:00:00.000Z' }, 'trial'],
        ['a late payment', { ...STRIPE, subscription_status: 'past_due' }, 'late'],
        ['an ended subscription', { ...STRIPE, status: 'suspended', subscription_status: 'canceled' }, 'ended'],
        ['a paid plan suspended by hand', { ...STRIPE, status: 'suspended' }, 'suspended'],
    ] as const)('reads %s, whatever the switch says', (_, organization, plan) => {
        expect(expertPlanOf(organization, false)).toBe(plan)
        expect(expertPlanOf(organization, true)).toBe(plan)
    })

    it('lists an organization billed by hand once the team allows it', () => {
        expect(expertPlanOf(MANUAL, false)).toBe('onRequest')
        expect(expertPlanOf(MANUAL, true)).toBe('paid')
        expect(expertPlanOf({ ...MANUAL, status: 'suspended' }, true)).toBe('suspended')
        expect(expertPlanOf({ ...MANUAL, ended_at: '2026-12-01T00:00:00.000Z' }, true)).toBe('ended')
    })
})

describe('missingExpertDetails', () => {
    it('asks for the seven details, and nothing optional', () => {
        expect(missingExpertDetails(PROFILE)).toEqual([])
        expect(missingExpertDetails({ logoUrl: null, coverUrl: '', headline: ' ', bio: '', projects: [], skills: [], languages: [] })).toEqual([...EXPERT_DETAILS])
    })
})

describe('expertListingOf', () => {
    it.each([
        ['none', 'waitingPlan'],
        ['trial', 'waitingPlan'],
        ['paid', 'live'],
        ['late', 'late'],
        ['ended', 'lapsed'],
        ['suspended', 'suspended'],
        ['onRequest', 'onRequest'],
    ] as const)('reads a submitted profile on a plan %s as %s', (plan, listing) => {
        expect(expertListingOf({ ...PROFILE, status: 'published', plan })).toBe(listing)
    })

    it('keeps a live profile live when a detail is emptied', () => {
        expect(expertListingOf({ ...PROFILE, status: 'published', headline: '' })).toBe('live')
    })

    it('tells a profile taken off from one never submitted', () => {
        expect(expertListingOf(PROFILE)).toBe('ready')
        expect(expertListingOf({ ...PROFILE, submittedAt: '2026-12-30T00:00:00.000Z' })).toBe('off')
        expect(expertListingOf({ ...PROFILE, bio: '' })).toBe('incomplete')
    })

    it('says a declined profile is declined, whatever it holds', () => {
        expect(expertListingOf({ ...PROFILE, status: 'declined' })).toBe('declined')
    })
})
