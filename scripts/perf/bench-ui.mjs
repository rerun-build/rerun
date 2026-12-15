#!/usr/bin/env node
// Measures how fast the hub of this workspace opens, on a production build, the same way every time, so
// two branches can be compared run for run.
//
//   pnpm perf:bench                                  build, start, 15 cold loads of / per profile
//   pnpm perf:bench --runs 5 --profiles direct       a quick pass while working
//   pnpm perf:bench --no-build                       reuse the last `next build` of apps/ui
//   pnpm perf:bench --journey                        also the scripted gestures, for the lab INP
//   pnpm perf:bench --paths /,/auth --label before   any page, and a name for the report folder
//
// Local stack only, like `pnpm verify:ui`: it signs in as the same throwaway account and seeds it once
// with a heavy workspace (3 Boxes, 30 coworkers, 500 conversations, 40 Chief of Staff threads, 200
// notifications). Never `next dev`: its compile times and its unminified bundles measure nothing real.
//
// Profiles: `direct` (the machine as it is), `far` (150 ms more per round trip and a fast 4G link, a
// visitor in Asia), `slow-cpu` (the CPU slowed 4x, an average laptop under load). Each run of a profile
// is a fresh browser context (cold cache) unless `--warm`.
//
// Report: `.context/perf/<date>-<label>/report.json` and `report.md`, with the median and the 75th
// percentile of every metric. `node scripts/perf/compare.mjs a/report.json b/report.json` puts two
// side by side.

import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
    PORT,
    REPO_ROOT,
    UI_DIR,
    assertLocalProfile,
    assertMigrated,
    chromium,
    cleanServerEnv,
    fail,
    linkTestEngine,
    listeningPid,
    localStack,
    log,
    markOnboarded,
    signIn,
    spawnLogged,
    startEngine,
    testAccount,
    waitFor,
} from '../verify/shared.mjs'
import { seedHeavyWorkspace } from './seed.mjs'
import { runJourney } from './journey.mjs'
import { summarizeRuns, toMarkdown } from './stats.mjs'

const PROFILES = {
    direct: {},
    far: { network: { offline: false, latency: 150, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 } },
    'slow-cpu': { cpu: 4 },
}

function parseArgs(argv) {
    const options = { runs: 15, profiles: ['direct', 'far', 'slow-cpu'], paths: ['/'], build: true, warm: false, journey: false, engine: false, label: null, quietMs: 4000, maxWaitMs: 45_000, bootClickAtMs: 2000 }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--runs') options.runs = Number(argv[++i])
        else if (arg === '--profiles') options.profiles = argv[++i].split(',')
        else if (arg === '--paths') options.paths = argv[++i].split(',')
        else if (arg === '--no-build') options.build = false
        else if (arg === '--warm') options.warm = true
        else if (arg === '--journey') options.journey = true
        else if (arg === '--engine') options.engine = true
        else if (arg === '--label') options.label = argv[++i]
        else fail(`Unknown argument: ${arg}`)
    }
    for (const profile of options.profiles) if (!PROFILES[profile]) fail(`Unknown profile ${profile}: one of ${Object.keys(PROFILES).join(', ')}.`)
    return options
}

// A copy sent to a remote machine has no `.git`: the label then says what was measured.
function gitLabel() {
    const read = (args) => {
        try {
            return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
        } catch {
            return null
        }
    }
    return { branch: read(['rev-parse', '--abbrev-ref', 'HEAD']) ?? process.env.PERF_BRANCH ?? 'unknown', commit: read(['rev-parse', '--short', 'HEAD']) ?? process.env.PERF_COMMIT ?? 'unknown' }
}

