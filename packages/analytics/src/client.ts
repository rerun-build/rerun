import posthog from 'posthog-js'
import type { BeforeSendFn } from 'posthog-js'
import { readCookie, sharedCookieDomain, writeSharedCookie } from '@rerun/contracts'
import {
    ATTRIBUTION_COOKIE,
    ATTRIBUTION_KEYS,
    LAST_ATTRIBUTION_COOKIE,
    SIGNUP_INTENT_COOKIE,
    WORKSPACE_GROUP,
    attributionTouches,
    parseAttribution,
    toAttribution,
    type AnalyticsEventMap,
    type Attribution,
    type AttributionKey,
    type AttributionTouches,
    type EventName,
} from './index'
import { EXPERIMENT_COOKIE } from './experiments'
import { campaignPropertiesOf, firstClickId, isCampaignParam, isPaidVisit, PASSIVE_EVENTS, visitSource, visitTemperature, type VisitSignal, type VisitSource } from './visit'

// Nothing in here is allowed to touch the browser storage before `startAnalytics` has been called,
// which the apps do on load for everyone who has not refused: the consent model is opt-out, so
// only an explicit refusal keeps this closed, and `stopAnalytics` is what a refusal calls. The
// guard lives here rather than on the call sites: the `rr_*` cookies exist only to feed PostHog,
// so gating the writer gates all of them at once.
//
// PostHog itself is never `init`ed before then. `opt_out_capturing_by_default` would not be
// enough: it leaves the persistence on, and `init` loads the remote config over the network no
// matter what. `capture` / `identify` / `register` / `reset` on an uninitialised instance are
// silent no-ops, so the existing call sites need no guard of their own.
//
// A refusal leaves exactly one thing on, `startSessionReplay`: PostHog boots with its persistence
// in memory and a `before_send` that lets nothing but the replay out. The session is watchable
// without a byte written to the device, without an identity on it and without a single analytics
// event. `storageAllowed` stays false there, which is what keeps `track` and `identifyPerson`
// closed even though the instance is live.
//
// `events` is a page that is not a page to the visitor: a small window of the desktop app around its
// main one. Its explicit events and its errors go out, never a pageview, a click, a web vital or a replay.
type AnalyticsMode = 'off' | 'replay' | 'events' | 'full'

let storageAllowed = false
let mode: AnalyticsMode = 'off'

const VISIT_COOKIE = 'rr_visit'

// Every cookie this module writes, cleared when consent is withdrawn.
const FUNNEL_COOKIES = [
    ATTRIBUTION_COOKIE,
    LAST_ATTRIBUTION_COOKIE,
    VISIT_COOKIE,
    SIGNUP_INTENT_COOKIE,
    'rr_verif_sent_at',
    'rr_signup_at',
    'rr_ab_person',
    EXPERIMENT_COOKIE,
]

const HYDRATION_MISMATCH = /Minified React error #(418|423|425)\b/

// Chrome and Edge wrap every translated string in a <font>, and Google Translate marks <html> on top.
// We never render a <font> ourselves.
function isPageTranslated(): boolean {
    if (typeof document === 'undefined') return false
    const root = document.documentElement.classList
    return root.contains('translated-ltr') || root.contains('translated-rtl') || document.querySelector('font') !== null
}

// A translator rewrites the server HTML before React hydrates it, so a translated page fails
// hydration for a reason that is not ours. React recovers by rendering on the client; the report is
// noise that buries the real mismatches, which still go through on an untranslated page.
export const dropHydrationNoiseOnTranslatedPage: BeforeSendFn = event => {
    if (event?.event !== '$exception') return event
    const exceptions = (event.properties?.$exception_list ?? []) as { value?: string }[]
    const isHydrationMismatch = exceptions.some(exception => HYDRATION_MISMATCH.test(exception.value ?? ''))
    return isHydrationMismatch && isPageTranslated() ? null : event
}

