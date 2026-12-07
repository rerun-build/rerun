#!/usr/bin/env node
// `pnpm audit:weekly`: unused files and exports (knip), copies of 20 lines or more (jscpd), the lint problems
// per rule, the size of the frozen lists of the repository's rules, and the dependencies behind their latest
// version, written to `.context/audit/weekly-<date>.md` with the difference from the previous weekly report.
// Only the outdated check needs the network, and a tool that fails only fails its own section. It never fails
// on what it finds: it is read by a person or by the agent that turns it into clean-up pull requests.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
    cloudUsageOf,
    diffMetrics,
    parseMetrics,
    parseOutdated,
    previousReportName,
    renderReport,
    reportName,
    summarizeEslint,
    summarizeFrozen,
    summarizeJscpd,
    summarizeKnip,
    summarizeOutdated,
} from './audit-weekly/report.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const OUT_DIR = path.join(ROOT, '.context', 'audit')
const CLOUD_DIR = path.join(ROOT, 'cloud')
// apps/ui lints itself with Next's config, the root config lints the engine, the packages and the desktop app.
const LINT_RUNS = {
    'apps/ui': ['--filter', 'rerun', 'exec', 'eslint', '.'],
    'engine, packages, desktop app': ['exec', 'eslint', '.'],
}
const MINUTE = 60_000
const SOURCE_FILE = /\.(tsx?|mts|mjs|js)$/
const SKIPPED_DIRS = new Set(['node_modules', '.next', 'dist', 'out', '.git', '.turbo'])

const scratch = mkdtempSync(path.join(tmpdir(), 'audit-weekly-'))

function run(command, args, { timeout = 20 * MINUTE, okStatuses = [0] } = {}) {
    const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } })
    if (result.error) throw new Error(`${command} ${args.join(' ')}: ${result.error.message}`)
    if (!okStatuses.includes(result.status)) throw new Error(`${command} ${args.join(' ')} exited with ${result.status}: ${tail(result.stderr || result.stdout)}`)
    return result
}

const tail = text => (text ?? '').trim().split('\n').slice(-5).join(' / ') || 'no output'

function readJson(file, what, { stdout, stderr } = {}) {
    if (!existsSync(file)) throw new Error(`${what} wrote no report: ${tail(stderr || stdout)}`)
    return JSON.parse(readFileSync(file, 'utf8'))
}

function cloudSources(dir, sources = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
            if (!SKIPPED_DIRS.has(entry.name)) cloudSources(path.join(dir, entry.name), sources)
        } else if (SOURCE_FILE.test(entry.name)) {
            sources.push(readFileSync(path.join(dir, entry.name), 'utf8'))
        }
    }
    return sources
}

function knip() {
    const { stdout } = run('pnpm', ['exec', 'knip', '--reporter', 'json', '--no-progress', '--no-exit-code', '--no-config-hints'])
    const json = JSON.parse(stdout.slice(stdout.indexOf('{')))
    return summarizeKnip(json, existsSync(CLOUD_DIR) ? cloudUsageOf(cloudSources(CLOUD_DIR)) : null)
}

function jscpd() {
    const output = path.join(scratch, 'jscpd')
    const result = run('pnpm', ['exec', 'jscpd', '--config', '.jscpd.json', '--reporters', 'json', '--output', output, '--absolute', '--silent'])
    return summarizeJscpd(readJson(path.join(output, 'jscpd-report.json'), 'jscpd', result), ROOT)
}

function eslint() {
    const resultsByPackage = {}
    for (const [index, [scope, args]] of Object.entries(LINT_RUNS).entries()) {
        const output = path.join(scratch, `eslint-${index}.json`)
        // ESLint exits with 1 when it finds an error: that is a finding, not a failure of the tool.
        const result = run('pnpm', [...args, '--format', 'json', '--output-file', output], { okStatuses: [0, 1] })
        resultsByPackage[scope] = readJson(output, `eslint of ${scope}`, result)
    }
    return summarizeEslint(resultsByPackage)
}

async function frozenLists() {
    const { FROZEN } = await import('./lint/repo-rules.mjs')
    return summarizeFrozen(FROZEN)
}

function outdated() {
    // pnpm exits with 1 when something is outdated.
    const { stdout } = run('pnpm', ['outdated', '-r', '--no-table', '--no-color'], { timeout: 5 * MINUTE, okStatuses: [0, 1] })
    const patched = Object.keys(JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).pnpm?.patchedDependencies ?? {})
    return summarizeOutdated(parseOutdated(stdout), patched)
}

async function section(title, collect) {
    process.stdout.write(`audit:weekly: ${title}…\n`)
    try {
        return { title, ...(await collect()) }
    } catch (error) {
        process.stdout.write(`audit:weekly: ${title} failed: ${error.message}\n`)
        return { title, error: error.message, metrics: {} }
    }
}

const now = new Date()
const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-')

const sections = [
    await section('Unused files, exports and dependencies (knip)', knip),
    await section('Copies (jscpd)', jscpd),
    await section('Lint problems per rule (ESLint)', eslint),
    await section('Frozen lists of the repository rules (scripts/lint/repo-rules.mjs)', frozenLists),
    await section('Dependencies behind their latest version (pnpm outdated)', outdated),
]
rmSync(scratch, { recursive: true, force: true })

mkdirSync(OUT_DIR, { recursive: true })
const previousName = previousReportName(readdirSync(OUT_DIR), date)
const previous = previousName ? parseMetrics(readFileSync(path.join(OUT_DIR, previousName), 'utf8')) : null
const metrics = Object.assign({}, ...sections.map(entry => entry.metrics))
const file = path.join(OUT_DIR, reportName(date))
writeFileSync(file, renderReport({ date, previousName, sections, metrics, diff: diffMetrics(previous, metrics) }))
process.stdout.write(`audit:weekly: wrote ${path.relative(ROOT, file)}\n`)