async function startProductionHub(options, outDir) {
    if (listeningPid(PORT)) fail(`Port ${PORT} is taken. The bench starts its own production server: stop the one there (often \`next dev\`).`)
    const env = { ...cleanServerEnv(), NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1' }
    if (options.build) {
        log('Building apps/ui for production (next build)…')
        // The typecheck of the build runs out of Node's default heap on this app, as the Dockerfile knows.
        execFileSync('pnpm', ['exec', 'next', 'build'], { cwd: UI_DIR, env: { ...env, NODE_OPTIONS: '--max-old-space-size=8192' }, stdio: ['ignore', 'inherit', 'inherit'] })
    }
    log(`Starting next start on port ${PORT}.`)
    const server = spawnLogged('pnpm', ['exec', 'next', 'start', '-p', String(PORT)], { cwd: UI_DIR, env }, join(outDir, 'hub.log'))
    await waitFor(`http://localhost:${PORT}/api/version`)
    return server
}

// Installed before any script of the page: the observers have to be there when the first paint, the
// first long task and the first interaction happen. Read back in the page's own world.
function installObservers() {
    const perf = { longTasks: [], events: [], lcp: null, fcp: null }
    window.__perf = perf
    const observe = (type, onEntries, extra = {}) => {
        try {
            new PerformanceObserver((list) => onEntries(list.getEntries())).observe({ type, buffered: true, ...extra })
        } catch {}
    }
    observe('longtask', (entries) => entries.forEach((entry) => perf.longTasks.push({ start: entry.startTime, duration: entry.duration })))
    observe('largest-contentful-paint', (entries) => {
        const last = entries.at(-1)
        if (last) perf.lcp = last.startTime
    })
    observe('paint', (entries) => entries.forEach((entry) => entry.name === 'first-contentful-paint' && (perf.fcp = entry.startTime)))
    observe('event', (entries) => entries.forEach((entry) => (entry.interactionId || entry.name.startsWith('key')) && perf.events.push({ name: entry.name, start: entry.startTime, duration: entry.duration, interactionId: entry.interactionId })), { durationThreshold: 16 })
    // Headless Chromium reports a hidden page when nothing has focus: the app pauses its polls then.
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
}

function classify(request, base) {
    const url = new URL(request.url())
    if (request.headers()['next-action']) return { kind: 'action' }
    const rest = url.pathname.match(/\/rest\/v1\/(rpc\/)?([^/?]+)/)
    if (rest) return { kind: 'read', table: `${rest[1] ? 'rpc:' : ''}${rest[2]}` }
    if (url.origin === base && url.pathname.startsWith('/api/')) return { kind: 'api', path: url.pathname }
    return null
}

// Watches what one load asks for. `lastActivityAt` moves with every action, read and API call, which
// is how the load is judged finished: nothing of the app's own for `quietMs`.
function watchTraffic(page, base) {
    const traffic = { actions: 0, actionTimes: [], reads: {}, api: {}, joins: 0, failed: [], lastActivityAt: Date.now(), inFlightActions: 0 }
    const startedAt = Date.now()
    page.on('request', (request) => {
        const kind = classify(request, base)
        if (!kind) return
        traffic.lastActivityAt = Date.now()
        if (kind.kind === 'action') {
            traffic.actions++
            traffic.inFlightActions++
        } else if (kind.kind === 'read' && request.method() === 'GET') traffic.reads[kind.table] = (traffic.reads[kind.table] ?? 0) + 1
        else if (kind.kind === 'api') traffic.api[kind.path] = (traffic.api[kind.path] ?? 0) + 1
    })
    page.on('requestfinished', (request) => {
        if (request.headers()['next-action']) {
            traffic.inFlightActions--
            traffic.actionTimes.push(Date.now() - startedAt)
            traffic.lastActivityAt = Date.now()
        }
    })
    page.on('requestfailed', (request) => {
        if (request.headers()['next-action']) traffic.inFlightActions--
        const reason = request.failure()?.errorText ?? ''
        if (!reason.includes('ERR_ABORTED')) traffic.failed.push(`${request.method()} ${request.url()} ${reason}`)
    })
    page.on('response', (response) => {
        if (response.status() >= 400) traffic.failed.push(`${response.status()} ${response.request().method()} ${response.url()}`)
    })
    page.on('websocket', (socket) => {
        socket.on('framesent', ({ payload }) => {
            if (typeof payload === 'string' && payload.includes('"phx_join"')) traffic.joins++
        })
    })
    return traffic
}

async function waitQuiet(page, traffic, options) {
    const deadline = Date.now() + options.maxWaitMs
    while (Date.now() < deadline) {
        if (traffic.inFlightActions <= 0 && Date.now() - traffic.lastActivityAt >= options.quietMs) return true
        await page.waitForTimeout(250)
    }
    return false
}

// A key pressed while the page is still starting (Shift, which nothing in the app reacts to): how long
// the browser takes to handle it, and how many server actions were still queued in front of anything a
// real click would ask the server for. A click could land on a link and leave the page.
async function bootClick(page, traffic, atMs) {
    await page.waitForTimeout(atMs)
    const pending = traffic.inFlightActions
    await page.keyboard.press('Shift').catch(() => {})
    return { actionsInFlight: Math.max(0, pending) }
}

async function readPage(page) {
    return page.evaluate(
        () => {
            const nav = performance.getEntriesByType('navigation')[0]
            const scripts = performance.getEntriesByType('resource').filter((entry) => entry.initiatorType === 'script' || entry.name.endsWith('.js'))
            const perf = window.__perf ?? { longTasks: [], events: [] }
            const fcp = perf.fcp ?? 0
            const blocking = perf.longTasks.filter((task) => task.start >= fcp).reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0)
            const bootClick = perf.events.filter((event) => event.name === 'keydown' || event.name === 'keyup')
            return {
                ttfbMs: nav ? nav.responseStart : null,
                fcpMs: perf.fcp,
                lcpMs: perf.lcp,
                domContentLoadedMs: nav ? nav.domContentLoadedEventEnd : null,
                loadMs: nav ? nav.loadEventEnd : null,
                htmlBytes: nav ? nav.encodedBodySize : null,
                htmlDecodedBytes: nav ? nav.decodedBodySize : null,
                jsTransferredBytes: scripts.reduce((sum, entry) => sum + (entry.transferSize || entry.encodedBodySize || 0), 0),
                jsDecodedBytes: scripts.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
                jsFiles: scripts.length,
                longTasks: perf.longTasks.length,
                longTasksMs: perf.longTasks.reduce((sum, task) => sum + task.duration, 0),
                totalBlockingMs: blocking,
                bootClickMs: bootClick.length ? Math.max(...bootClick.map((event) => event.duration)) : null,
                domNodes: document.getElementsByTagName('*').length,
            }
        },
        undefined,
        undefined,
        false,
    )
}

