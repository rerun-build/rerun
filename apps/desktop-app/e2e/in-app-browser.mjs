// Rerun's own browser (RER-597, RER-1163): a link opens in the system's browser by default, in a
// floating window of the app once **Open links** says In Rerun, with the page laid over the window's
// box by the shell:
//   pnpm verify:desktop --onboarded --scenario apps/desktop-app/e2e/in-app-browser.mjs

import { existsSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

function check(condition, message) {
    if (!condition) throw new Error(`Check failed: ${message}`)
    console.log(`[e2e] ok: ${message}`)
}

async function waitUntil(read, predicate, message, timeoutMs = 20_000) {
    const deadline = Date.now() + timeoutMs
    let value
    while (Date.now() < deadline) {
        value = await read()
        if (predicate(value)) return value
        await new Promise((done) => setTimeout(done, 250))
    }
    throw new Error(`Timed out: ${message} (last value: ${JSON.stringify(value)})`)
}

const PAGE = 'https://example.com/'

// A link as the chat renders one: an anchor that opens a new tab.
const clickLink = (page, href) =>
    page.evaluate((url) => {
        const link = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: 'link' })
        document.body.append(link)
        link.click()
        link.remove()
    }, href)

// The page of Rerun's browser, as the main process holds it: any view of the main window that shows
// neither the app nor one of the shell's own pages.
const browserView = (app, base) =>
    app.evaluate(({ BrowserWindow }, origin) => {
        const window = BrowserWindow.getAllWindows().sort((a, b) => a.id - b.id)[0]
        const view = window.contentView.children.find((child) => child.webContents && !child.webContents.getURL().startsWith(origin) && !child.webContents.getURL().startsWith('rerun-shell:'))
        if (!view) return null
        return { url: view.webContents.getURL(), bounds: view.getBounds(), visible: view.getVisible(), canGoBack: view.webContents.navigationHistory.canGoBack() }
    }, base)

// A link the page follows in place, as a mail link or a link without a target does.
const followLink = (page, href) =>
    page.evaluate((url) => {
        const link = Object.assign(document.createElement('a'), { href: url, textContent: 'link' })
        document.body.append(link)
        link.click()
        link.remove()
    }, href)

const dialogOpen = (page) => page.locator('[role="dialog"]').isVisible().catch(() => false)

// The floating window that holds the shell's page. A link followed in place leaves Playwright
// waiting on a navigation the shell cancelled, so the window is read and clicked from inside the page.
const windowOpen = (page) => page.locator('[data-browser-window="shell"] section').isVisible().catch(() => false)
const windowShows = (page, text) =>
    page.evaluate((wanted) => [...document.querySelectorAll('[data-browser-window="shell"] section span')].some((span) => span.textContent === wanted && span.getClientRects().length > 0), text)
const windowButton = (page, label) =>
    page.evaluate((name) => {
        const button = document.querySelector(`[data-browser-window="shell"] section button[aria-label="${name}"]`)
        return button ? { enabled: !button.disabled } : null
    }, label)
const clickInWindow = (page, label) =>
    page.evaluate((name) => document.querySelector(`[data-browser-window="shell"] section button[aria-label="${name}"]`).click(), label)

// Playwright sees the app's page only: the shell's capture of the browser is laid where the view
// sits, for the screenshot of the step, then taken away.
async function stepWithPage(app, page, base, step, name) {
    const image = await app.evaluate(async ({ BrowserWindow }, origin) => {
        const window = BrowserWindow.getAllWindows().sort((a, b) => a.id - b.id)[0]
        const view = window.contentView.children.find((child) => child.webContents && !child.webContents.getURL().startsWith(origin) && !child.webContents.getURL().startsWith('rerun-shell:'))
        if (!view) return null
        const capture = await view.webContents.capturePage()
        const zoom = window.webContents.getZoomFactor()
        const bounds = view.getBounds()
        return { data: capture.toDataURL(), x: bounds.x / zoom, y: bounds.y / zoom, width: bounds.width / zoom, height: bounds.height / zoom }
    }, base)
    if (image) {
        await page.evaluate((shot) => {
            const img = Object.assign(document.createElement('img'), { src: shot.data, id: '__browser-capture' })
            Object.assign(img.style, { position: 'fixed', left: `${shot.x}px`, top: `${shot.y}px`, width: `${shot.width}px`, height: `${shot.height}px`, zIndex: '2147483647', pointerEvents: 'none' })
            document.body.append(img)
        }, image)
        await page.waitForTimeout(200)
    }
    await step(name)
    await page.evaluate(() => document.getElementById('__browser-capture')?.remove())
}