// Every event leaves with the campaign of its own URL only, the first touch under its `ft_*` names and
// where its visit came from.
const prepareEvent: BeforeSendFn = event => {
    const kept = dropHydrationNoiseOnTranslatedPage(event)
    if (!kept || kept.event === '$snapshot' || !storageAllowed) return kept
    const properties = { ...kept.properties }
    for (const name of Object.keys(properties)) {
        if (isCampaignParam(name)) delete properties[name]
    }
    const visit = currentVisit({ canStart: !PASSIVE_EVENTS.has(kept.event) })
    kept.properties = {
        ...properties,
        ...campaignPropertiesOf(properties.$current_url as string | undefined),
        ...firstTouchProperties(),
        ...(visit && visitProperties(visit)),
    }
    return kept
}

const POSTHOG_BASE_CONFIG = {
    api_host: '/ingest',
    ui_host: 'https://eu.posthog.com',
    defaults: '2026-01-30',
    capture_exceptions: true,
    cross_subdomain_cookie: true,
    persistence: 'localStorage+cookie',
    // On by default, it keeps the campaign of the landing page in the tab's session storage and sends it
    // with every later event, long after the URL stopped carrying it. `prepareEvent` reads it off each URL.
    save_campaign_params: false,
    before_send: prepareEvent,
    // Whether web vitals are captured stays the project's setting; this only adds to each one the
    // element behind the LCP and the target of the INP.
    capture_performance: { web_vitals_attribution: true },
} as const

// PostHog builds the properties of a `$snapshot` from the replay payload and a distinct id alone,
// never from the super properties, so a recording whose distinct id stays the in-memory anonymous
// one carries nothing that points back at a person. Everything that would carry more is dropped on
// the way out; the capture flags below only spare the browser the work of producing events this
// function is going to refuse anyway.
const replaySnapshotsOnly: BeforeSendFn = event => (event?.event === '$snapshot' ? event : null)

const POSTHOG_REPLAY_ONLY_CONFIG = {
    ...POSTHOG_BASE_CONFIG,
    persistence: 'memory',
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_exceptions: false,
    capture_performance: false,
    capture_heatmaps: false,
    disable_surveys: true,
    before_send: replaySnapshotsOnly,
} as const

const POSTHOG_EVENTS_ONLY_CONFIG = {
    ...POSTHOG_BASE_CONFIG,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_performance: false,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    disable_session_recording: true,
    disable_surveys: true,
} as const

// An event sent as the page goes away can die in the batch queue: PostHog has already flushed it on
// its own `pagehide`, and a hidden tab may be frozen or killed before the next flush. `leavingPage`
// sends it on its own, as a beacon. `set` and `setOnce` land on the person, for the cohorts.
export function track<E extends EventName>(
    event: E,
    properties: AnalyticsEventMap[E],
    options?: { leavingPage?: boolean; set?: Record<string, unknown>; setOnce?: Record<string, unknown> },
) {
    if (!storageAllowed) return
    if (process.env.NODE_ENV === 'development') console.info(`[track] ${event}`, properties, ...(options?.set ? [{ $set: options.set }] : []))
    posthog.capture(event, properties, {
        ...(options?.leavingPage && { transport: 'sendBeacon', send_instantly: true }),
        ...(options?.set && { $set: options.set }),
        ...(options?.setOnce && { $set_once: options.setOnce }),
    })
}

const DAY_SECONDS = 24 * 60 * 60

export function setSharedCookie(name: string, value: string, maxAgeDays = 90) {
    if (!storageAllowed) return
    writeSharedCookie(name, encodeURIComponent(value), maxAgeDays * DAY_SECONDS)
}

// Deleting is always allowed: withdrawing consent has to be able to clean up after itself.
export function deleteSharedCookie(name: string) {
    writeSharedCookie(name, '', 0)
}

export { readCookie as getCookie }

function referrerDomain(): string | undefined {
    if (typeof document === 'undefined' || !document.referrer) return undefined
    try {
        const host = new URL(document.referrer).hostname
        if (host.endsWith('rerun.build')) return undefined
        return host || undefined
    } catch {
        return undefined
    }
}

let pendingAttribution: Attribution | undefined

// The landing's own buttons send to the app with `utm_source=landing_hero_cta` and the like: a label of
// the button, not of the campaign that brought the visitor to the landing.
const LANDING_BUTTON_SOURCE = 'landing_'

