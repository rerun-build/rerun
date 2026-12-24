#!/usr/bin/env node
// Points git at scripts/git-hooks, whose pre-push refuses to undo merged work and keeps vulnerability fixes
// off the public repository. The setting is shared by every worktree of the checkout; `cloud/`, a checkout
// of its own when it is there, runs the same hooks. Nothing to do outside a git checkout (a Docker stage),
// nor when the checkout already runs hooks of its own: they are left as they are.

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const HOOKS_PATH = 'scripts/git-hooks'

function git(repo, ...args) {
    try {
        return execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
        return null
    }
}

function hasOwnHooks(repo) {
    const commonDir = git(repo, 'rev-parse', '--git-common-dir')
    const hooksDir = join(isAbsolute(commonDir) ? commonDir : join(repo, commonDir), 'hooks')
    return existsSync(hooksDir) && readdirSync(hooksDir).some((name) => !name.endsWith('.sample'))
}

function install(repo) {
    if (git(repo, 'rev-parse', '--is-inside-work-tree') !== 'true') return
    if (!existsSync(join(REPO_ROOT, HOOKS_PATH, 'pre-push'))) return

    const hooksPath = relative(repo, join(REPO_ROOT, HOOKS_PATH))
    const current = git(repo, 'config', '--get', 'core.hooksPath')
    if (current === hooksPath) return
    if (current || hasOwnHooks(repo)) {
        console.warn(`git hooks: ${repo} runs hooks of its own, add ${HOOKS_PATH}/pre-push to them by hand.`)
        return
    }
    git(repo, 'config', 'core.hooksPath', hooksPath)
}

install(REPO_ROOT)

const cloud = join(REPO_ROOT, 'cloud')
if (existsSync(join(cloud, '.git'))) install(cloud)