export default async function inAppBrowserScenario({ app, page, step, base, shell }) {
    await shell.resize(1440, 900)
    await shell.setSystemTheme('light')
    await page.goto(base)
    await page.evaluate(() => localStorage.setItem('theme', 'light'))
    await page.reload()
    await page.waitForSelector('[data-foreman-split]', { timeout: 60_000 })
    await app.evaluate(({ shell: electronShell }) => {
        globalThis.__opened = []
        electronShell.openExternal = async (url) => void globalThis.__opened.push(url)
    })
    const opened = () => app.evaluate(() => globalThis.__opened)

    // 1. By default a link leaves for the system's browser, as before.
    check((await page.evaluate(() => window.rerunShell.settings.get()))?.linkTarget === 'browser', 'links open in the browser by default')
    await clickLink(page, PAGE)
    await waitUntil(opened, (list) => list.includes(PAGE), 'a link opens in the system browser by default')
    check(!(await windowOpen(page)) && !(await browserView(app, base)), 'and no browser opens in Rerun')

    // 2. The setting, in Preferences of the account, under Desktop app: the workspace menu is the
    // first menu of the sidebar.
    await page.locator('button[aria-haspopup="menu"]').first().click()
    // The account is the person's own row, right above Sign out.
    await page.getByRole('menuitem', { name: 'Sign out', exact: true }).locator('xpath=preceding-sibling::*[@role="menuitem"][1]').click()
    const account = page.locator('[role="dialog"]')
    await account.getByText('Preferences', { exact: true }).first().click()
    await account.getByText('Open links', { exact: true }).waitFor({ timeout: 15_000 })
    await step('setting, In your browser by default')
    await account.getByRole('radio', { name: 'In Rerun', exact: true }).click()
    await waitUntil(() => page.evaluate(() => window.rerunShell.settings.get()), (settings) => settings.linkTarget === 'app', 'In Rerun is kept')
    await step('setting, In Rerun')
    await page.keyboard.press('Escape')
    await waitUntil(() => dialogOpen(page), (open) => !open, 'the account dialog closes')

    // 3. A mail link followed in place leaves the page where it is, and it still hosts the browser.
    await followLink(page, 'mailto:in-place@example.com')
    await waitUntil(opened, (list) => list.includes('mailto:in-place@example.com'), 'a mail link followed in place opens in the system')
    check(!(await windowOpen(page)), 'and opens no browser in Rerun')

    // The same link opens in Rerun's browser, the page laid over the window's box.
    await clickLink(page, PAGE)
    await waitUntil(() => windowOpen(page), Boolean, 'the browser window opens')
    await waitUntil(() => browserView(app, base), (value) => value?.visible && value.url.startsWith(PAGE), 'the page shows in Rerun')
    check(!(await opened()).filter((url) => url === PAGE).slice(1).length, 'the link did not also leave for the browser')
    await waitUntil(() => windowShows(page, 'example.com'), Boolean, 'the window shows the address')
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const view = await browserView(app, base)
    const box = await page.evaluate(() => {
        const rect = document.querySelector('[data-browser-window="shell"] section > div.relative').getBoundingClientRect()
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    })
    const near = (a, b) => Math.abs(a - b) <= 2
    check(near(view.bounds.x, box.x) && near(view.bounds.y, box.y) && near(view.bounds.width, box.width) && near(view.bounds.height, box.height), `the page covers the window's box exactly (${JSON.stringify(view.bounds)} vs ${JSON.stringify(box)})`)
    await stepWithPage(app, page, base, step, 'in-app browser, light, 1440')

    // 4. History: a link inside the page, then Back.
    await app.evaluate(({ BrowserWindow }, origin) => {
        const window = BrowserWindow.getAllWindows().sort((a, b) => a.id - b.id)[0]
        const view = window.contentView.children.find((child) => child.webContents && !child.webContents.getURL().startsWith(origin) && !child.webContents.getURL().startsWith('rerun-shell:'))
        const loaded = view.webContents.isLoading() ? new Promise((resolve) => view.webContents.once('did-stop-loading', resolve)) : Promise.resolve()
        return loaded.then(() => new Promise((resolve) => setTimeout(resolve, 1000))).then(() => view.webContents.executeJavaScript(`location.href = 'https://www.iana.org/help/example-domains'`, true).catch(() => {}))
    }, base)
    await waitUntil(() => browserView(app, base), (value) => value?.url.includes('iana.org') && value.canGoBack, 'a link inside the page stays in Rerun')
    await waitUntil(() => windowShows(page, 'iana.org'), Boolean, 'the window shows the new address')
    await waitUntil(() => windowButton(page, 'Back'), (button) => button?.enabled, 'Back is enabled after a link')
    await clickInWindow(page, 'Back')
    await waitUntil(() => browserView(app, base), (value) => value?.url.startsWith(PAGE), 'Back returns to the first page')

    // 5. Escape in the page (it has the keys) closes the browser.
    await app.evaluate(({ BrowserWindow }, origin) => {
        const window = BrowserWindow.getAllWindows().sort((a, b) => a.id - b.id)[0]
        const view = window.contentView.children.find((child) => child.webContents && !child.webContents.getURL().startsWith(origin) && !child.webContents.getURL().startsWith('rerun-shell:'))
        view.webContents.focus()
        view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    }, base)
    await waitUntil(() => windowOpen(page), (open) => !open, 'Escape in the page closes the window')
    await waitUntil(() => browserView(app, base), (value) => value === null, 'and the page goes')
    await step('closed, back on the app')

    // 6. Open in browser hands the page over and closes.
    await clickLink(page, PAGE)
    await waitUntil(() => browserView(app, base), (value) => value?.visible, 'the browser opens again')
    const before = (await opened()).length
    await clickInWindow(page, 'Open in browser')
    await waitUntil(opened, (list) => list.length === before + 1 && list.at(-1).startsWith(PAGE), 'Open in browser opens the page in the system browser')
    await waitUntil(() => windowOpen(page), (open) => !open, 'and closes the window')

    // 7. Sign-ins and mail keep the system's browser, whatever the setting.
    await page.evaluate(() => window.rerunShell.links.openExternal('https://accounts.google.com/o/oauth2/auth?client_id=e2e'))
    await waitUntil(opened, (list) => list.includes('https://accounts.google.com/o/oauth2/auth?client_id=e2e'), 'a service sign-in still opens in the system browser')
    await clickLink(page, 'mailto:hey@example.com')
    await waitUntil(opened, (list) => list.includes('mailto:hey@example.com'), 'mail opens in the system')
    check(!(await windowOpen(page)), 'and opens no browser in Rerun')

    // 8. The cross closes it; a narrow window and the dark theme.
    await clickLink(page, PAGE)
    await waitUntil(() => browserView(app, base), (value) => value?.visible, 'the browser opens a third time')
    await clickInWindow(page, 'Close')
    await waitUntil(() => browserView(app, base), (value) => value === null, 'the cross closes the page')

    // 9. A link that is a file: it lands in Downloads, the browser goes, the window stays.
    const server = createServer((_request, response) => {
        response.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="rer-597-e2e.csv"' })
        response.end('a,b\n1,2\n')
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const downloads = await app.evaluate(({ app: electronApp }) => electronApp.getPath('downloads'))
    const file = join(downloads, 'rer-597-e2e.csv')
    rmSync(file, { force: true })
    await clickLink(page, `http://127.0.0.1:${server.address().port}/export.csv`)
    await waitUntil(() => existsSync(file) && statSync(file).size > 0, Boolean, 'the file lands in Downloads')
    await waitUntil(() => windowOpen(page), (open) => !open, 'the browser closes, with no page to show')
    check((await browserView(app, base)) === null, 'and its page goes')
    check(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((window) => !window.isDestroyed() && window.isVisible())), 'the window stays')
    rmSync(file, { force: true })
    server.close()

    // 10. A link followed in place, after all that, still opens in Rerun.
    await followLink(page, PAGE)
    await waitUntil(() => browserView(app, base), (value) => value?.visible && value.url.startsWith(PAGE), 'a link followed in place opens in Rerun')
    await clickInWindow(page, 'Close')
    await waitUntil(() => browserView(app, base), (value) => value === null, 'and closes')

    await shell.setSystemTheme('dark')
    await page.evaluate(() => localStorage.setItem('theme', 'dark'))
    await page.reload()
    await page.waitForSelector('[data-foreman-split]', { timeout: 60_000 })
    await clickLink(page, PAGE)
    await waitUntil(() => browserView(app, base), (value) => value?.visible, 'the browser opens after a reload')
    await page.waitForTimeout(800)
    await stepWithPage(app, page, base, step, 'in-app browser, dark, 1440')

    await shell.resize(820, 640)
    await page.waitForTimeout(800)
    const narrow = await browserView(app, base)
    check(narrow.bounds.width <= 820, 'the page follows a smaller window')
    await stepWithPage(app, page, base, step, 'in-app browser, dark, 820')

    await shell.resize(400, 760)
    await page.waitForTimeout(1000)
    await stepWithPage(app, page, base, step, 'in-app browser, dark, 400')
    await clickInWindow(page, 'Close')
    await waitUntil(() => browserView(app, base), (value) => value === null, 'the cross closes it on a narrow window')

    await page.evaluate(() => window.rerunShell.settings.set({ linkTarget: 'browser' }))
    await shell.setSystemTheme('light')
    await page.evaluate(() => localStorage.setItem('theme', 'light'))
}
