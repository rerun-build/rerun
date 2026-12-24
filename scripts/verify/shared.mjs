// What `pnpm verify:ui` and `pnpm verify:desktop` share: the checks that the hub runs on the local
// stack and never on production, the hub itself, the throwaway test account and its engine, and how a
// page is watched and judged settled.

import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, readFileSync, readlinkSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const UI_DIR = join(REPO_ROOT, 'apps/ui')
export const PORT = Number(process.env.CONDUCTOR_PORT ?? 3050)
export const ENGINE_PORT = PORT + 1
export const WORKSPACE_NAME = (process.env.CONDUCTOR_WORKSPACE_NAME || basename(REPO_ROOT)).toLowerCase().replace(/[^a-z0-9-]/g, '-')
export const VIEWPORTS = { 375: { width: 375, height: 812 }, 768: { width: 768, height: 1024 }, 1440: { width: 1440, height: 900 } }
export const SHORT_VIEWPORT = { width: 1440, height: 700 }
const SERVER_READY_TIMEOUT_MS = 180_000
// The first visit of a page is its compilation: 25 seconds on a fast machine, over 3 minutes on a busy one.
const COLD_COMPILE_TIMEOUT_MS = 480_000

const fromEngine = createRequire(join(REPO_ROOT, 'apps/engine/package.json'))
const fromUi = createRequire(join(UI_DIR, 'package.json'))
export const { chromium } = fromEngine('patchright')
const { createClient } = fromUi('@supabase/supabase-js')

// Exit code of a run stopped by the machine (its database, a port, a hub left behind), not by the change:
// the run goes again on another machine, or waits for one, and never counts as checked.
export const ENVIRONMENT_FAILURE = 3

export function fail(message, code = 1) {
    console.error(`\n[verify] ${message}\n`)
    process.exit(code)
}

export function failEnvironment(message) {
    fail(`ENVIRONMENT: ${message}`, ENVIRONMENT_FAILURE)
}

export function log(message) {
    console.log(`[verify] ${message}`)
}

