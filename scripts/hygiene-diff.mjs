#!/usr/bin/env node
// `pnpm hygiene:diff [--base origin/dev] [--out file]`: the checks of `pnpm audit:weekly`, kept to what the
// change in this workspace brought in (committed or not, `cloud/` included when it is there): a file it takes
// over the size limit, a copy it writes, an export it leaves without a reader, a lint break on a line it
// wrote, a frozen entry it fixed, a name it declares that already exists elsewhere. Read by the `tidy-diff`
// skill before the review. It never fails on what it finds.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { CLOUD_DIR, cloudUsage, eslintReport, jscpdReport, knipReport, ROOT, run, UI_APP } from './audit-weekly/tools.mjs'
import {
    changedLineCount,
    cloneFindings,
    deadCodeFindings,
    declaredNames,
    homonymFindings,
    isSourceFile,
    lintFindings,
    parseUnifiedDiff,
    renderHygieneReport,
    sizeFindings,
    untrackedChange,
} from './hygiene-diff/report.mjs'
import { FROZEN, MAX_LINES_WARN } from './lint/repo-rules.mjs'

const { values: options } = parseArgs({
    options: {
        base: { type: 'string', default: 'origin/dev' },
        out: { type: 'string', default: path.join('.context', 'hygiene-diff.md') },
    },
})

const ROOT_LINTED = ['apps/engine/', 'apps/desktop-app/', 'packages/']
const MAX_UNTRACKED_BYTES = 1024 * 1024

const git = (repo, args, runOptions) => run('git', ['-C', repo, ...args], runOptions).stdout
const lineCount = text => (text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0))

function isText(file) {
    if (statSync(file).size > MAX_UNTRACKED_BYTES) return false
    return !readFileSync(file).includes(0)
}

// The repositories of the checkout: the public one, and the private `cloud/` clone when it is there.
const repos = [{ dir: ROOT, prefix: '' }, ...(existsSync(path.join(CLOUD_DIR, '.git')) ? [{ dir: CLOUD_DIR, prefix: 'cloud/' }] : [])]
for (const repo of repos) repo.mergeBase = git(repo.dir, ['merge-base', 'HEAD', options.base]).trim()

const changes = new Map()
for (const { dir, prefix, mergeBase } of repos) {
    const diff = git(dir, ['diff', '--unified=0', '--no-color', '--no-ext-diff', '-M', mergeBase])
    for (const [file, change] of parseUnifiedDiff(diff, prefix)) changes.set(file, change)
    for (const file of git(dir, ['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean)) {
        const absolute = path.join(dir, file)
        if (isText(absolute)) changes.set(prefix + file, untrackedChange(readFileSync(absolute, 'utf8')))
    }
}

const repoOf = file => repos.find(repo => repo.prefix && file.startsWith(repo.prefix)) ?? repos[0]

function linesOf(file) {
    const repo = repoOf(file)
    const inRepo = file.slice(repo.prefix.length)
    const now = lineCount(readFileSync(path.join(ROOT, file), 'utf8'))
    const known = run('git', ['-C', repo.dir, 'cat-file', '-e', `${repo.mergeBase}:${inRepo}`], { okStatuses: [0, 1, 128] }).status === 0
    return { before: known ? lineCount(git(repo.dir, ['show', `${repo.mergeBase}:${inRepo}`])) : 0, now }
}

const scratch = mkdtempSync(path.join(tmpdir(), 'hygiene-diff-'))
const written = [...changes].filter(([file, change]) => !change.deleted && isSourceFile(file)).map(([file]) => file)
const publicWritten = written.filter(file => !file.startsWith('cloud/'))

function lint() {
    const uiFiles = publicWritten.filter(file => file.startsWith(`${UI_APP}/`)).map(file => file.slice(UI_APP.length + 1))
    const rootFiles = publicWritten.filter(file => ROOT_LINTED.some(dir => file.startsWith(dir)))
    const env = { RERUN_LINT_UNFREEZE: '1' }
    const results = [
        ...(uiFiles.length ? eslintReport(scratch, UI_APP, uiFiles, { env }) : []),
        ...(rootFiles.length ? eslintReport(scratch, 'root', rootFiles, { env }) : []),
    ]
    return lintFindings(results, changes, FROZEN, ROOT)
}

function definitionsOf(names) {
    const definitions = new Map()
    for (const name of names) {
        const pattern = `(function\\*?|const|let|class|type|interface|enum)[[:space:]]+${name.replace(/\$/g, '\\$')}([^A-Za-z0-9_$]|$)`
        const files = new Set()
        for (const { dir, prefix } of repos) {
            const found = run('git', ['-C', dir, 'grep', '-l', '-E', pattern, '--', '*.ts', '*.tsx', '*.mts', '*.mjs', '*.js'], { okStatuses: [0, 1] }).stdout
            for (const file of found.split('\n').filter(Boolean)) files.add(prefix + file)
        }
        definitions.set(name, files)
    }
    return definitions
}

function sameNames() {
    const declared = declaredNames(changes)
    return homonymFindings(declared, definitionsOf(declared.keys()))
}

async function section(title, collect) {
    process.stdout.write(`hygiene:diff: ${title}…\n`)
    try {
        return { title, findings: await collect() }
    } catch (error) {
        process.stdout.write(`hygiene:diff: ${title} failed: ${error.message}\n`)
        return { title, error: error.message }
    }
}

const sections = written.length
    ? [
          await section(`Files the change takes or keeps over ${MAX_LINES_WARN} lines`, () => sizeFindings(changes, linesOf, MAX_LINES_WARN)),
          await section('Names the change declares that already exist elsewhere', sameNames),
          await section('Copies of 20 lines or more (jscpd, public repository)', () => (publicWritten.length ? cloneFindings(jscpdReport(scratch), changes, ROOT) : [])),
          await section('Code left without a reader (knip, public repository)', () => (publicWritten.length ? deadCodeFindings(knipReport(), changes, cloudUsage()) : [])),
          await section('Lint breaks on the lines the change wrote, and frozen entries it fixed', lint),
      ]
    : []
rmSync(scratch, { recursive: true, force: true })

const out = path.resolve(ROOT, options.out)
mkdirSync(path.dirname(out), { recursive: true })
const report = renderHygieneReport({ base: options.base, changedLines: changedLineCount(changes), files: changes.size, sections })
writeFileSync(out, report)
process.stdout.write(`${report.split('\n').find(line => line.startsWith('Verdict:'))}\nhygiene:diff: wrote ${path.relative(ROOT, out)}\n`)
