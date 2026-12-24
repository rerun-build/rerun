import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { checkPush, refusal, saysItReverts } from './undone-commits.mjs'

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'pre-push')
const DAY_SECONDS = 86_400
const START = 1_800_000_000

let repo
let clock

function git(...args) {
    const date = `${clock} +0000`
    const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false']
    return execFileSync('git', ['-C', repo, ...identity, ...args], {
        encoding: 'utf8',
        env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
}

function write(files) {
    for (const [path, content] of Object.entries(files)) {
        if (content === null) rmSync(join(repo, path))
        else writeFileSync(join(repo, path), content)
    }
}

function commit(message, files, { daysLater = 0 } = {}) {
    clock += 60 + daysLater * DAY_SECONDS
    write(files)
    git('add', '-A')
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD')
}

function mergeInDev(message, files, options) {
    git('switch', '-q', 'dev')
    const sha = commit(message, files, options)
    git('update-ref', 'refs/remotes/origin/dev', sha)
    return sha
}

const pushed = (branch = 'work') => `refs/heads/${branch} ${git('rev-parse', branch)} refs/heads/${branch} ${'0'.repeat(40)}`
const undone = () => checkPush(repo, 'origin', pushed()).flatMap(({ commits }) => commits)

beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'undone-commits-'))
    clock = START
    git('init', '-q', '-b', 'dev')
    const start = commit('start', { 'vault.ts': 'v1', 'prompt.ts': 'p1', 'other.ts': 'o1' })
    git('update-ref', 'refs/remotes/origin/dev', start)
    git('branch', 'work')
})

afterEach(() => rmSync(repo, { recursive: true, force: true }))

describe('checkPush', () => {
    it('refuses the older files a reset on a dev that moved commits over the merged fix', () => {
        const fix = mergeInDev('fix the vault', { 'vault.ts': 'v2', 'prompt.ts': 'p2', 'vault.test.ts': 'proves v2' })
        git('switch', '-q', 'work')
        commit('wip', { 'other.ts': 'o2' })
        git('reset', '-q', '--mixed', 'origin/dev')
        commit('step 1', {})

        expect(undone()).toEqual([{ sha: fix, subject: 'fix the vault', total: 3, files: ['prompt.ts', 'vault.test.ts', 'vault.ts'] }])
    })

    it('lets the same split through once it starts from the merge base', () => {
        mergeInDev('fix the vault', { 'vault.ts': 'v2', 'prompt.ts': 'p2' })
        git('switch', '-q', 'work')
        commit('wip', { 'other.ts': 'o2', 'vault.ts': 'v1 and more' })
        git('reset', '-q', '--mixed', git('merge-base', 'origin/dev', 'HEAD'))
        commit('step 1', {})

        expect(undone()).toEqual([])
    })

    it('names every merged commit the push goes back over', () => {
        const first = mergeInDev('first fix', { 'vault.ts': 'v2' })
        const second = mergeInDev('second fix', { 'vault.ts': 'v3' })
        git('switch', '-q', '-C', 'work')
        commit('stale', { 'vault.ts': 'v1' })

        expect(undone().map(({ sha }) => sha)).toEqual([second, first])
    })

    it('lets a change through that rewrites merged files, or takes back less than half of a commit', () => {
        mergeInDev('fix three files', { 'vault.ts': 'v2', 'prompt.ts': 'p2', 'other.ts': 'o2' })
        git('switch', '-q', '-C', 'work')
        commit('go on', { 'vault.ts': 'v3', 'prompt.ts': 'p3', 'other.ts': 'o1' })

        expect(undone()).toEqual([])
    })

    it('lets a file merged a moment ago be deleted', () => {
        mergeInDev('add a script', { 'script.mjs': 'one-off' })
        git('switch', '-q', '-C', 'work')
        commit('drop the script', { 'script.mjs': null })

        expect(undone()).toEqual([])
    })

    it('looks two weeks back, no further', () => {
        mergeInDev('old change', { 'vault.ts': 'v2' })
        mergeInDev('dev moves on', { 'other.ts': 'o2' }, { daysLater: 15 })
        git('switch', '-q', '-C', 'work')
        commit('back to the old way', { 'vault.ts': 'v1' })

        expect(undone()).toEqual([])
    })

    it('lets a revert through, the one of git or the one a person announces', () => {
        const fix = mergeInDev('fix the vault', { 'vault.ts': 'v2' })
        git('switch', '-q', '-C', 'work')
        git('revert', '--no-edit', fix)
        expect(undone()).toEqual([])

        git('reset', '-q', '--hard', 'origin/dev')
        commit(`back to v1\n\nThis reverts commit ${fix.slice(0, 10)}.`, { 'vault.ts': 'v1' })
        expect(undone()).toEqual([])
    })

    it('has nothing to say of a deleted branch, of dev itself, nor without a dev to compare with', () => {
        mergeInDev('fix the vault', { 'vault.ts': 'v2' })
        const deletion = `(delete) ${'0'.repeat(40)} refs/heads/work ${git('rev-parse', 'work')}`

        expect(checkPush(repo, 'origin', deletion)).toEqual([])
        expect(checkPush(repo, 'origin', pushed('dev'))).toEqual([])
        expect(checkPush(repo, 'fork', pushed())).toEqual([])
        expect(checkPush(repo, 'origin', '')).toEqual([])
    })
})

