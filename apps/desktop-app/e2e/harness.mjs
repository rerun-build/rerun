// What the scenarios of this folder share: a check that stops the run, a wait that says what it last read,
// and the way to the desktop app's settings.

export function check(condition, message) {
    if (!condition) throw new Error(`Check failed: ${message}`)
    console.log(`[e2e] ok: ${message}`)
}

// Each scenario sets its own patience: `const waitUntil = waitUpTo(30_000)`.
export const waitUpTo =
    (defaultTimeoutMs) =>
    async (read, predicate, message, timeoutMs = defaultTimeoutMs) => {
        const deadline = Date.now() + timeoutMs
        let value
        while (Date.now() < deadline) {
            value = await read()
            if (predicate(value)) return value
            await new Promise((done) => setTimeout(done, 250))
        }
        throw new Error(`Timed out: ${message} (last value: ${JSON.stringify(value)})`)
    }

// The button of the workspace menu carries the workspace's name: the test account's own, or the demo's
// once a scenario has seeded it on the same database.
export const WORKSPACE_MENU = /workspace|Acme Studio/i

// The desktop app's settings have a page of their own in the account, shown in the app only.
export async function openDesktopSettings(page, base) {
    await page.goto(`${base}/?settings=desktop_app`)
    await page.locator('#desktop-open-at-login').waitFor({ timeout: 60_000 })
}
