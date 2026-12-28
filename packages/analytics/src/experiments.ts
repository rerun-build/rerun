// The landing A/B test contract, shared by both apps. The landing proxy sets the cookie on
// `.rerun.build`, so `app.rerun.build` can read a visitor's arm back without relying on PostHog
// super-properties propagating: they persist in `localStorage+cookie`, and localStorage does not
// cross subdomains.
//
// Nothing here imports posthog-js: the landing's edge proxy reads this file.
import { readCookie, writeSharedCookie } from '@rerun/contracts'

export const EXPERIMENT_COOKIE = 'rerun-ab'

export const EXPERIMENT_COOKIE_MAX_AGE = 90 * 24 * 60 * 60

// A key carries its version, and changing the key is the only way to redraw the arm of a visitor
// already enrolled, whose cookie lives 90 days. The hero titles were tested this way from `hero`
// to `hero7`, each key redrawing the visitors it reshuffled. `hero7` stopped on 15 October 2026
// with the v2 home, which has a single title. A letter serves one title only, successive tests
// included: from E to K, all are burned.
//
// Removing a value or a key does not require changing the remaining key: `parseExperimentCookie`
// validates each pair against this list, so the `hero7` or `hero_visual` pair of visitors enrolled
// while those tests ran is simply ignored.
//
// `price1` was settled on 27 November 2026: everyone is at $29. A `price1:…` cookie still set is
// ignored by `parseExperimentCookie`.
//
// `hero_scene1` (December 2026) put the app's classic view against the 3D board in the home hero's screen. It
// stopped with the redesigned home, whose screen is the public demo of the app: both scenes left the home,
// and `ab_hero_scene1` joined `STALE_EXPERIMENT_PROPERTIES`.
//
// `hero_title1` (from the redesigned home's release, 50/50) puts the first line of the home's H1 to the test:
// `coworkers` « [AI Coworkers] for your business. », the canonical home that bots and every visitor outside the test
// read, against `team` « An [AI team] for your business. ». The second line, the screen and every section are the
// same in both arms. The proxy rewrites the home to a pre-rendered cell, so each response carries a single H1. It
// stops after 28 days or once each arm has 3,640 visitors (RER-1613).
export const EXPERIMENT_VALUES = {
    hero_title1: ['coworkers', 'team'],
} as const satisfies Record<string, readonly string[]>

export type ExperimentKey = keyof typeof EXPERIMENT_VALUES

export type ExperimentValue<K extends ExperimentKey> = (typeof EXPERIMENT_VALUES)[K][number]

export type ExperimentVariants = { [K in ExperimentKey]?: ExperimentValue<K> }

// Derived rather than declared, so it cannot drift from the values. The order is that of the
// declaration above, and it sets the order of the pairs in the cookie.
export const EXPERIMENT_KEYS: readonly ExperimentKey[] = Object.keys(EXPERIMENT_VALUES).filter((key): key is ExperimentKey => key in EXPERIMENT_VALUES)

// A missing key is drawn evenly. A weight of 0 takes an arm out of the draw without removing it from
// the values: a cookie carrying it stays valid, but a visitor who still carries it is redrawn.
export const EXPERIMENT_WEIGHTS: { [K in ExperimentKey]?: Record<ExperimentValue<K>, number> } = {}

function pick<T>(values: readonly T[]): T {
    return values[Math.floor(Math.random() * values.length)]
}

function pickWeighted<T extends string>(weights: Record<T, number>): T {
    const entries = (Object.entries(weights) as [T, number][]).filter(([, weight]) => weight > 0)
    let remaining = Math.random() * entries.reduce((total, [, weight]) => total + weight, 0)
    for (const [value, weight] of entries) {
        if (remaining < weight) return value
        remaining -= weight
    }
    return entries[entries.length - 1][0]
}

export function drawVariant<K extends ExperimentKey>(key: K): ExperimentValue<K> {
    const weights = EXPERIMENT_WEIGHTS[key]
    return weights ? pickWeighted(weights) : pick(EXPERIMENT_VALUES[key])
}

export function isRetiredVariant<K extends ExperimentKey>(key: K, value: ExperimentValue<K>): boolean {
    return EXPERIMENT_WEIGHTS[key]?.[value] === 0
}

// A bot does not send the cookie back: it would be redrawn on every visit, and Google would read a
// different <h1> from one crawl to the next. So it is not enrolled and gets the canonical variant,
// the one a visitor who refuses the cookie already sees.
const CRAWLER_USER_AGENT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|quora link preview|whatsapp|lighthouse|pagespeed|headlesschrome/i

export function isCrawler(userAgent: string | null | undefined): boolean {
    return !userAgent || CRAWLER_USER_AGENT.test(userAgent)
}

// Takes the already decoded value: the proxy gets it that way from `request.cookies`, and the
// browser decodes it itself before calling. Each value is validated against the list of ITS key,
// and a key removed from the test is ignored.
export function parseExperimentCookie(raw: string | undefined | null): ExperimentVariants {
    const variants: Record<string, string> = {}
    if (!raw) return variants
    for (const pair of raw.split('|')) {
        const [key, value] = pair.split(':')
        const allowed = EXPERIMENT_VALUES[key as ExperimentKey] as readonly string[] | undefined
        if (allowed?.includes(value)) variants[key] = value
    }
    return variants
}

// The cookie carries every test in a single value, so changing one variant means rewriting the
// whole line.
export function serializeExperimentVariants(variants: ExperimentVariants): string {
    return EXPERIMENT_KEYS.filter(key => variants[key])
        .map(key => `${key}:${variants[key]}`)
        .join('|')
}

// Buckets go out as super-properties rather than dedicated events: every `cta_clicked` or
// `account_created` then carries them on its own, which is enough to split the funnel down to
// signup without instrumenting one more surface.
export function experimentProperties(variants: ExperimentVariants): Record<string, string> {
    const properties: Record<string, string> = {}
    for (const key of EXPERIMENT_KEYS) {
        const value = variants[key]
        if (value) properties[`ab_${key}`] = value
    }
    return properties
}

// Earlier tests lived under these names, and their value stays in localStorage once the cookie has
// expired: without removing them, every event of a returning visitor would still carry the bucket
// of a title no longer live, next to the one of the current test.
export const STALE_EXPERIMENT_PROPERTIES = [
    'ab_hero',
    'ab_hero2',
    'ab_hero3',
    'ab_hero4',
    'ab_hero5',
    'ab_hero6',
    'ab_hero7',
    'ab_hero_composer',
    'ab_hero_visual',
    'ab_hero_band',
    'ab_price1',
    'ab_hero_scene1',
]

export function readExperimentCookie(): ExperimentVariants {
    return parseExperimentCookie(readCookie(EXPERIMENT_COOKIE))
}

// Same options as the cookie set by the proxy, otherwise a second cookie would sit next to it
// instead of overwriting it.
export function writeExperimentVariants(variants: ExperimentVariants) {
    writeSharedCookie(EXPERIMENT_COOKIE, encodeURIComponent(serializeExperimentVariants(variants)), EXPERIMENT_COOKIE_MAX_AGE)
}

export function clearExperimentCookie() {
    writeSharedCookie(EXPERIMENT_COOKIE, '', 0)
}
