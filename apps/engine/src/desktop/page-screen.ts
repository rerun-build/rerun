import type { BrowserContext, Page } from 'patchright'
import type { PageStepsResult } from '@rerun/contracts'
import { withKeyedLock } from '../lib/lock.js'
import { originOf, outsideAllowedSites, withoutHash } from '../tools/builtin/browser.js'
import { assertOpenableUrl } from '../tools/url.js'
import { errorLine, letRender, openUrl, shownPage, type PageStep, type Stop } from './page-steps.js'
import { HUMAN_DRIVING, RUN_OVER, SCREEN_TAKEN, handsFree, holdUntilOver, takeScreen } from './screen-turn.js'
import { holdDesktop } from './session.js'
import { holdBrowser, joinableBrowser } from './takeover.js'

const NO_WINDOW = 'No page is open on your screen: give the url of the page to browser_read_fields.'

// `url`: the page to show first. `opensWindow`: the steps open their own page, so none has to be shown yet.
type ScreenVisit = { signal?: AbortSignal; url?: string; opensWindow?: boolean }

export type PageScreen = {
    use: <T>(visit: ScreenVisit, act: (context: BrowserContext) => Promise<T>) => Promise<T | PageStepsResult>
    stopBefore: (signal: AbortSignal | undefined) => (page: Page, step: PageStep) => Promise<Stop | null>
    release: () => void
}

export const refused = (reason: string, cause?: Stop['cause']): PageStepsResult => ({ status: 'refused', steps: [], reason, ...(cause ? { cause } : {}) })

// A tab already on the site is reused rather than doubled.
export async function tabFor(context: BrowserContext, url: string): Promise<Page> {
    const front = await shownPage(context)
    const page = context.pages().findLast(tab => originOf(tab.url()) === originOf(url)) ?? (front.url() === 'about:blank' ? front : await context.newPage())
    await page.bringToFront()
    return page
}

// The screen and the browser of a coworker, for whoever acts on its pages by the names of their fields: a run
// of the coworker, a task a person starts, a routine. `owner` keeps the screen until it lets go.
export function pageScreen(id: string, allowedSites: readonly string[], owner: object): PageScreen {
    const releases: Array<() => void> = []
    let released = false
    let holdsWindow = false

    const holdUntilRelease = holdUntilOver(releases, () => released)

    const openWindow = async (): Promise<BrowserContext | null> => {
        if (!holdsWindow || !joinableBrowser(id)) {
            holdUntilRelease(await holdBrowser(id))
            holdsWindow = true
        }
        return joinableBrowser(id)
    }

    // A page already shown is left as it stands.
    const show = async (context: BrowserContext, url: string): Promise<Page> => {
        const page = await tabFor(context, url)
        if (withoutHash(page.url()) !== withoutHash(url)) await openUrl(page, url)
        await letRender(page)
        return page
    }

    return {
        use: async ({ signal, url, opensWindow = false }, act) => {
            const outside = url ? outsideAllowedSites(allowedSites, url) : null
            if (outside) return refused(outside, 'otherSite')
            if (!url && !opensWindow && !joinableBrowser(id)) return refused(NO_WINDOW)
            try {
                if (url) await assertOpenableUrl(url)
                if (!(await handsFree(id, signal))) return refused(HUMAN_DRIVING, 'driving')
                if (!(await takeScreen(id, owner, { signal, isOver: () => released, onTaken: free => holdUntilRelease(holdDesktop(id), free) }))) return released ? refused(RUN_OVER) : refused(SCREEN_TAKEN, 'busy')
                return await withKeyedLock(`computer:${id}`, async () => {
                    const context = await openWindow()
                    if (released) return refused(RUN_OVER)
                    if (!context) return refused(NO_WINDOW)
                    if (opensWindow) return await act(context)
                    const landed = (url ? await show(context, url) : await shownPage(context)).url()
                    const landedOutside = outsideAllowedSites(allowedSites, landed)
                    return landedOutside ? refused(landedOutside, 'otherSite') : await act(context)
                })
            } catch (err) {
                if (signal?.aborted) throw err
                return refused(errorLine(err))
            }
        },
        stopBefore: signal => async (page, step) => {
            signal?.throwIfAborted()
            if (released) return { reason: RUN_OVER, cause: 'busy' }
            if (!(await handsFree(id, signal))) return { reason: HUMAN_DRIVING, cause: 'driving' }
            const outside = outsideAllowedSites(allowedSites, step.kind === 'open' ? step.url : page.url())
            return outside ? { reason: outside, cause: 'otherSite' } : null
        },
        release: () => {
            released = true
            for (const release of releases.splice(0)) release()
        },
    }
}
