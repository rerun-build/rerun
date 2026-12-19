#!/usr/bin/env node
// The versions of the CLIs a box runs, read from where each one is published and written into
// apps/engine/src/runtime/cli-pins.json, the one file every install reads.
//
//   pnpm cli:pins check [--json]               what is pinned, what is published, how big the step is
//   pnpm cli:pins bump <cli> [version] [--json] move one pin (latest by default), with its changelog
//
// A bump only writes files: the daily watcher of Rerun Cloud runs the tests, opens and merges the pull request.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const PINS_FILE = 'apps/engine/src/runtime/cli-pins.json'

const KIMI_REPO = 'MoonshotAI/kimi-code'
const KIMI_PACKAGE = '@moonshot-ai/kimi-code'
const AGY_REPO = 'google-antigravity/antigravity-cli'
const CODEX_PACKAGE = '@openai/codex'
const CLAUDE_SDK_PACKAGE = '@anthropic-ai/claude-agent-sdk'

export const CLIS = ['codex', 'kimi', 'antigravity', 'claudeAgentSdk']

// The live test that proves a bump on a real account (apps/engine/src/agents/<name>.live.test.ts).
export const LIVE_TEST = { codex: 'codex', kimi: 'kimi', antigravity: 'antigravity', claudeAgentSdk: 'claude' }

export function parseVersion(version) {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version)
    return match ? match.slice(1, 4).map(Number) : null
}

export function compareVersions(a, b) {
    const left = parseVersion(a)
    const right = parseVersion(b)
    if (!left || !right) throw new Error(`not a release version: ${!left ? a : b}`)
    for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i]
    return 0
}

// Major is a move of the first number, whatever it is: a 0.x CLI moving its second number is a minor.
export function bumpKind(from, to) {
    const cmp = compareVersions(to, from)
    if (cmp === 0) return 'none'
    if (cmp < 0) return 'downgrade'
    const [fromMajor, fromMinor] = parseVersion(from)
    const [toMajor, toMinor] = parseVersion(to)
    if (toMajor !== fromMajor) return 'major'
    return toMinor !== fromMinor ? 'minor' : 'patch'
}

const digestOf = asset => {
    const digest = asset?.digest ?? ''
    return digest.startsWith('sha256:') ? digest.slice('sha256:'.length) : null
}

export function sources({ fetchJson, fetchText }) {
    const npmLatest = async name => (await fetchJson(`https://registry.npmjs.org/${name}/latest`)).version
    const githubRelease = (repo, tag) => fetchJson(`https://api.github.com/repos/${repo}/releases/tags/${tag.split('/').map(encodeURIComponent).join('/')}`)
    const kimiTag = version => `${KIMI_PACKAGE}@${version}`

    return {
        codex: {
            latest: () => npmLatest(CODEX_PACKAGE),
            pin: version => ({ version }),
            changelog: async version => (await githubRelease('openai/codex', `rust-v${version}`)).body ?? '',
        },
        claudeAgentSdk: {
            latest: () => npmLatest(CLAUDE_SDK_PACKAGE),
            pin: version => ({ version }),
            changelog: async version => {
                const changelog = await fetchText('https://raw.githubusercontent.com/anthropics/claude-agent-sdk-typescript/main/CHANGELOG.md')
                return changelogSection(changelog, version)
            },
        },
        kimi: {
            latest: () => npmLatest(KIMI_PACKAGE),
            pin: async (version, current) => {
                const release = await githubRelease(KIMI_REPO, kimiTag(version))
                const manifestAsset = release.assets.find(asset => asset.name === 'manifest.json')
                if (!manifestAsset) throw new Error(`${kimiTag(version)} has no manifest.json`)
                const manifest = await fetchJson(manifestAsset.browser_download_url)
                const sha256 = {}
                for (const asset of Object.keys(current.sha256)) {
                    const archive = digestOf(release.assets.find(entry => entry.name === `kimi-code-${asset}.tar.gz`))
                    const binary = manifest.platforms?.[asset]?.checksum
                    if (!archive || !binary) throw new Error(`${kimiTag(version)} is missing the checksums of ${asset}`)
                    sha256[asset] = { archive, binary }
                }
                return { version, sha256 }
            },
            changelog: async version => (await githubRelease(KIMI_REPO, kimiTag(version))).body ?? '',
        },
        antigravity: {
            latest: async () => {
                const releases = await fetchJson(`https://api.github.com/repos/${AGY_REPO}/releases?per_page=20`)
                const versions = releases.filter(release => !release.prerelease && !release.draft && parseVersion(release.tag_name)).map(release => release.tag_name)
                return versions.sort(compareVersions).at(-1)
            },
            pin: async (version, current) => {
                const release = await githubRelease(AGY_REPO, version)
                const sha256 = {}
                for (const asset of Object.keys(current.sha256)) {
                    const archive = digestOf(release.assets.find(entry => entry.name === `agy_cli_${asset}.tar.gz`))
                    if (!archive) throw new Error(`${AGY_REPO} ${version} is missing the checksum of ${asset}`)
                    sha256[asset] = archive
                }
                return { version, sha256 }
            },
            changelog: async version => (await githubRelease(AGY_REPO, version)).body ?? '',
        },
    }
}

