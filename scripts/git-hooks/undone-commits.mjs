#!/usr/bin/env node
// Refuses a push that quietly undoes work already merged in dev. `git reset origin/dev` once dev has moved
// keeps the older files in the folder: the next commit records them as deletions, tests included, so there
// is no conflict and nothing turns red (that is how RER-1191 was lost, see RER-1737).
// Called by the pre-push hook with the name of the remote, and the pushed refs on stdin.

import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const WINDOW_DAYS = 14
const DAY_SECONDS = 86_400
const UNDONE_SHARE = 0.5
const FILES_SHOWN = 5
const ABSENT = /^0+$/

function git(repo, ...args) {
    return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] })
}

function tryGit(repo, ...args) {
    try {
        return git(repo, ...args).trim()
    } catch {
        return null
    }
}

function changedFiles(raw) {
    return raw
        .split('\n')
        .filter((line) => line.startsWith(':'))
        .map((line) => {
            const [meta, path] = line.split('\t')
            const [, , before, after] = meta.split(' ')
            return { path, before, after }
        })
}

function recentCommits(repo, base) {
    const since = Number(git(repo, 'log', '-1', '--format=%ct', base)) - WINDOW_DAYS * DAY_SECONDS
    return git(repo, 'log', '--raw', '--no-abbrev', '--no-renames', `--since=${since}`, '--format=%x00%H%x09%s%x01', base)
        .split('\0')
        .slice(1)
        .map((entry) => {
            const [header, raw] = entry.split('\x01')
            const [sha, ...subject] = header.split('\t')
            return { sha, subject: subject.join('\t'), files: changedFiles(raw) }
        })
}

// The recent commits of `base` that `tip` takes back: at least half of their files are, byte for byte, what
// they were before them. A file several commits changed counts for each commit the push goes back over.
export function undoneCommits(repo, base, tip) {
    const pushed = new Map(changedFiles(git(repo, 'diff', '--raw', '--no-abbrev', '--no-renames', base, tip)).map((file) => [file.path, file.after]))
    if (pushed.size === 0) return []

    const commits = recentCommits(repo, base)
    const history = new Map()
    for (const [index, commit] of commits.entries()) {
        for (const { path, before } of commit.files) {
            if (!pushed.has(path)) continue
            if (!history.has(path)) history.set(path, [])
            history.get(path).push({ index, before })
        }
    }

    const undoneFiles = commits.map(() => [])
    for (const [path, versions] of history) {
        const restored = versions.findIndex((version) => version.before === pushed.get(path))
        for (const { index } of versions.slice(0, restored + 1)) undoneFiles[index].push(path)
    }

    return commits
        .map(({ sha, subject, files }, index) => ({ sha, subject, total: files.length, files: undoneFiles[index] }))
        .filter(({ total, files }) => files.length > 0 && files.length / total >= UNDONE_SHARE)
        .filter(({ files }) => files.some((path) => !ABSENT.test(pushed.get(path))))
}

// The line `git revert` writes by itself, and that a person writes when going back is what they want.
export function saysItReverts(messages, sha) {
    return [...messages.matchAll(/this reverts commit ([0-9a-f]{7,40})/gi)].some(([, named]) => sha.startsWith(named.toLowerCase()))
}

export function checkPush(repo, remote, refs) {
    const dev = `refs/remotes/${remote}/dev`
    return refs
        .split('\n')
        .map((line) => line.trim().split(/\s+/))
        .filter(([, sha]) => sha && !ABSENT.test(sha))
        .flatMap(([ref, sha]) => {
            const base = tryGit(repo, 'merge-base', dev, sha)
            if (!base) return []
            const messages = git(repo, 'log', '--format=%B', `${base}..${sha}`)
            const commits = undoneCommits(repo, base, sha).filter((commit) => !saysItReverts(messages, commit.sha))
            return commits.length > 0 ? [{ branch: ref.replace('refs/heads/', ''), base, commits }] : []
        })
}

export function refusal({ branch, base, commits }) {
    const listed = commits.flatMap(({ sha, subject, total, files }) => [
        `    ${sha.slice(0, 10)} ${subject}`,
        `        ${files.length} of its ${total} files are back to what they were before it:`,
        ...files.slice(0, FILES_SHOWN).map((path) => `        - ${path}`),
        ...(files.length > FILES_SHOWN ? [`        - and ${files.length - FILES_SHOWN} more`] : []),
    ])
    return [
        `Push refused: ${branch} undoes work already merged in dev.`,
        ...listed,
        '',
        'Most likely older files were committed over a newer dev: a `git reset origin/dev` after dev moved.',
        `Not meant? Take these files back from the base and commit: git checkout ${base.slice(0, 10)} -- <files>`,
        '(redo by hand what the branch really changes in them).',
        'To split a branch into a stack, go back to where it left dev, never to dev itself:',
        '    git reset --mixed "$(git merge-base origin/dev HEAD)"',
        'Meant? Say so in a commit message of the branch, one line per commit: This reverts commit <sha>.',
    ].join('\n')
}

function refusedRefs() {
    try {
        return checkPush(process.cwd(), process.argv[2] ?? 'origin', readFileSync(0, 'utf8'))
    } catch (error) {
        console.error(`Undone work not checked, the push goes on: ${error.message}`)
        return []
    }
}

function main() {
    const refused = refusedRefs()
    if (refused.length === 0) return
    console.error(refused.map(refusal).join('\n\n'))
    process.exitCode = 1
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main()
