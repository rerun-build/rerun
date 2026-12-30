import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { refreshCloud } from './cloud-fresh.mjs'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'cloud-fresh.mjs')
const START = 1_800_000_000

let template
let dir
let root
let cloud
let clock
let installCloud

function git(cwd, ...args) {
    const date = `${clock} +0000`
    const identity = ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false']
    return execFileSync('git', ['-C', cwd, ...identity, ...args], {
        encoding: 'utf8',
        env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
}

function commit(repo, file, content = `${clock}`) {
    clock += 60
    writeFileSync(join(repo, file), content)
    git(repo, 'add', '-A')
    git(repo, 'commit', '-q', '-m', file)
    return git(repo, 'rev-parse', 'HEAD')
}

const publicDev = () => join(dir, 'public')
const cloudDev = () => join(dir, 'private')
const cloudHead = () => git(cloud, 'rev-parse', 'HEAD')
const refresh = (options) => refreshCloud(root, { installCloud, ...options })

function workIn(folder) {
    dir = folder
    root = join(dir, 'checkout')
    cloud = join(root, 'cloud')
}

// The clones reach their origin by a relative path, so a copy of the folder is a set of repositories of its own.
beforeAll(() => {
    template = mkdtempSync(join(tmpdir(), 'cloud-fresh-'))
    workIn(template)
    clock = START
    for (const origin of [publicDev(), cloudDev()]) {
        mkdirSync(origin)
        git(origin, 'init', '-q', '-b', 'dev')
    }
    writeFileSync(join(publicDev(), '.gitignore'), 'cloud/\n')
    commit(publicDev(), 'app.ts')
    commit(cloudDev(), 'landing.ts')
    git(dir, 'clone', '-q', publicDev(), root)
    git(dir, 'clone', '-q', cloudDev(), cloud)
    git(root, 'remote', 'set-url', 'origin', '../public')
    git(cloud, 'remote', 'set-url', 'origin', '../../private')
    git(root, 'switch', '-q', '-c', 'work')
})

beforeEach(() => {
    workIn(mkdtempSync(join(tmpdir(), 'cloud-fresh-')))
    cpSync(template, dir, { recursive: true })
    installCloud = vi.fn(() => true)
})

afterEach(() => rmSync(dir, { recursive: true, force: true }))
afterAll(() => rmSync(template, { recursive: true, force: true }))

describe('refreshCloud', () => {
    it('says nothing when cloud/ goes with the branch, or is not there', () => {
        expect(refresh()).toBeNull()
        rmSync(cloud, { recursive: true })
        expect(refresh()).toBeNull()
    })

    it('moves a clean clone that is only late', () => {
        commit(cloudDev(), 'admin.ts')
        const tip = commit(cloudDev(), 'landing.ts')
        expect(refresh()).toBe(`cloud/ was 2 commits behind this branch: moved to ${tip.slice(0, 10)}`)
        expect(cloudHead()).toBe(tip)
        expect(installCloud).not.toHaveBeenCalled()
    })

    it('installs the packages again when the move changed them', () => {
        commit(cloudDev(), 'pnpm-lock.yaml')
        expect(refresh()).toContain('its packages installed')
        expect(installCloud).toHaveBeenCalledOnce()
    })

    it('stops at the commit that goes with an older branch', () => {
        const sameDay = commit(cloudDev(), 'landing.ts')
        commit(publicDev(), 'app.ts')
        commit(cloudDev(), 'admin.ts')
        refresh()
        expect(cloudHead()).toBe(sameDay)
    })

    it('leaves alone a clone newer than the branch, and says so', () => {
        commit(publicDev(), 'app.ts')
        const newer = commit(cloudDev(), 'landing.ts')
        git(cloud, 'pull', '-q')
        expect(refresh()).toContain('cloud/ is 1 commit ahead of this branch')
        expect(cloudHead()).toBe(newer)
    })

    it.each([
        ['uncommitted changes', 'it has uncommitted changes', () => writeFileSync(join(cloud, 'landing.ts'), 'draft')],
        ['commits of its own', 'it has commits of its own', () => commit(cloud, 'mine.ts')],
        ['another branch', 'it is on feature', () => git(cloud, 'switch', '-q', '-c', 'feature')],
        ['no branch', 'it is on no branch', () => git(cloud, 'switch', '-q', '--detach')],
    ])('touches nothing in a late clone with %s, and gives a command that brings it up to date', (_, reason, prepare) => {
        prepare()
        const before = cloudHead()
        const tip = commit(cloudDev(), 'admin.ts')
        const message = refresh()
        expect(message).toContain('cloud/ is 1 commit behind this branch')
        expect(message).toContain(reason)
        expect(cloudHead()).toBe(before)

        const command = message.slice(message.indexOf('git -C cloud'))
        git(root, ...command.split(' ').slice(1))
        expect(git(cloud, 'merge-base', 'HEAD', tip)).toBe(tip)
        expect(refresh()).toBeNull()
    })

    it('only reminds after a failed typecheck: no fetch, no move', () => {
        const before = cloudHead()
        commit(cloudDev(), 'landing.ts')
        expect(refresh({ remind: true })).toBeNull()
        git(cloud, 'fetch', '-q')
        expect(refresh({ remind: true })).toContain('cloud/ is 1 commit behind this branch')
        expect(cloudHead()).toBe(before)
    })

    it('says it did not compare without a network or without git history', () => {
        rmSync(cloudDev(), { recursive: true })
        expect(refresh()).toContain('dev could not be fetched')
        rmSync(join(cloud, '.git'), { recursive: true })
        expect(existsSync(join(root, '.git'))).toBe(true)
        expect(refresh()).toContain('no git history here')
    })

    it('runs from a checkout reached through a link', () => {
        mkdirSync(join(root, 'scripts/install'), { recursive: true })
        cpSync(SCRIPT, join(root, 'scripts/install/cloud-fresh.mjs'))
        const tip = commit(cloudDev(), 'landing.ts')
        symlinkSync(root, join(dir, 'link'))
        const output = execFileSync(process.execPath, [join(dir, 'link/scripts/install/cloud-fresh.mjs')], { encoding: 'utf8' })
        expect(output).toContain('cloud/ was 1 commit behind this branch')
        expect(cloudHead()).toBe(tip)
    })
})
