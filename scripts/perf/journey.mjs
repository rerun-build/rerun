// The scripted gestures of the lab INP: what someone does in their first minute on the board. Each one
// is read through the Event Timing API (the same entries the field INP comes from); a gesture whose
// control is not on the page is reported as skipped rather than failing the bench.

import { log } from '../verify/shared.mjs'
import { percentile } from './stats.mjs'

const PASSES = 3
const SETTLE_AFTER_GESTURE_MS = 600

const GESTURES = [
    {
        name: 'type 40 characters in the composer',
        run: async (page) => {
            const composer = page.locator('textarea:visible').first()
            await composer.click({ timeout: 5000 })
            await composer.pressSequentially('Can you summarise what the team did today', { delay: 25 })
            await composer.fill('')
        },
    },
    {
        name: 'open the Chief of Staff history',
        run: async (page) => {
            await page.getByRole('button', { name: /history|conversations|threads/i }).first().click({ timeout: 5000 })
            await page.keyboard.press('Escape')
        },
    },
    {
        name: 'open the inbox',
        run: async (page) => {
            await page.getByRole('button', { name: /inbox|notifications/i }).first().click({ timeout: 5000 })
            await page.keyboard.press('Escape')
        },
    },
    {
        name: 'open the workspace menu',
        run: async (page) => {
            await page.locator('button[aria-haspopup="menu"]:visible').first().click({ timeout: 5000 })
            await page.keyboard.press('Escape')
        },
    },
    {
        name: 'pan the board',
        run: async (page) => {
            const { width, height } = page.viewportSize()
            await page.mouse.move(width * 0.35, height * 0.6)
            await page.mouse.down()
            for (let step = 1; step <= 10; step++) await page.mouse.move(width * 0.35 + step * 12, height * 0.6 + step * 6)
            await page.mouse.up()
        },
    },
    {
        name: 'open the settings',
        run: async (page) => {
            await page.locator('button[aria-haspopup="menu"]:visible').first().click({ timeout: 5000 })
            await page.getByRole('menuitem', { name: /^settings$/i }).first().click({ timeout: 5000 })
            await page.waitForTimeout(300)
            await page.keyboard.press('Escape')
        },
    },
]

function readEvents(page) {
    return page.evaluate(() => (window.__perf?.events ?? []).slice(), undefined, undefined, false)
}

async function runPass(browser, { storageState, base, installObservers }) {
    const context = await browser.newContext({ storageState })
    await context.addInitScript(installObservers)
    const page = await context.newPage()
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(`${base}/`, { waitUntil: 'load', timeout: 120_000 })
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {})
    const results = []
    for (const gesture of GESTURES) {
        const before = (await readEvents(page)).length
        let status = 'ok'
        try {
            await gesture.run(page)
        } catch (error) {
            status = `skipped: ${String(error?.message ?? error).split('\n')[0].slice(0, 120)}`
        }
        await page.waitForTimeout(SETTLE_AFTER_GESTURE_MS)
        const entries = (await readEvents(page)).slice(before)
        results.push({ name: gesture.name, status, worstMs: entries.length ? Math.max(...entries.map((entry) => entry.duration)) : null, interactions: new Set(entries.map((entry) => entry.interactionId)).size })
    }
    await context.close()
    return results
}

export async function runJourney(browser, setup) {
    const passes = []
    for (let pass = 0; pass < PASSES; pass++) {
        passes.push(await runPass(browser, setup))
        log(`journey pass ${pass + 1}: ${passes.at(-1).map((gesture) => `${gesture.name} ${gesture.worstMs ?? '–'}`).join(' · ')}`)
    }
    const gestures = GESTURES.map(({ name }, index) => {
        const runs = passes.map((pass) => pass[index])
        return { name, worstMs: percentile(runs.map((run) => run.worstMs), 50), status: runs.every((run) => run.status === 'ok') ? 'ok' : runs.find((run) => run.status !== 'ok').status }
    })
    const worstPerPass = passes.map((pass) => Math.max(0, ...pass.map((gesture) => gesture.worstMs ?? 0)))
    return { passes, gestures, inpMs: percentile(worstPerPass, 50) }
}