describe('saysItReverts', () => {
    it('reads the commit named, not another one', () => {
        const sha = `abcdef1234${'0'.repeat(30)}`
        expect(saysItReverts('This reverts commit abcdef1234.', sha)).toBe(true)
        expect(saysItReverts('This reverts commit 1234567.', sha)).toBe(false)
        expect(saysItReverts('Reverts a few things', sha)).toBe(false)
    })
})

describe('refusal', () => {
    it('shows five files, then how many are left', () => {
        const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
        const message = refusal({ branch: 'work', base: 'f'.repeat(40), commits: [{ sha: 'a'.repeat(40), subject: 'fix', total: 8, files }] })
        expect(message).toContain('7 of its 8 files')
        expect(message).toContain('- e\n        - and 2 more')
    })
})

describe('pre-push', () => {
    const PUBLIC = 'git@github.com:rerun-build/rerun.git'

    function push(url, env = {}) {
        git('remote', 'add', 'origin', url)
        return spawnSync('sh', [HOOK, 'origin', url], {
            cwd: repo,
            input: `${pushed()}\n`,
            encoding: 'utf8',
            env: { ...process.env, ALLOW_PUBLIC_PUSH: '', ...env },
        })
    }

    it.each([
        ['the public repository', PUBLIC, {}],
        ['the public repository with its words allowed', PUBLIC, { ALLOW_PUBLIC_PUSH: '1' }],
        ['another repository', 'git@github.com:example/private.git', {}],
    ])('refuses to undo merged work on %s', (_name, url, env) => {
        mergeInDev('fix the vault', { 'vault.ts': 'v2' })
        git('switch', '-q', '-C', 'work')
        commit('stale', { 'vault.ts': 'v1' })

        const { status, stderr } = push(url, env)
        expect(status).toBe(1)
        expect(stderr).toContain('work undoes work already merged in dev')
        expect(stderr).toContain('fix the vault')
    })

    it('still reads the words of a push to the public repository', () => {
        git('switch', '-q', 'work')
        commit('fix an xss in the vault', { 'vault.ts': 'v2' })

        const { status, stderr } = push(PUBLIC)
        expect(status).toBe(1)
        expect(stderr).toContain('fix an xss in the vault')
    })

    it('lets a plain push through', () => {
        git('switch', '-q', 'work')
        commit('add a label', { 'other.ts': 'o2' })

        expect(push(PUBLIC)).toMatchObject({ status: 0, stderr: '' })
    })
})