function supabase(args) {
    const run = spawnSync('pnpm', ['exec', 'supabase', ...args], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { ok: run.status === 0, stdout: run.stdout ?? '', output: `${run.stdout ?? ''}${run.stderr ?? ''}`.trim() }
}

const lastLines = (text, count = 15) => text.split('\n').slice(-count).join('\n')

// A remote machine starts the stack itself. On this Mac the Docker is shared by every worktree: the
// stack of this workspace comes from `remote db start`.
export function localStack() {
    let status = supabase(['status', '-o', 'env'])
    if (!status.ok && process.platform === 'linux') {
        log('Starting the local Supabase stack.')
        let started = supabase(['start'])
        if (!started.ok) {
            // A new machine reads its disk for the first time, and a container can miss its health check once.
            log(`\`supabase start\` failed, trying once more:\n${lastLines(started.output)}`)
            supabase(['stop'])
            started = supabase(['start'])
        }
        if (!started.ok) failEnvironment(`\`supabase start\` failed:\n${lastLines(started.output)}`)
        status = supabase(['status', '-o', 'env'])
    }
    if (!status.ok) failEnvironment('The local Supabase stack is not running. Start it with `remote db start` (this Mac) or `pnpm db:start`.')
    const read = (key) => status.stdout.match(new RegExp(`^${key}="?([^"\n]*)"?$`, 'm'))?.[1]
    return { url: read('API_URL'), secretKey: read('SECRET_KEY') ?? read('SERVICE_ROLE_KEY') }
}

// The stack lags behind the branch (a machine started from an older image, a branch rebased on a `dev`
// that brought a migration): a column the hub writes and the stack lacks fails the sign-in itself.
// Answers whether a migration was applied, so a hub started before it is restarted.
export function migrateLocalStack() {
    const up = supabase(['migration', 'up', '--local', '--include-all'])
    if (!up.ok) {
        if (/Remote migration versions not found/i.test(up.output)) {
            failEnvironment('The database of this machine holds migrations this branch does not have: another branch shares it. Run on another machine, never repair nor reset its database.')
        }
        failEnvironment(`Could not apply the migrations of the branch:\n${lastLines(up.output)}`)
    }
    const applied = [...up.output.matchAll(/Applying migration (\S+)/g)].map((match) => match[1])
    if (applied.length === 0) return false
    log(`Applied ${applied.length} migrations the local stack lacked (up to ${applied.at(-1)}).`)
    const reload = supabase(['db', 'query', '--local', "NOTIFY pgrst, 'reload schema'"])
    if (!reload.ok) failEnvironment(`Could not reload the schema cache of PostgREST:\n${lastLines(reload.output)}`)
    return true
}

const SCHEMA_CACHE_ERROR = /PGRST20[0-9]|schema cache/

// What the hub logged when something broke on its side: the cause of a sign-in that never ends.
export function hubErrors(outDir) {
    const path = join(outDir, 'hub.log')
    if (!existsSync(path)) return { text: '\nThe hub was reused from an earlier run: its log is not in this run.', schemaCache: false }
    const lines = readFileSync(path, 'utf8').split('\n')
    const errors = lines.filter((line, index) => /error|PGRST/i.test(line) || SCHEMA_CACHE_ERROR.test(lines[index - 1] ?? ''))
    return { text: errors.length ? `\nhub.log:\n${errors.slice(-12).join('\n')}` : '', schemaCache: errors.some((line) => SCHEMA_CACHE_ERROR.test(line)) }
}

// A workspace the hub could not create is the machine's fault when the database lacks the branch's
// schema, and the change's otherwise.
export function failHub(message, outDir) {
    const hub = hubErrors(outDir)
    if (hub.schemaCache) failEnvironment(`${message} The database lacks a column or a table of the branch.${hub.text}`)
    fail(`${message}${hub.text}`)
}

// The magic link page that never lets go comes from the machine (a stale `next dev`, a database behind
// the branch, a watcher that never settles): a change to the sign-in itself reads hub.log.
export function failSignIn(error, outDir) {
    failEnvironment(`The sign-in did not finish: ${error.message.split('\n')[0]}${hubErrors(outDir).text}`)
}

const readDotenv = () => (existsSync(join(UI_DIR, '.env')) ? readFileSync(join(UI_DIR, '.env'), 'utf8') : '')

// A remote machine starts without a profile. An `.env` that already names a database is never replaced.
function writeLocalProfile() {
    log('No env profile on this machine: writing the local one.')
    const run = spawnSync('pnpm', ['cloud', 'env:local'], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    if (run.status !== 0) failEnvironment(`\`pnpm cloud env:local\` failed:\n${lastLines(`${run.stdout ?? ''}${run.stderr ?? ''}`.trim())}`)
}

export function assertLocalProfile(stack) {
    if (process.platform === 'linux' && !/^NEXT_PUBLIC_SUPABASE_URL=/m.test(readDotenv()) && existsSync(join(REPO_ROOT, 'cloud/package.json'))) writeLocalProfile()
    const dotenv = readDotenv()
    const profile = dotenv.match(/^# >>> rerun env profile: (\S+)/m)?.[1]
    if (profile !== 'local') fail(`apps/ui/.env is on the "${profile ?? 'unknown'}" profile. Run \`pnpm cloud env:local\` first, never test against production.`)
    const configured = dotenv.match(/^NEXT_PUBLIC_SUPABASE_URL=(.*)$/m)?.[1]?.trim()
    if (configured !== stack.url) fail(`apps/ui/.env points at ${configured}, the running stack is ${stack.url}. Run \`pnpm cloud env:local\` again.`)
}

// The Linux devboxes have `ss` and `/proc` but no `lsof`.
const HAS_LSOF = (() => {
    try {
        execFileSync('lsof', ['-v'], { stdio: 'ignore' })
        return true
    } catch (error) {
        return error.code !== 'ENOENT'
    }
})()

export function listeningPid(port) {
    try {
        if (HAS_LSOF) return execFileSync('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], { encoding: 'utf8' }).trim().split('\n')[0] || null
        const listening = execFileSync('ss', ['-ltnpH', `sport = :${port}`], { encoding: 'utf8' })
        return listening.match(/pid=(\d+)/)?.[1] ?? (listening.trim() ? 'unknown' : null)
    } catch {
        return null
    }
}

export function processCwd(pid) {
    if (!HAS_LSOF) {
        try {
            return readlinkSync(`/proc/${pid}/cwd`)
        } catch {
            return ''
        }
    }
    const out = execFileSync('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn'], { encoding: 'utf8' })
    return out.split('\n').find((line) => line.startsWith('n'))?.slice(1) ?? ''
}

// Variables the process environment would hand Next ahead of `.env`: a session that exports
// production's Supabase or Bird keys would otherwise put the local hub back on production.
export function cleanServerEnv() {
    const env = { ...process.env }
    for (const key of Object.keys(env)) if (/SUPABASE|STRIPE|EXPO_PUBLIC/.test(key)) delete env[key]
    env.BIRD_API_KEY = ''
    return env
}

export async function waitFor(url) {
    const deadline = Date.now() + SERVER_READY_TIMEOUT_MS
    while (Date.now() < deadline) {
        try {
            const response = await fetch(url)
            if (response.ok) return
        } catch {}
        await new Promise((done) => setTimeout(done, 1000))
    }
    fail(`${url} did not answer within ${SERVER_READY_TIMEOUT_MS / 1000}s.`)
}

export function spawnLogged(command, args, options, logPath) {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    const logFile = createWriteStream(logPath)
    child.stdout.pipe(logFile)
    child.stderr.pipe(logFile)
    child.on('exit', (code) => code && console.error(`[verify] ${command} ${args.join(' ')} exited with ${code}, see ${logPath}`))
    return child
}

async function stopHub(pid) {
    if (pid === 'unknown') failEnvironment(`The hub on port ${PORT} started before the migrations and its process cannot be found to restart it.`)
    log(`Restarting the hub on port ${PORT}: it started before the migrations.`)
    process.kill(Number(pid), 'SIGTERM')
    const deadline = Date.now() + 15_000
    while (listeningPid(PORT) && Date.now() < deadline) await new Promise((done) => setTimeout(done, 500))
    if (listeningPid(PORT)) failEnvironment(`The hub on port ${PORT} did not stop.`)
}

// `restart`: a migration was just applied, a hub left by an earlier run has the old schema in memory.
// The hub this run starts stops with it, even when the run fails half way, unless `keep`.
export async function ensureServer(base, outDir, { restart = false, keep = false } = {}) {
    const pid = listeningPid(PORT)
    if (pid) {
        const cwd = processCwd(pid)
        if (!cwd.startsWith(REPO_ROOT)) failEnvironment(`Port ${PORT} is served from ${cwd}, another worktree. Stop it or set CONDUCTOR_PORT.`)
        const environ = execFileSync('ps', ['eww', '-o', 'command=', '-p', pid], { encoding: 'utf8' })
        if (/NEXT_PUBLIC_SUPABASE_URL=https:/.test(environ)) fail(`The server on port ${PORT} was started with a remote NEXT_PUBLIC_SUPABASE_URL in its environment. Restart it.`)
        if (!restart) {
            log(`Reusing the hub already running on port ${PORT}.`)
            return null
        }
        await stopHub(pid)
    }
    // A `next dev` cache left by another branch can serve a sign-in page that reloads itself forever.
    rmSync(join(UI_DIR, '.next/dev'), { recursive: true, force: true })
    log(`Starting next dev on port ${PORT}.`)
    const server = spawnLogged('pnpm', ['exec', 'next', 'dev', '-p', String(PORT)], { cwd: UI_DIR, env: cleanServerEnv() }, join(outDir, 'hub.log'))
    if (!keep) process.once('exit', () => stopGroup(server))
    await waitFor(`${base}/api/version`)
    return server
}

export function stopGroup(child) {
    try {
        process.kill(-child.pid)
    } catch {}
}

export async function linkTestEngine(admin, userId, outDir) {
    const { data: user, error } = await admin.from('users').select('workspace_id').eq('id', userId).maybeSingle()
    if (error) fail(`Could not read the test account's workspace: ${error.message}`)
    if (!user?.workspace_id) failHub(`The hub did not create the test account's workspace at sign-in.`, outDir)
    const workspaceId = user.workspace_id
    const apiKey = `verify-${WORKSPACE_NAME}-${workspaceId}`
    const { data: existing } = await admin.from('engine_pool').select('id').eq('claimed_by_workspace_id', workspaceId).maybeSingle()
    const row = { engine_host: `127.0.0.1:${ENGINE_PORT}`, engine_api_key: apiKey, status: 'claimed', claimed_by_workspace_id: workspaceId, provider: 'incus' }
    const write = existing ? admin.from('engine_pool').update(row).eq('id', existing.id) : admin.from('engine_pool').insert(row)
    const { error: writeError } = await write
    if (writeError) fail(`Could not link an engine to workspace ${workspaceId}: ${writeError.message}`)
    return { workspaceId, apiKey }
}

export async function markOnboarded(admin, workspaceId) {
    const { error } = await admin.from('workspaces').update({ onboarded_at: new Date().toISOString() }).eq('id', workspaceId).is('onboarded_at', null)
    if (error) fail(`Could not mark workspace ${workspaceId} onboarded: ${error.message}`)
}

export async function startEngine(base, apiKey, outDir, { dataDir = join(REPO_ROOT, '.context/verify/engine-data'), keep = false } = {}) {
    if (listeningPid(ENGINE_PORT)) failEnvironment(`Port ${ENGINE_PORT} is already taken, the local engine needs it.`)
    log(`Starting the engine on port ${ENGINE_PORT}.`)
    const env = { ...process.env, RERUN_PORT: String(ENGINE_PORT), RERUN_HOST: '127.0.0.1', RERUN_API_KEY: apiKey, RERUN_HUB_BASE_URL: base, RERUN_DATA_DIR: dataDir }
    const engine = spawnLogged('pnpm', ['--filter', 'rerun-engine', 'dev'], { cwd: REPO_ROOT, env }, join(outDir, 'engine.log'))
    if (!keep) process.once('exit', () => stopGroup(engine))
    await waitFor(`http://127.0.0.1:${ENGINE_PORT}/health`)
    return engine
}

export async function testAccount(stack, { fresh, email = `verify-${WORKSPACE_NAME}@rerun.local` }) {
    const admin = createClient(stack.url, stack.secretKey, { auth: { persistSession: false } })
    if (fresh) await deleteTestAccount(admin, email)
    const created = await admin.auth.admin.createUser({ email, email_confirm: true })
    if (created.error && !/already/i.test(created.error.message)) fail(`Could not create ${email}: ${created.error.message}`)
    const link = await admin.auth.admin.generateLink({ type: 'magiclink', email })
    if (link.error) fail(`Could not mint a sign-in link for ${email}: ${link.error.message}`)
    return { admin, email, userId: link.data.user.id, tokenHash: link.data.properties.hashed_token }
}

export async function deleteTestAccount(admin, email) {
    const { data: listed, error: listError } = await admin.auth.admin.listUsers({ perPage: 1000 })
    if (listError) fail(`Could not list the local accounts for --fresh: ${listError.message}`)
    const account = listed.users.find((user) => user.email === email)
    if (!account) return
    const { data: row } = await admin.from('users').select('workspace_id').eq('id', account.id).maybeSingle()
    if (row) await admin.from('engine_pool').delete().eq('claimed_by_workspace_id', row.workspace_id)
    const { error } = await admin.auth.admin.deleteUser(account.id)
    if (error) fail(`Could not delete ${email} for --fresh: ${error.message}`)
    log(`Deleted ${email} and its pool row.`)
}

export async function signIn(context, base, account) {
    const page = await context.newPage()
    await signInPage(page, base, account)
    await page.close()
}

// Spends the account's magic link in a page already open (a browser tab, the desktop app's window).
export async function signInPage(page, base, account) {
    await page.goto(`${base}/auth/confirm?token_hash=${account.tokenHash}&type=magiclink`, { timeout: COLD_COMPILE_TIMEOUT_MS })
    // The confirm page is in the browser's language: the submit button of the form that carries the
    // token, whatever it says. The onboarding layout around it has a form of its own.
    // On a `next dev` still compiling, the page can come up without its form: one reload brings it,
    // and the token is still unspent since only the click spends it.
    const confirm = page.locator('form:has(input[name="token_hash"]) button[type="submit"]')
    try {
        await confirm.click({ timeout: 60_000 })
    } catch {
        await page.reload({ timeout: COLD_COMPILE_TIMEOUT_MS })
        await confirm.click({ timeout: 120_000 })
    }
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'), { timeout: COLD_COMPILE_TIMEOUT_MS })
}

// Records what goes wrong on a page into `report`. Returns what stops the recording.
export function watch(page, report) {
    const onConsole = (message) => {
        if (message.type() === 'error' && !message.text().includes('/_next/hmr')) report.consoleErrors.push(message.text().slice(0, 500))
    }
    const onPageError = (error) => report.pageErrors.push(String(error).slice(0, 500))
    const onResponse = (response) => {
        if (response.status() >= 400) report.failedRequests.push(`${response.status()} ${response.request().method()} ${response.url()}`)
    }
    const onRequestFailed = (request) => {
        const reason = request.failure()?.errorText ?? ''
        if (!reason.includes('ERR_ABORTED')) report.failedRequests.push(`FAILED ${request.method()} ${request.url()} ${reason}`)
    }
    page.on('console', onConsole)
    page.on('pageerror', onPageError)
    page.on('response', onResponse)
    page.on('requestfailed', onRequestFailed)
    return () => {
        page.off('console', onConsole)
        page.off('pageerror', onPageError)
        page.off('response', onResponse)
        page.off('requestfailed', onRequestFailed)
    }
}

export async function timings(page) {
    return page.evaluate(
        () =>
            new Promise((done) => {
                const nav = performance.getEntriesByType('navigation')[0]
                let lcp = null
                new PerformanceObserver((list) => {
                    const last = list.getEntries().at(-1)
                    if (last) lcp = last.startTime
                }).observe({ type: 'largest-contentful-paint', buffered: true })
                setTimeout(
                    () =>
                        done({
                            ttfbMs: nav ? Math.round(nav.responseStart) : null,
                            domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
                            loadMs: nav ? Math.round(nav.loadEventEnd) : null,
                            lcpMs: lcp === null ? null : Math.round(lcp),
                            horizontalOverflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
                        }),
                    100,
                )
            }),
    )
}

export const SETTLE_TIMEOUT_MS = 20_000

// Waits for the network to calm down and for every loading state (a "Loading…" label, a pulsing
// skeleton) to leave the screen. Answers false when one is still there at the deadline: a page stuck
// loading is a finding, not a capture to judge.
export async function settle(page) {
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    const settled = await page
        .waitForFunction(
            () => {
                const visible = (element) => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
                const skeleton = (element) => visible(element) && element.getBoundingClientRect().width > 24
                const pulsing = [...document.querySelectorAll('.animate-pulse, [data-slot="skeleton"]')].some(skeleton)
                const loadingLabel = [...document.querySelectorAll('body *')].some((element) => element.childElementCount === 0 && /^loading/i.test(element.textContent?.trim() ?? '') && visible(element))
                return !pulsing && !loadingLabel
            },
            null,
            { timeout: SETTLE_TIMEOUT_MS, polling: 250 },
        )
        .then(() => true)
        .catch(() => false)
    await page.waitForTimeout(500)
    return settled
}

export function slug(text) {
    return text.replace(/^\//, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'home'
}
