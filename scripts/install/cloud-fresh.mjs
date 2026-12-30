#!/usr/bin/env node
// Keeps the private `cloud/` clone at the commit that goes with this branch: a clone a few days old
// typechecks against code that moved, and reports errors nobody introduced. A checkout without `cloud/`
// has nothing to compare.
//
//   node scripts/install/cloud-fresh.mjs            fetch, then move `cloud/` forward when nothing is lost by it
//   node scripts/install/cloud-fresh.mjs --remind   say again where `cloud/` stands, after a failed typecheck
//
// It never fails: a typecheck is not refused because the network is down.

import { spawnSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = 'origin/dev'
const FETCH_TIMEOUT_MS = 20_000
const NEEDS_INSTALL = /(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|links\.txt)$/

function git(dir, args, options = {}) {
    const result = spawnSync('git', ['-C', dir, ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
        ...options,
    })
    return result.status === 0 ? result.stdout.trim() : null
}

const commits = (count) => `${count} commit${count === 1 ? '' : 's'}`
const countBetween = (dir, from, to) => Number(git(dir, ['rev-list', '--count', `${from}..${to}`]))

// The last commit of cloud's dev from before the public dev moved past the point this branch starts from.
function commitForThisBranch(root, cloud) {
    const base = git(root, ['merge-base', 'HEAD', BASE])
    if (!base) return null
    const next = git(root, ['rev-list', '--first-parent', '--reverse', `${base}..${BASE}`])?.split('\n')[0]
    if (!next) return git(cloud, ['rev-parse', BASE])
    const nextDate = git(root, ['show', '-s', '--format=%ct', next])
    return git(cloud, ['rev-list', '-1', '--first-parent', `--before=${nextDate}`, BASE]) || null
}

function compareCloud(root, { fetch = true } = {}) {
    const cloud = join(root, 'cloud')
    if (!existsSync(cloud)) return { state: 'absent' }
    if (!existsSync(join(root, '.git')) || !existsSync(join(cloud, '.git'))) return { state: 'unknown', reason: 'no git history here' }
    if (fetch) {
        for (const dir of [root, cloud]) {
            if (git(dir, ['fetch', '--quiet', 'origin', 'dev'], { timeout: FETCH_TIMEOUT_MS }) === null) return { state: 'unknown', reason: 'dev could not be fetched' }
        }
    }
    const target = commitForThisBranch(root, cloud)
    const start = git(cloud, ['merge-base', 'HEAD', BASE])
    if (!target || !start) return { state: 'unknown', reason: 'no commit in common with dev' }

    const behind = countBetween(cloud, start, target)
    const ahead = countBetween(cloud, target, start)
    if (behind === 0 && ahead === 0) return { state: 'fresh' }
    if (ahead > 0) return { state: 'ahead', count: ahead }

    const blockers = []
    const branch = git(cloud, ['branch', '--show-current'])
    if (branch !== 'dev') blockers.push(branch ? `it is on ${branch}` : 'it is on no branch')
    if (countBetween(cloud, start, 'HEAD') > 0) blockers.push('it has commits of its own')
    if (git(cloud, ['status', '--porcelain']) !== '') blockers.push('it has uncommitted changes')
    return { state: 'behind', count: behind, target, blockers }
}

function moveForward(root, { count, target }, installCloud) {
    const cloud = join(root, 'cloud')
    const from = git(cloud, ['rev-parse', 'HEAD'])
    if (git(cloud, ['merge', '--ff-only', '--quiet', target]) === null) return `cloud/ is ${commits(count)} behind this branch and could not be moved: git -C cloud merge --ff-only ${target.slice(0, 10)}`
    const moved = `cloud/ was ${commits(count)} behind this branch: moved to ${target.slice(0, 10)}`
    const changed = git(cloud, ['diff', '--name-only', from, target])?.split('\n') ?? []
    if (!changed.some((file) => NEEDS_INSTALL.test(file))) return moved
    return installCloud(root) ? `${moved}, its packages installed` : `${moved}, but its packages did not install: node scripts/install-cloud.mjs`
}

function runInstallCloud(root) {
    return spawnSync(process.execPath, [join(root, 'scripts/install-cloud.mjs')], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] }).status === 0
}

export function refreshCloud(root, { remind = false, installCloud = runInstallCloud } = {}) {
    const found = compareCloud(root, { fetch: !remind })
    if (found.state === 'absent' || found.state === 'fresh') return null
    if (found.state === 'unknown') return `cloud/ not compared with this branch (${found.reason}): an error in cloud/ may come from an old clone`
    if (found.state === 'ahead') return `cloud/ is ${commits(found.count)} ahead of this branch, an error in cloud/ may come from there: git rebase ${BASE}`
    if (!remind && found.blockers.length === 0) return moveForward(root, found, installCloud)
    const why = found.blockers.length > 0 ? `, left alone because ${found.blockers.join(' and ')}` : ''
    const command = found.blockers.length > 0 ? `git -C cloud rebase --autostash ${found.target.slice(0, 10)}` : 'node scripts/install/cloud-fresh.mjs'
    return `cloud/ is ${commits(found.count)} behind this branch${why}, an error in cloud/ may come from there: ${command}`
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
    const message = refreshCloud(root, { remind: process.argv.includes('--remind') })
    if (message) console.log(`[cloud-fresh] ${message}`)
}
