// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const posthog = vi.hoisted(() => ({
    init: vi.fn(),
    capture: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
    set_config: vi.fn(),
    group: vi.fn(),
    getGroups: vi.fn((): Record<string, string> => ({})),
    config: {} as Record<string, unknown>,
}))

vi.mock('posthog-js', () => ({ default: posthog }))

// `mode` lives in the module: each test starts from a fresh one.
async function freshClient() {
    vi.resetModules()
    return import('./client')
}

function firstGesture() {
    window.dispatchEvent(new Event('pointerdown'))
}

// happy-dom opens on a localhost URL, where PostHog never starts.
const at = (url: string) => (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url)

beforeEach(() => {
    vi.clearAllMocks()
    posthog.config = {}
    posthog.getGroups.mockReturnValue({})
    at('https://app.rerun.build/')
})

describe('startAnalytics', () => {
    it('records the screen by default', async () => {
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(posthog.init.mock.calls[0][1]).not.toHaveProperty('disable_session_recording')
    })

    it('keeps events but never records the screen with the replay off', async () => {
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't', replay: false })
        expect(posthog.init.mock.calls[0][1]).toMatchObject({ disable_session_recording: true, persistence: 'localStorage+cookie', capture_exceptions: true })
    })

    it('starts the recorder on the first gesture, unless the replay is off', async () => {
        const on = await freshClient()
        on.startAnalytics({ token: 't', lateExtensions: true })
        firstGesture()
        expect(posthog.startSessionRecording).toHaveBeenCalledOnce()

        vi.clearAllMocks()
        const off = await freshClient()
        off.startAnalytics({ token: 't', lateExtensions: true, replay: false })
        firstGesture()
        expect(posthog.startSessionRecording).not.toHaveBeenCalled()
        expect(posthog.stopSessionRecording).toHaveBeenCalledOnce()
        expect(posthog.config).toMatchObject({ capture_heatmaps: undefined, capture_dead_clicks: undefined })
    })
})

describe('startEventAnalytics', () => {
    it('sends explicit events and errors, never a pageview, a click, a web vital or a replay', async () => {
        const { startEventAnalytics, setSessionReplay, track } = await freshClient()
        startEventAnalytics({ token: 't' })
        expect(posthog.init.mock.calls[0][1]).toMatchObject({
            autocapture: false,
            capture_pageview: false,
            capture_pageleave: false,
            capture_performance: false,
            capture_heatmaps: false,
            capture_dead_clicks: false,
            disable_session_recording: true,
            capture_exceptions: true,
        })
        setSessionReplay(true)
        firstGesture()
        expect(posthog.startSessionRecording).not.toHaveBeenCalled()
        track('desktop_window_message_sent', { window: 'coworker_dock', to: 'coworker' })
        expect(posthog.capture).toHaveBeenCalledWith('desktop_window_message_sent', { window: 'coworker_dock', to: 'coworker' }, {})
    })

    it('never starts a second instance over a page already measured', async () => {
        const { startAnalytics, startEventAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        startEventAnalytics({ token: 't' })
        expect(posthog.init).toHaveBeenCalledOnce()
    })
})

describe('startSessionReplay', () => {
    it('runs the anonymous replay after a refusal', async () => {
        const { startSessionReplay } = await freshClient()
        startSessionReplay({ token: 't' })
        expect(posthog.init).toHaveBeenCalledOnce()
    })

    it('runs nothing after a refusal when the replay is off', async () => {
        const { startSessionReplay } = await freshClient()
        startSessionReplay({ token: 't', replay: false })
        expect(posthog.init).not.toHaveBeenCalled()
    })
})

describe('on this machine', () => {
    it.each(['http://localhost:3050/', 'http://acme.localhost:3050/', 'http://127.0.0.1:55010/', 'http://[::1]:3000/'])('never starts PostHog on %s, consent or not', async url => {
        at(url)
        const { startAnalytics, startSessionReplay } = await freshClient()
        startAnalytics({ token: 't' })
        startSessionReplay({ token: 't' })
        expect(posthog.init).not.toHaveBeenCalled()
    })

    it('still writes the funnel cookies, so the funnel stays testable locally', async () => {
        at('http://localhost:3050/')
        const { startAnalytics, setSharedCookie, getCookie } = await freshClient()
        startAnalytics({ token: 't' })
        setSharedCookie('rr_signup_at', '1')
        expect(getCookie('rr_signup_at')).toBe('1')
    })

    it('starts PostHog on the app', async () => {
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(posthog.init).toHaveBeenCalledOnce()
    })
})

describe('setSessionReplay', () => {
    it('stops a recorder already running once the workspace turns out to have it off', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        startAnalytics({ token: 't', lateExtensions: true })
        firstGesture()
        expect(posthog.startSessionRecording).toHaveBeenCalledOnce()

        setSessionReplay(false)
        expect(posthog.stopSessionRecording).toHaveBeenCalledOnce()
    })

    it('starts a held recorder once the workspace allows it, and only once', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        startAnalytics({ token: 't', lateExtensions: true, replay: false })
        firstGesture()
        expect(posthog.startSessionRecording).not.toHaveBeenCalled()

        setSessionReplay(true)
        setSessionReplay(true)
        expect(posthog.startSessionRecording).toHaveBeenCalledOnce()
    })

    it('waits for the first gesture before touching the recorder', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        startAnalytics({ token: 't', lateExtensions: true })
        setSessionReplay(false)
        expect(posthog.stopSessionRecording).not.toHaveBeenCalled()

        firstGesture()
        expect(posthog.startSessionRecording).not.toHaveBeenCalled()
        expect(posthog.stopSessionRecording).toHaveBeenCalledOnce()
    })

    it('runs the replay of a refusal held back once the workspace allows it', async () => {
        const { startSessionReplay, setSessionReplay } = await freshClient()
        startSessionReplay({ token: 't', replay: false })
        expect(posthog.init).not.toHaveBeenCalled()

        setSessionReplay(true)
        expect(posthog.init).toHaveBeenCalledOnce()
    })

    it('outlives the runtime of a later start, such as accepting the cookies', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        setSessionReplay(false)
        startAnalytics({ token: 't' })
        expect(posthog.init.mock.calls[0][1]).toMatchObject({ disable_session_recording: true })
    })
})