async function applyProfile(page, profile) {
    const settings = PROFILES[profile]
    if (!settings.network && !settings.cpu) return
    const cdp = await page.context().newCDPSession(page)
    if (settings.network) {
        await cdp.send('Network.enable')
        await cdp.send('Network.emulateNetworkConditions', settings.network)
    }
    if (settings.cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: settings.cpu })
}

async function measureLoad(context, base, path, profile, options) {
    const page = await context.newPage()
    await page.setViewportSize({ width: 1440, height: 900 })
    await applyProfile(page, profile)
    const traffic = watchTraffic(page, base)
    const navigatedAt = Date.now()
    await page.goto(`${base}${path}`, { waitUntil: 'commit', timeout: 120_000 })
    const click = bootClick(page, traffic, options.bootClickAtMs)
    await page.waitForLoadState('load', { timeout: 120_000 }).catch(() => {})
    const { actionsInFlight } = await click
    const quiet = await waitQuiet(page, traffic, options)
    const metrics = await readPage(page)
    const reads = Object.values(traffic.reads).reduce((sum, count) => sum + count, 0)
    const result = {
        ...metrics,
        finalPath: new URL(page.url()).pathname,
        serverActions: traffic.actions,
        lastActionMs: traffic.actionTimes.length ? Math.max(...traffic.actionTimes) : 0,
        actionsInFlightAtBootClick: actionsInFlight,
        supabaseReads: reads,
        readsByTable: traffic.reads,
        apiCalls: Object.values(traffic.api).reduce((sum, count) => sum + count, 0),
        apiByPath: traffic.api,
        realtimeJoins: traffic.joins,
        failed: traffic.failed,
        settled: quiet,
        wallMs: Date.now() - navigatedAt,
    }
    await page.close()
    return result
}

const options = parseArgs(process.argv.slice(2))
const stack = localStack()
assertLocalProfile(stack)
assertMigrated()

const { branch, commit } = gitLabel()
const label = options.label ?? branch.replace(/[^a-zA-Z0-9-]+/g, '-')
const outDir = join(REPO_ROOT, '.context/perf', `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-${label}`)
mkdirSync(outDir, { recursive: true })
const base = `http://localhost:${PORT}`
const server = await startProductionHub(options, outDir)
const browser = await chromium.launch({ headless: true, args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] })
let engine = null
try {
    const signedIn = await browser.newContext()
    await signedIn.addCookies([{ name: 'rerun-consent', value: `v1:denied:${Date.now()}`, url: base }])
    const account = await testAccount(stack, {})
    await signIn(signedIn, base, account)
    const engineLink = await linkTestEngine(account.admin, account.userId)
    await markOnboarded(account.admin, engineLink.workspaceId)
    await seedHeavyWorkspace(account.admin, { workspaceId: engineLink.workspaceId, userId: account.userId })
    if (options.engine) engine = await startEngine(base, engineLink.apiKey, outDir)
    const storageState = await signedIn.storageState()
    await signedIn.close()

    const runs = []
    for (const profile of options.profiles) {
        for (const path of options.paths) {
            // The sign-in pages are measured as someone signed out sees them: a session is sent on to the board.
            const contextState = path.startsWith('/auth') ? undefined : storageState
            const warmContext = options.warm ? await browser.newContext({ storageState: contextState }) : null
            if (warmContext) {
                await warmContext.addInitScript(installObservers)
                await measureLoad(warmContext, base, path, profile, options)
            }
            for (let run = 0; run < options.runs; run++) {
                const context = warmContext ?? (await browser.newContext({ storageState: contextState }))
                if (!warmContext) await context.addInitScript(installObservers)
                const result = await measureLoad(context, base, path, profile, options)
                if (!warmContext) await context.close()
                runs.push({ profile, path, run, ...result })
                log(`${profile} ${path} #${run + 1}: TTFB ${Math.round(result.ttfbMs)} · LCP ${Math.round(result.lcpMs ?? -1)} · TBT ${Math.round(result.totalBlockingMs)} · actions ${result.serverActions} (last ${result.lastActionMs} ms) · reads ${result.supabaseReads}${result.settled ? '' : ' · NOT SETTLED'}`)
            }
            await warmContext?.close()
        }
    }

    const journey = options.journey ? await runJourney(browser, { storageState, base, installObservers, outDir }) : null
    const report = { label, branch, commit, at: new Date().toISOString(), options, summary: summarizeRuns(runs), journey, runs }
    writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2))
    writeFileSync(join(outDir, 'report.md'), toMarkdown(report))
    log(`Report: ${join(outDir, 'report.md')}`)
} finally {
    await browser.close()
    for (const child of [server, engine]) if (child) process.kill(-child.pid)
}