// The part of a Keep-a-Changelog style file under the heading of one version.
export function changelogSection(changelog, version) {
    const lines = changelog.split('\n')
    const start = lines.findIndex(line => /^#{1,3} /.test(line) && line.includes(version))
    if (start === -1) return ''
    const end = lines.findIndex((line, index) => index > start && /^#{1,3} /.test(line) && /\d+\.\d+\.\d+/.test(line))
    return lines.slice(start + 1, end === -1 ? undefined : end).join('\n').trim()
}

export function readPins(repoDir = REPO_DIR) {
    return JSON.parse(readFileSync(resolve(repoDir, PINS_FILE), 'utf8'))
}

export function writePins(pins, repoDir = REPO_DIR) {
    writeFileSync(resolve(repoDir, PINS_FILE), `${JSON.stringify(pins, null, 4)}\n`)
}

// pnpm cannot read the pins: the override is the copy cli-pins.test.ts holds to them.
export function writeSdkOverride(version, repoDir = REPO_DIR) {
    const file = resolve(repoDir, 'package.json')
    const text = readFileSync(file, 'utf8')
    const next = text.replace(/("@anthropic-ai\/claude-agent-sdk":\s*")[^"]+(")/, `$1${version}$2`)
    if (next === text) throw new Error('package.json carries no override of @anthropic-ai/claude-agent-sdk')
    writeFileSync(file, next)
}

export async function check(src, pins) {
    const rows = []
    for (const cli of CLIS) {
        const current = pins[cli].version
        try {
            const latest = await src[cli].latest()
            rows.push({ cli, current, latest, kind: bumpKind(current, latest), liveTest: LIVE_TEST[cli] })
        } catch (error) {
            rows.push({ cli, current, latest: null, kind: 'unknown', error: String(error?.message ?? error) })
        }
    }
    return rows
}

export async function bump(src, pins, cli, version) {
    if (!CLIS.includes(cli)) throw new Error(`unknown CLI ${cli}: ${CLIS.join(', ')}`)
    const from = pins[cli].version
    const to = version ?? (await src[cli].latest())
    const kind = bumpKind(from, to)
    if (kind === 'none') return { cli, from, to, kind, pins, changelog: '' }
    if (kind === 'downgrade') throw new Error(`${cli} ${to} is older than the pin ${from}`)
    const next = { ...pins, [cli]: await src[cli].pin(to, pins[cli]) }
    const changelog = await src[cli].changelog(to).catch(() => '')
    return { cli, from, to, kind, pins: next, changelog, liveTest: LIVE_TEST[cli] }
}

function liveSources() {
    const headers = { 'user-agent': 'rerun-cli-pins', accept: 'application/vnd.github+json' }
    if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
    const get = async url => {
        const response = await fetch(url, { headers })
        if (!response.ok) throw new Error(`${url}: ${response.status}`)
        return response
    }
    return sources({ fetchJson: async url => (await get(url)).json(), fetchText: async url => (await get(url)).text() })
}

async function main(argv) {
    const json = argv.includes('--json')
    const [command, cli, version] = argv.filter(arg => !arg.startsWith('--'))
    const src = liveSources()
    const pins = readPins()

    if (command === 'check') {
        const rows = await check(src, pins)
        if (json) return console.log(JSON.stringify(rows, null, 2))
        for (const row of rows) console.log(`${row.cli.padEnd(16)} ${row.current.padEnd(10)} ${String(row.latest ?? row.error).padEnd(10)} ${row.kind}`)
        return
    }

    if (command === 'bump') {
        const result = await bump(src, pins, cli, version)
        if (result.kind !== 'none') {
            writePins(result.pins)
            if (cli === 'claudeAgentSdk') {
                writeSdkOverride(result.to)
                // Its output goes to stderr: stdout carries only the summary a caller parses.
                execFileSync('pnpm', ['install', '--no-frozen-lockfile'], { cwd: REPO_DIR, stdio: ['ignore', 2, 2] })
            }
        }
        const summary = { ...result }
        delete summary.pins
        if (json) return console.log(JSON.stringify(summary, null, 2))
        console.log(`${cli}: ${result.from} -> ${result.to} (${result.kind})`)
        if (result.changelog) console.log(`\n${result.changelog}`)
        return
    }

    console.error('usage: pnpm cli:pins check [--json] | bump <cli> [version] [--json]')
    process.exitCode = 2
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    main(process.argv.slice(2)).catch(error => {
        console.error(error?.message ?? error)
        process.exitCode = 1
    })
}
