#!/usr/bin/env node
// A load test of the hub's hot routes: how the latency holds as the connections pile up.
//
//   pnpm perf:load                                   the hub of this workspace on CONDUCTOR_PORT, signed in
//   pnpm perf:load --base https://test-2.rerun.build --cookie "$(cat .context/perf/test-2.cookie)"
//   pnpm perf:load --connections 10,50 --seconds 15 --routes /api/agents/health
//
// Against the local stack it signs in as the throwaway account of `pnpm verify:ui`. Against a test
// slot it needs the `Cookie` header of a signed-in browser of that slot. Never production: the base is
// refused when it is app.rerun.build.
//
// For each route and each level of concurrency: requests per second, p50, p95, p99, errors. With a
// local hub, the CPU of its process is sampled too. Report in `.context/perf/<date>-load/`.

import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PORT, REPO_ROOT, assertLocalProfile, chromium, fail, listeningPid, localStack, log, signIn, testAccount } from '../verify/shared.mjs'
import { percentile } from './stats.mjs'

const DEFAULT_ROUTES = ['/', '/api/agents/health', '/api/version', '/api/v1/me']
const PRODUCTION_HOSTS = /(^|\.)app\.rerun\.build$/

function parseArgs(argv) {
    const options = { base: `http://localhost:${PORT}`, cookie: null, connections: [10, 50, 100], seconds: 20, routes: DEFAULT_ROUTES }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]
        if (arg === '--base') options.base = argv[++i].replace(/\/$/, '')
        else if (arg === '--cookie') options.cookie = argv[++i]
        else if (arg === '--connections') options.connections = argv[++i].split(',').map(Number)
        else if (arg === '--seconds') options.seconds = Number(argv[++i])
        else if (arg === '--routes') options.routes = argv[++i].split(',')
        else fail(`Unknown argument: ${arg}`)
    }
    if (PRODUCTION_HOSTS.test(new URL(options.base).hostname)) fail('The load test never runs against production.')
    return options
}

async function localCookie(base) {
    const stack = localStack()
    assertLocalProfile(stack)
    const browser = await chromium.launch({ headless: true, args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] })
    try {
        const context = await browser.newContext()
        await signIn(context, base, await testAccount(stack, {}))
        return (await context.cookies(base)).map((cookie) => `${cookie.name}=${cookie.value}`).join('; ')
    } finally {
        await browser.close()
    }
}

function cpuOf(pid) {
    try {
        return Number(execFileSync('ps', ['-o', '%cpu=', '-p', pid], { encoding: 'utf8' }).trim())
    } catch {
        return null
    }
}

async function hammer(url, headers, connections, seconds) {
    const latencies = []
    let errors = 0
    const statuses = {}
    const deadline = Date.now() + seconds * 1000
    const worker = async () => {
        while (Date.now() < deadline) {
            const startedAt = performance.now()
            try {
                const response = await fetch(url, { headers, redirect: 'manual' })
                await response.arrayBuffer()
                statuses[response.status] = (statuses[response.status] ?? 0) + 1
                if (response.status >= 500) errors++
                latencies.push(performance.now() - startedAt)
            } catch {
                errors++
            }
        }
    }
    const startedAt = Date.now()
    await Promise.all(Array.from({ length: connections }, worker))
    const elapsed = (Date.now() - startedAt) / 1000
    const round = (value) => (value === null ? null : Math.round(value))
    return { requests: latencies.length, rps: Math.round((latencies.length / elapsed) * 10) / 10, p50: round(percentile(latencies, 50)), p95: round(percentile(latencies, 95)), p99: round(percentile(latencies, 99)), errors, statuses }
}

const options = parseArgs(process.argv.slice(2))
const local = options.base === `http://localhost:${PORT}`
const cookie = options.cookie ?? (local ? await localCookie(options.base) : fail('--cookie is needed for a hub that is not the local one.'))
const pid = local ? listeningPid(PORT) : null
const headers = { cookie, accept: 'text/html,application/json', 'sec-fetch-dest': 'empty' }
const results = []
for (const route of options.routes) {
    for (const connections of options.connections) {
        const samples = []
        const sampler = pid ? setInterval(() => samples.push(cpuOf(pid)), 1000) : null
        const routeHeaders = route === '/' ? { ...headers, 'sec-fetch-dest': 'document' } : headers
        const result = await hammer(`${options.base}${route}`, routeHeaders, connections, options.seconds)
        if (sampler) clearInterval(sampler)
        const cpu = samples.filter((value) => value !== null)
        results.push({ route, connections, ...result, cpuPercent: cpu.length ? Math.round(percentile(cpu, 50)) : null })
        log(`${route} ×${connections}: ${result.rps} req/s · p50 ${result.p50} · p95 ${result.p95} · p99 ${result.p99} ms · ${result.errors} errors${cpu.length ? ` · CPU ${Math.round(percentile(cpu, 50))} %` : ''}`)
    }
}

const outDir = join(REPO_ROOT, '.context/perf', `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}-load`)
mkdirSync(outDir, { recursive: true })
const table = ['| Route | Connections | req/s | p50 | p95 | p99 | Errors | CPU % |', '|---|---|---|---|---|---|---|---|', ...results.map((r) => `| ${r.route} | ${r.connections} | ${r.rps} | ${r.p50} | ${r.p95} | ${r.p99} | ${r.errors} | ${r.cpuPercent ?? '–'} |`)]
writeFileSync(join(outDir, 'load.json'), JSON.stringify({ base: options.base, at: new Date().toISOString(), results }, null, 2))
writeFileSync(join(outDir, 'load.md'), `# Load: ${options.base}\n\n${table.join('\n')}\n`)
log(`Report: ${join(outDir, 'load.md')}`)