// Everything but the referrer and a landing button says a campaign or an ad brought the visit.
function carriesCampaign(attribution: Attribution): boolean {
    return ATTRIBUTION_KEYS.some(key => {
        if (key === 'referrer_domain') return false
        if (key === 'utm_source') return !!attribution.utm_source && !attribution.utm_source.startsWith(LANDING_BUTTON_SOURCE)
        return !!attribution[key]
    })
}

// A visitor sent to the sign-in carries the page they were going to, query included, in `next`.
function nextPathParams(params: URLSearchParams): Record<string, string> {
    const next = params.get('next')
    if (!next?.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return {}
    try {
        return Object.fromEntries(new URL(next, window.location.origin).searchParams)
    } catch {
        return {}
    }
}

function arrivalParams(): Record<string, string> {
    const params = new URLSearchParams(window.location.search)
    return { ...nextPathParams(params), ...Object.fromEntries(params) }
}

// Read on arrival, kept in memory only. Without this a visitor landing with `?utm_source=x` who
// navigates client-side before accepting would lose their UTMs: by then the URL no longer carries
// them and the cookie was never allowed to be written.
export function rememberAttribution() {
    if (typeof window === 'undefined' || pendingAttribution) return

    const attribution = toAttribution({ ...arrivalParams(), referrer_domain: referrerDomain() })
    if (Object.keys(attribution).length === 0) return

    pendingAttribution = attribution
}

// The first touch is written once. The last one is written again by every visit a campaign or an ad
// brings, never by a bare referrer: the return from a Google sign-in or a Stripe page carries one.
export function persistAttribution() {
    if (!pendingAttribution) return
    const arrival = JSON.stringify(pendingAttribution)
    if (!readCookie(ATTRIBUTION_COOKIE)) setSharedCookie(ATTRIBUTION_COOKIE, arrival)
    if (carriesCampaign(pendingAttribution)) setSharedCookie(LAST_ATTRIBUTION_COOKIE, arrival)
}

// The first touch rides every event under its own names, so a later visit never passes for it. The
// cookie keeps the names it was written with.
const FIRST_TOUCH_NAMES: Partial<Record<AttributionKey, string>> = {
    utm_source: 'ft_source',
    utm_medium: 'ft_medium',
    utm_campaign: 'ft_campaign',
    utm_content: 'ft_content',
    referrer_domain: 'ft_referrer_domain',
}

const CLICK_ID_KEYS = ['gclid', 'fbclid', 'twclid', 'li_fat_id'] as const

function firstTouchProperties(): Record<string, string> {
    const first = parseAttribution(readCookie(ATTRIBUTION_COOKIE))
    const properties: Record<string, string> = {}
    for (const [key, name] of Object.entries(FIRST_TOUCH_NAMES)) {
        const value = first[key as AttributionKey]
        if (value) properties[name] = value
    }
    const clickParam = CLICK_ID_KEYS.find(key => first[key])
    if (clickParam) {
        properties.ft_click_id = first[clickParam]!
        properties.ft_click_id_param = clickParam
    }
    return properties
}

// A visit ends after 30 minutes without an event, like a PostHog session. It lives in a cookie shared
// by the site and the app, which PostHog's own localStorage is not.
type Visit = { number: number; source: VisitSource; paid: boolean; campaign?: string; seenAt: number }

const VISIT_IDLE_MS = 30 * 60 * 1000
const VISIT_TOUCH_MS = 60 * 1000
const VISIT_COOKIE_DAYS = 365
const MAX_CAMPAIGN_LENGTH = 100

let visitInMemory: Visit | undefined
// A page load's URL and referrer only ever describe the visit it starts or joins: one that starts again
// after the tab sat idle came from nowhere.
let arrivalCounted = false

function readVisitCookie(): Visit | undefined {
    const raw = readCookie(VISIT_COOKIE)
    if (!raw) return undefined
    try {
        const visit = JSON.parse(raw) as Visit
        return Number.isFinite(visit.number) && Number.isFinite(visit.seenAt) ? visit : undefined
    } catch {
        return undefined
    }
}

function saveVisit(visit: Visit) {
    visitInMemory = visit
    setSharedCookie(VISIT_COOKIE, JSON.stringify(visit), VISIT_COOKIE_DAYS)
}

// A device PostHog already knew before the visit counter shipped has been here at least once.
function knownToPosthog(): boolean {
    return /(?:^|; )ph_[^=]*_posthog=/.test(document.cookie)
}

function arrivalSignal(): VisitSignal & { campaign?: string } {
    const params = arrivalParams()
    return {
        utmSource: params.utm_source,
        utmMedium: params.utm_medium,
        clickParam: firstClickId(new URLSearchParams(params))?.param,
        referrerDomain: referrerDomain(),
        campaign: params.utm_campaign?.slice(0, MAX_CAMPAIGN_LENGTH),
    }
}

// Only what the visitor does opens a visit: a `$pageleave` sent by a tab closed after an hour idle reads
// no visit at all rather than counting a new one.
function currentVisit({ canStart }: { canStart: boolean }): Visit | undefined {
    if (!storageAllowed || typeof window === 'undefined') return undefined
    const now = Date.now()
    const arrivedNow = !arrivalCounted
    arrivalCounted = true
    const stored = readVisitCookie() ?? visitInMemory
    if (stored && now - stored.seenAt <= VISIT_IDLE_MS) {
        if (now - stored.seenAt >= VISIT_TOUCH_MS) saveVisit({ ...stored, seenAt: now })
        return stored
    }
    if (!canStart) return undefined

    const signal = arrivedNow ? arrivalSignal() : {}
    const visit: Visit = {
        number: (stored?.number ?? (knownToPosthog() ? 1 : 0)) + 1,
        source: visitSource(signal),
        paid: isPaidVisit(signal),
        campaign: 'campaign' in signal ? signal.campaign : undefined,
        seenAt: now,
    }
    saveVisit(visit)
    return visit
}

function visitProperties(visit: Visit) {
    return {
        visit_source: visit.source,
        visit_paid: visit.paid,
        visit_number: visit.number,
        temperature: visitTemperature(visit),
    }
}

// `lateExtensions` is for a page that has to paint fast on a modest phone: the recorder, the
// heatmaps and the dead clicks script they pull in (~70 KB and two long tasks) wait for the
// visitor's first gesture, or a few seconds after `load`, and surveys are not loaded at all. The
// replay then starts from that moment, not from the first millisecond.
// `replay: false` keeps the screen from being recorded at all, while events and errors still go out: an
// organization may ask it for one of its workspaces.
type PosthogRuntime = { token?: string; debug?: boolean; lateExtensions?: boolean; replay?: boolean }

const NO_REPLAY_CONFIG = { disable_session_recording: true } as const

// The page's own answer, once it knows the workspace the tab is in (`setSessionReplay`): it outlives the
// `replay` a later start is handed, read off the page before that was known.
let decidedReplay: boolean | null = null
let replayOn = true
// Whether the recorder may be started or stopped yet: never before `init`, and with `lateExtensions` not
// before the first gesture.
let recorderArmed = false
// A refusal's replay held back while the page did not allow it: started if it comes to allow it.
let heldReplayOnly: PosthogRuntime | null = null

function applyReplay() {
    if (mode === 'off' || !recorderArmed) return
    if (replayOn) posthog.startSessionRecording()
    else posthog.stopSessionRecording()
}

export function setSessionReplay(on: boolean) {
    const changed = decidedReplay !== on
    decidedReplay = on
    replayOn = on
    if (on && heldReplayOnly) {
        const runtime = heldReplayOnly
        heldReplayOnly = null
        startSessionReplay(runtime)
        return
    }
    if (changed) applyReplay()
}

const LATE_EXTENSIONS_CONFIG = {
    disable_session_recording: true,
    capture_heatmaps: false,
    capture_dead_clicks: false,
    disable_surveys: true,
} as const

// A build running on this machine (a local `next start`, a test run) is never a visitor, whatever token
// it was built with.
function onLoopbackHost(): boolean {
    const host = location.hostname
    return host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(host)
}

const LATE_EXTENSIONS_FALLBACK_MS = 6000
const FIRST_GESTURES = ['pointerdown', 'mousemove', 'keydown', 'scroll', 'touchstart'] as const

function onFirstGestureOrLater(start: () => void) {
    let started = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const run = () => {
        if (started) return
        started = true
        clearTimeout(timer)
        for (const gesture of FIRST_GESTURES) window.removeEventListener(gesture, run)
        start()
    }

    for (const gesture of FIRST_GESTURES) window.addEventListener(gesture, run, { once: true, passive: true })

    const armFallback = () => {
        timer = setTimeout(run, LATE_EXTENSIONS_FALLBACK_MS)
    }
    if (document.readyState === 'complete') armFallback()
    else window.addEventListener('load', armFallback, { once: true })
}

export function startAnalytics({
    token,
    debug = false,
    captureAttribution = false,
    lateExtensions = false,
    replay = true,
}: PosthogRuntime & { captureAttribution?: boolean }) {
    storageAllowed = true
    if (captureAttribution) persistAttribution()
    // Before `init`, so a device PostHog already knew is told apart from a new one.
    currentVisit({ canStart: true })

    // A deployment without a token has analytics deliberately off (staging, local dev). The `rr_*`
    // cookies still work there, which is what makes the funnel testable without a PostHog project. A
    // loopback host gets the same.
    if (!token || mode === 'full' || mode === 'events' || onLoopbackHost()) return

    // An instance already running for the replay alone cannot be widened in place: its persistence,
    // its autocapture and its `before_send` are all read at `init`. So the visitor who accepts
    // after having refused gets a reload, which comes back through here with the consent cookie
    // already written and `mode` back to `off`.
    if (mode === 'replay') {
        location.reload()
        return
    }

    mode = 'full'
    replayOn = decidedReplay ?? replay
    if (!lateExtensions) {
        posthog.init(token, { ...POSTHOG_BASE_CONFIG, ...(replayOn ? {} : NO_REPLAY_CONFIG), debug })
        recorderArmed = true
        return
    }

    posthog.init(token, { ...POSTHOG_BASE_CONFIG, ...LATE_EXTENSIONS_CONFIG, debug })
    // Heatmaps and dead clicks go back to the project settings. `set_config` skips `undefined`, so
    // the client-side `false` is cleared on the config itself; the `set_config` inside
    // `startSessionRecording`, or `stopSessionRecording` without a replay, then has every extension
    // read it again.
    onFirstGestureOrLater(() => {
        posthog.config.capture_heatmaps = undefined
        posthog.config.capture_dead_clicks = undefined
        recorderArmed = true
        applyReplay()
    })
}

// Only ever called with consent: a refusal starts nothing on such a page, not even the replay. The
// recorder is never armed, so a later `setSessionReplay` cannot start one.
export function startEventAnalytics({ token, debug = false }: PosthogRuntime) {
    storageAllowed = true
    if (!token || mode !== 'off' || onLoopbackHost()) return
    mode = 'events'
    posthog.init(token, { ...POSTHOG_EVENTS_ONLY_CONFIG, debug })
}

// The one measurement a refusal does not switch off. Only ever called for a visitor who refused,
// so it must stay storage-free and anonymous: see `POSTHOG_REPLAY_ONLY_CONFIG`.
// With the replay off, a refusal leaves nothing to run until the page allows it.
export function startSessionReplay(runtime: PosthogRuntime) {
    const { token, debug = false, lateExtensions = false, replay = true } = runtime
    if (!token || mode !== 'off' || onLoopbackHost()) return
    replayOn = decidedReplay ?? replay
    if (!replayOn) {
        heldReplayOnly = runtime
        return
    }
    mode = 'replay'
    if (!lateExtensions) {
        posthog.init(token, { ...POSTHOG_REPLAY_ONLY_CONFIG, debug })
        recorderArmed = true
        return
    }

    // `before_send` refuses heatmaps and dead clicks here anyway, so they are never loaded.
    posthog.init(token, { ...POSTHOG_REPLAY_ONLY_CONFIG, ...LATE_EXTENSIONS_CONFIG, debug })
    onFirstGestureOrLater(() => {
        recorderArmed = true
        applyReplay()
    })
}

// Gated like the cookies rather than like `capture`: an `identify` writes the email into the
// distinct id of the instance, which is the one property a `$snapshot` carries, so letting it
// through in replay-only mode would put a name on a recording a visitor refused to be measured by.
export function identifyPerson(
    distinctId: string,
    properties?: Record<string, unknown>,
    propertiesSetOnce?: Record<string, unknown>,
) {
    if (!storageAllowed) return
    posthog.identify(distinctId, properties, propertiesSetOnce)
}

let sentGroupProperties: { key: string; json: string } | null = null

// Gated like `identifyPerson`: the group is written into the persistence, and in replay-only mode it
// would end up on a recording. `posthog.reset()` drops it on sign-out.
// Properties make posthog-js send a `$groupidentify` even for the group it already holds, so they go
// out only for a group new to this person or a change seen in this page, never on every load.
export function joinWorkspaceGroup(workspaceId: number, properties?: Record<string, unknown>) {
    if (!storageAllowed) return
    const key = String(workspaceId)
    const json = JSON.stringify(properties ?? {})
    const isNewGroup = posthog.getGroups()[WORKSPACE_GROUP] !== key
    const changedHere = sentGroupProperties?.key === key && sentGroupProperties.json !== json
    if (properties && (isNewGroup || changedHere)) {
        if (process.env.NODE_ENV === 'development') console.info(`[group] ${WORKSPACE_GROUP} ${key}`, properties)
        posthog.group(WORKSPACE_GROUP, key, properties)
        sentGroupProperties = { key, json }
        return
    }
    if (sentGroupProperties?.key !== key) sentGroupProperties = { key, json }
    posthog.group(WORKSPACE_GROUP, key)
}

function deleteEverywhere(name: string) {
    const base = [`${name}=`, 'path=/', 'max-age=0']
    document.cookie = base.join('; ')
    const domain = sharedCookieDomain(location.hostname)
    if (domain) document.cookie = [...base, `domain=${domain}`].join('; ')
}

function clearPosthogStorage() {
    for (const cookie of document.cookie.split('; ')) {
        const name = cookie.split('=')[0]
        if (name.startsWith('ph_')) deleteEverywhere(name)
    }
    try {
        for (const key of Object.keys(localStorage)) {
            if (key.startsWith('ph_') || key.startsWith('__ph_opt_in_out_')) localStorage.removeItem(key)
        }
    } catch {
        // localStorage can be denied outright, and the cookies are already gone
    }
}

// PostHog cannot be un-initialised: autocapture, pageleave and the exception handlers stay wired
// whatever we call. So the storage is wiped, persistence is turned off to stop it being written
// again, and the page is reloaded to drop the listeners. `opt_out_capturing()` is deliberately not
// called, it would write an orphan `__ph_opt_in_out_*` key of its own.
export function stopAnalytics(replay?: PosthogRuntime) {
    if (typeof window === 'undefined') return
    storageAllowed = false
    for (const name of FUNNEL_COOKIES) deleteEverywhere(name)
    clearPosthogStorage()

    // The reload is what hands the replay over: the page comes back with the refusal in the cookie,
    // and the app starts PostHog again in replay-only mode. Nothing to hand over when it was never
    // running, so that case starts the replay on the spot.
    if (mode === 'full' || mode === 'events') {
        posthog.set_config({ disable_persistence: true })
        location.reload()
        return
    }
    if (replay) startSessionReplay(replay)
}

// What PostHog kept of the first visit, for a person whose cookie is gone.
function posthogFirstTouch(): Attribution {
    return toAttribution(
        Object.fromEntries(
            ATTRIBUTION_KEYS.map(key => [key, posthog.get_property(key === 'referrer_domain' ? '$initial_referring_domain' : `$initial_${key}`)]),
        ),
    )
}

export function readAttribution(): AttributionTouches {
    const cookie = parseAttribution(readCookie(ATTRIBUTION_COOKIE))
    const first = Object.keys(cookie).length > 0 ? cookie : posthogFirstTouch()
    return attributionTouches(first, parseAttribution(readCookie(LAST_ATTRIBUTION_COOKIE))) ?? { first, last: first }
}
