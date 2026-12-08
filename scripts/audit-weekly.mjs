#!/usr/bin/env node
// `pnpm audit:weekly`: unused files and exports (knip), copies of 20 lines or more (jscpd), the lint problems
// per rule, the size of the frozen lists of the repository's rules, and the dependencies behind their latest
// version, written to `.context/audit/weekly-<date>.md` with the difference from the previous weekly report.
// Only the outdated check needs the network, and a tool that fails only fails its own section. It never fails
// on what it finds: it is read by a person or by the agent that turns it into clean-up pull requests.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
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
import { cloudUsage, eslintReport, jscpdReport, knipReport, MINUTE, ROOT, run, UI_APP } from './audit-weekly/tools.mjs'

const OUT_DIR = path.join(ROOT, '.context', 'audit')
const LINT_RUNS = {
    [UI_APP]: UI_APP,
    'engine, packages, desktop app': 'root',
}

const scratch = mkdtempSync(path.join(tmpdir(), 'audit-weekly-'))

const knip = () => summarizeKnip(knipReport(), cloudUsage())

const jscpd = () => summarizeJscpd(jscpdReport(scratch), ROOT)

function eslint() {
    const resultsByPackage = {}
    for (const [scope, config] of Object.entries(LINT_RUNS)) resultsByPackage[scope] = eslintReport(scratch, config, ['.'])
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