describe('joinWorkspaceGroup', () => {
    it('stays closed until analytics is allowed', async () => {
        const { joinWorkspaceGroup, startSessionReplay } = await freshClient()
        joinWorkspaceGroup(42, { name: 'Acme' })
        startSessionReplay({ token: 't' })
        joinWorkspaceGroup(42, { name: 'Acme' })
        expect(posthog.group).not.toHaveBeenCalled()
    })

    it('puts the person in the workspace group once analytics runs', async () => {
        const { joinWorkspaceGroup, startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        joinWorkspaceGroup(42, { name: 'Acme' })
        expect(posthog.group).toHaveBeenCalledWith('workspace', '42', { name: 'Acme' })
    })

    it('sends no group properties on a page load where the person is already in the group', async () => {
        const { joinWorkspaceGroup, startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        posthog.getGroups.mockReturnValue({ workspace: '42' })
        joinWorkspaceGroup(42, { name: 'Acme' })
        expect(posthog.group).toHaveBeenCalledWith('workspace', '42')
    })

    it('sends the name again when the workspace is renamed in the page', async () => {
        const { joinWorkspaceGroup, startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        posthog.getGroups.mockReturnValue({ workspace: '42' })
        joinWorkspaceGroup(42, { name: 'Acme' })
        joinWorkspaceGroup(42, { name: 'Acme 2' })
        expect(posthog.group).toHaveBeenLastCalledWith('workspace', '42', { name: 'Acme 2' })
    })

    it('sends the onboarding answers after the name, in the same page (RER-1313)', async () => {
        const { joinWorkspaceGroup, startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        posthog.getGroups.mockReturnValue({ workspace: '42' })
        joinWorkspaceGroup(42, { name: 'Acme' })
        joinWorkspaceGroup(42, { onboarding_industry: 'saas' })
        expect(posthog.group).toHaveBeenLastCalledWith('workspace', '42', { onboarding_industry: 'saas' })
    })
})

describe('attribution', () => {
    function arriveOn(search: string) {
        window.history.replaceState({}, '', `/${search}`)
    }

    function cookie(name: string) {
        const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
        // happy-dom keeps a cookie deleted with `max-age=0` as an empty value, where a browser drops it.
        return match?.[1] ? JSON.parse(decodeURIComponent(match[1])) : undefined
    }

    beforeEach(() => {
        at('http://localhost:3050/')
        for (const name of ['rr_attribution', 'rr_last_attribution']) document.cookie = `${name}=; path=/; max-age=0`
        posthog.get_property = vi.fn()
    })

    it('keeps the ad click id, the medium and the content of the first visit', async () => {
        arriveOn('?utm_source=meta&utm_medium=paid&utm_content=ad_b&fbclid=abc123&ignored=1')
        const client = await freshClient()
        client.rememberAttribution()
        client.startAnalytics({ captureAttribution: true })

        const touch = { utm_source: 'meta', utm_medium: 'paid', utm_content: 'ad_b', fbclid: 'abc123' }
        expect(cookie('rr_attribution')).toEqual(touch)
        expect(cookie('rr_last_attribution')).toEqual(touch)
        expect(client.readAttribution()).toEqual({ first: touch, last: touch })
    })

    it('freezes the first touch and moves the last one to the next ad', async () => {
        arriveOn('?utm_source=meta&utm_content=ad_a')
        const before = await freshClient()
        before.rememberAttribution()
        before.startAnalytics({ captureAttribution: true })

        arriveOn('?utm_source=google&gclid=g1')
        const after = await freshClient()
        after.rememberAttribution()
        after.startAnalytics({ captureAttribution: true })

        expect(after.readAttribution()).toEqual({ first: { utm_source: 'meta', utm_content: 'ad_a' }, last: { utm_source: 'google', gclid: 'g1' } })
    })

    async function arrive(search: string, referrer = '') {
        arriveOn(search)
        Object.defineProperty(document, 'referrer', { value: referrer, configurable: true })
        const client = await freshClient()
        client.rememberAttribution()
        client.startAnalytics({ captureAttribution: true })
        Object.defineProperty(document, 'referrer', { value: '', configurable: true })
        return client
    }

    it('lets a bare referrer start the first touch but never move the last one', async () => {
        const site = await arrive('', 'https://news.ycombinator.com/')
        expect(site.readAttribution().first).toEqual({ referrer_domain: 'news.ycombinator.com' })
        await arrive('?utm_source=meta')
        const after = await arrive('', 'https://www.google.com/')
        expect(after.readAttribution()).toEqual({ first: { referrer_domain: 'news.ycombinator.com' }, last: { utm_source: 'meta' } })
    })

    it.each([
        ['a button of the landing', '?utm_source=landing_hero_cta', ''],
        ['the return from a Google sign-in', '', 'https://accounts.google.com/'],
        ['the return from an Apple sign-in', '', 'https://appleid.apple.com/'],
    ])('never takes %s for the first touch, and leaves it to the campaign that follows', async (_case, search, referrer) => {
        const direct = await arrive(search, referrer)
        expect(cookie('rr_attribution')).toBeUndefined()
        expect(direct.readAttribution()).toEqual({ first: {}, last: {} })

        const campaign = await arrive('?utm_source=youtube&utm_content=video-1')
        expect(campaign.readAttribution().first).toEqual({ utm_source: 'youtube', utm_content: 'video-1' })
    })

    it('replaces the first touch an earlier version wrote for a button', async () => {
        document.cookie = `rr_attribution=${encodeURIComponent(JSON.stringify({ utm_source: 'landing_hero_cta' }))}; path=/`
        const client = await arrive('?utm_source=youtube')
        expect(client.readAttribution().first).toEqual({ utm_source: 'youtube' })
    })

    it('never lets a button of the landing move the last touch', async () => {
        arriveOn('?utm_source=meta&fbclid=f1')
        const before = await freshClient()
        before.rememberAttribution()
        before.startAnalytics({ captureAttribution: true })

        arriveOn('?utm_source=landing_hero_cta')
        const after = await freshClient()
        after.rememberAttribution()
        after.startAnalytics({ captureAttribution: true })

        expect(after.readAttribution()).toEqual({ first: { utm_source: 'meta', fbclid: 'f1' }, last: { utm_source: 'meta', fbclid: 'f1' } })
    })

    it('reads the campaign of the page a visitor sent to the sign-in was going to', async () => {
        arriveOn(`?next=${encodeURIComponent('/sign-in?utm_source=meta&fbclid=abc')}`)
        const client = await freshClient()
        client.rememberAttribution()
        client.startAnalytics({ captureAttribution: true })

        expect(cookie('rr_attribution')).toEqual({ utm_source: 'meta', fbclid: 'abc' })
        expect(cookie('rr_last_attribution')).toEqual({ utm_source: 'meta', fbclid: 'abc' })
    })

    it('ignores a next that leaves the app', async () => {
        arriveOn(`?next=${encodeURIComponent('//evil.com/?utm_source=x')}`)
        const client = await freshClient()
        client.rememberAttribution()
        client.startAnalytics({ captureAttribution: true })

        expect(cookie('rr_attribution')).toBeUndefined()
    })

    it('writes nothing before the analytics are started, and clears both cookies on a refusal', async () => {
        arriveOn('?utm_source=meta&fbclid=abc')
        const client = await freshClient()
        client.rememberAttribution()
        client.persistAttribution()
        expect(cookie('rr_attribution')).toBeUndefined()

        client.startAnalytics({ captureAttribution: true })
        expect(cookie('rr_last_attribution')).toBeDefined()
        client.stopAnalytics()
        expect(cookie('rr_attribution')).toBeUndefined()
        expect(cookie('rr_last_attribution')).toBeUndefined()
    })

    it('clears the arm of the landing test on a refusal, in the app as on the landing', async () => {
        const client = await freshClient()
        client.startAnalytics({})
        document.cookie = 'rerun-ab=hero_scene1:board; path=/'
        client.stopAnalytics()
        expect(document.cookie).not.toMatch(/rerun-ab=[^;]/)
    })

    it('falls back on what PostHog kept of the first visit', async () => {
        arriveOn('')
        posthog.get_property = vi.fn((key: string) => ({ $initial_utm_source: 'linkedin', $initial_li_fat_id: 'li1', $initial_referring_domain: 'news.ycombinator.com' })[key])
        const client = await freshClient()
        const first = { utm_source: 'linkedin', li_fat_id: 'li1', referrer_domain: 'news.ycombinator.com' }
        expect(client.readAttribution()).toEqual({ first, last: first })
    })
})

// A negative age: happy-dom keeps a cookie of age 0 until its clock moves on, and the clock of these
// tests is set in the past.
function clearCookies() {
    for (const cookie of document.cookie.split('; ')) {
        const name = cookie.split('=')[0]
        if (!name) continue
        for (const domain of ['', '; domain=.rerun.build']) document.cookie = `${name}=; path=/; max-age=-1${domain}`
    }
}

function cookieJson(name: string) {
    const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
    return match?.[1] ? JSON.parse(decodeURIComponent(match[1])) : undefined
}

type SentEvent = { event: string; properties: Record<string, unknown> }

function send(event: string, properties: Record<string, unknown> = {}): SentEvent | null {
    const config = posthog.init.mock.calls.at(-1)![1] as { before_send: (event: unknown) => SentEvent | null }
    return config.before_send({ event, properties: { $current_url: location.href, ...properties } })
}

describe('the source of each visit', () => {
    beforeEach(() => {
        clearCookies()
        at('https://app.rerun.build/')
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date('2026-12-17T10:00:00Z'))
    })

    afterEach(() => {
        vi.useRealTimers()
    })

    it('no longer lets PostHog keep the campaign for the rest of the tab', async () => {
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(posthog.init.mock.calls[0][1]).toMatchObject({ save_campaign_params: false })
    })

    it('keeps the first touch and counts the visit, while utm_* only come from the current URL', async () => {
        at('https://app.rerun.build/?utm_source=test')
        const first = await freshClient()
        first.rememberAttribution()
        first.startAnalytics({ token: 't', captureAttribution: true })

        expect(send('$pageview')?.properties).toMatchObject({ utm_source: 'test', ft_source: 'test', visit_number: 1, visit_source: 'other', visit_paid: false, temperature: 'warm' })

        at('https://app.rerun.build/pricing')
        const sameVisit = send('$pageview', { utm_source: 'test' })?.properties
        expect(sameVisit).not.toHaveProperty('utm_source')
        expect(sameVisit).toMatchObject({ ft_source: 'test', visit_number: 1 })

        vi.setSystemTime(new Date('2026-12-17T10:31:00Z'))
        at('https://app.rerun.build/')
        const second = await freshClient()
        second.rememberAttribution()
        second.startAnalytics({ token: 't', captureAttribution: true })

        const secondVisit = send('$pageview')?.properties
        expect(secondVisit).not.toHaveProperty('utm_source')
        expect(secondVisit).toMatchObject({ ft_source: 'test', visit_number: 2, visit_source: 'direct', visit_paid: false, temperature: 'warm' })
    })

    it('calls a first visit from a paid ad cold, and keeps its click id as the first touch', async () => {
        at('https://app.rerun.build/?utm_source=facebook&utm_medium=paid_social&utm_content=hero&fbclid=abc')
        const { rememberAttribution, startAnalytics } = await freshClient()
        rememberAttribution()
        startAnalytics({ token: 't', captureAttribution: true })

        expect(send('$pageview')?.properties).toMatchObject({
            utm_source: 'facebook',
            fbclid: 'abc',
            ft_source: 'facebook',
            ft_medium: 'paid_social',
            ft_content: 'hero',
            ft_click_id: 'abc',
            ft_click_id_param: 'fbclid',
            visit_source: 'meta',
            visit_paid: true,
            visit_number: 1,
            temperature: 'cold',
        })
    })

    it('keeps the same visit across the site and the app while the visitor stays active', async () => {
        const landing = await freshClient()
        landing.startAnalytics({ token: 't' })
        vi.setSystemTime(new Date('2026-12-17T10:20:00Z'))
        send('$pageview')

        vi.setSystemTime(new Date('2026-12-17T10:45:00Z'))
        const app = await freshClient()
        app.startAnalytics({ token: 't' })
        expect(send('$pageview')?.properties).toMatchObject({ visit_number: 1 })
    })

    it('credits nobody with a visit that starts again in a tab that joined one', async () => {
        const landing = await freshClient()
        landing.startAnalytics({ token: 't' })

        vi.setSystemTime(new Date('2026-12-17T10:10:00Z'))
        at('https://app.rerun.build/?utm_source=landing_hero_cta')
        const app = await freshClient()
        app.rememberAttribution()
        app.startAnalytics({ token: 't', captureAttribution: true })
        expect(send('$pageview')?.properties).toMatchObject({ visit_number: 1, visit_source: 'direct' })

        vi.setSystemTime(new Date('2026-12-17T10:42:00Z'))
        expect(send('$pageview')?.properties).toMatchObject({ visit_number: 2, visit_source: 'direct', visit_paid: false })
    })

    it.each([
        ['https://accounts.google.com/', 'direct'],
        ['https://www.google.com/', 'google'],
    ])('reads a visit opened from %s as %s', async (referrer, source) => {
        Object.defineProperty(document, 'referrer', { value: referrer, configurable: true })
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(send('$pageview')?.properties).toMatchObject({ visit_source: source })
        Object.defineProperty(document, 'referrer', { value: '', configurable: true })
    })

    it('reads a visit opened by a button of the landing as direct', async () => {
        at('https://app.rerun.build/?utm_source=landing_hero_cta')
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(send('$pageview')?.properties).toMatchObject({ visit_source: 'direct' })
    })

    it('opens no visit for an event the visitor did not make', async () => {
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })

        vi.setSystemTime(new Date('2026-12-17T10:31:00Z'))
        expect(send('$pageleave')?.properties).not.toHaveProperty('visit_number')
        expect(cookieJson('rr_visit')).toMatchObject({ number: 1 })
        expect(send('$autocapture')?.properties).toMatchObject({ visit_number: 2 })
    })

    it('counts a device PostHog already knew as a return', async () => {
        document.cookie = 'ph_t_posthog=%7B%7D; path=/'
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(send('$pageview')?.properties).toMatchObject({ visit_number: 2 })
    })

    it('reads a first touch cookie written before the new fields', async () => {
        document.cookie = `rr_attribution=${encodeURIComponent(JSON.stringify({ utm_source: 'old', referrer_domain: 'news.ycombinator.com' }))}; path=/`
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(send('$pageview')?.properties).toMatchObject({ ft_source: 'old', ft_referrer_domain: 'news.ycombinator.com' })
    })

    it('writes nothing after a refusal, and forgets the visits when consent is withdrawn', async () => {
        const refused = await freshClient()
        refused.rememberAttribution()
        refused.startSessionReplay({ token: 't' })
        expect(cookieJson('rr_visit')).toBeUndefined()

        const accepted = await freshClient()
        accepted.startAnalytics({})
        expect(cookieJson('rr_visit')).toMatchObject({ number: 1 })
        accepted.stopAnalytics()
        expect(cookieJson('rr_visit')).toBeUndefined()
    })
})
