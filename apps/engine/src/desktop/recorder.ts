import type { BrowserContext, Frame, Page, Request } from 'patchright'
import type { TaughtStep } from '@rerun/contracts'
import { logger } from '../lib/logger.js'
import { isHttpUrl } from '../lib/public-fetch.js'
import { withoutHash } from '../tools/builtin/browser.js'
import { watchGestures, type Gesture, type WatchedWorld } from './gesture-watch.js'
import { createGestureLog } from './gestures.js'
import { inFrame } from './page-kit.js'
import { shownPage } from './page-steps.js'

// `stop` answers once the field the person was still typing in is written down too.
export type Recording = { steps: () => TaughtStep[]; stop: () => Promise<void> }

// Writes down what a person does in the window, tab after tab. `onStep` hears every gesture, for the limit of
// the window to start over while someone is at work in it.
export async function recordGestures(context: BrowserContext, onStep: () => void = () => {}): Promise<Recording> {
    const log = createGestureLog()
    const undo: Array<() => void> = []
    let stopped = false
    let documentCount = 0

    const watch = (frame: Frame): void => {
        if (stopped || !isHttpUrl(frame.url())) return
        const page = ++documentCount
        const told = (gestures: Gesture[]) => {
            if (stopped) return
            for (const gesture of gestures) log.gesture(page, gesture)
            onStep()
        }
        // The frame may be gone or on another page by the time it is reached: the next one is watched in turn.
        inFrame(frame, watchGestures, told).catch(err => logger.debug({ err }, 'a page left before it was watched'))
    }

    // Chromium says what a page asks for (a link, a form, a script, however late) right before it goes there.
    // It says nothing of an address the person types, nor of Back and Reload.
    const follow = async (page: Page, isNew = false): Promise<void> => {
        const asked = new Set<string>()
        let blankPopup = false
        const onRequest = (request: Request) => {
            if (stopped || !request.isNavigationRequest() || request.redirectedFrom() || !isHttpUrl(request.url())) return
            try {
                if (request.frame() !== page.mainFrame()) return
            } catch {
                return
            }
            if (asked.delete(withoutHash(request.url())) || blankPopup) log.sentAway(documentCount)
            else log.opened(request.url())
            blankPopup = false
            onStep()
        }
        page.on('framenavigated', watch)
        page.on('request', onRequest)
        undo.push(() => {
            page.off('framenavigated', watch)
            page.off('request', onRequest)
        })
        for (const frame of page.frames()) watch(frame)
        if (isNew) blankPopup = page.url() === 'about:blank' && (await page.opener()) !== null
        const session = await context.newCDPSession(page)
        session.on('Page.frameRequestedNavigation', ({ url }) => asked.add(withoutHash(url)))
        // Back to a page Chromium kept whole asks the network for nothing.
        session.on('Page.frameNavigated', ({ frame, type }) => {
            if (stopped || type !== 'BackForwardCacheRestore' || frame.parentId || !isHttpUrl(frame.url)) return
            log.opened(frame.url)
            onStep()
        })
        undo.push(() => void session.detach().catch(err => logger.debug({ err }, 'a page left before it was let go')))
        await session.send('Page.enable')
    }
    const followed = (page: Page, isNew?: boolean) => follow(page, isNew).catch(err => logger.debug({ err }, 'a page left before it was followed'))

    const shown = (await shownPage(context)).url()
    if (isHttpUrl(shown)) log.opened(shown)
    const onPage = (page: Page) => void followed(page, true)
    context.on('page', onPage)
    undo.push(() => context.off('page', onPage))
    await Promise.all(context.pages().map(page => followed(page)))

    return {
        steps: log.steps,
        stop: async () => {
            const frames = context.pages().flatMap(page => page.frames())
            await Promise.all(frames.map(frame => inFrame(frame, () => (globalThis as WatchedWorld).rerunWatch?.flush(), null).catch(err => logger.debug({ err }, 'a page left before its last field was read'))))
            stopped = true
            for (const off of undo.splice(0)) off()
        },
    }
}
