// The tools `pnpm audit:weekly` runs on the whole repository, also run by `pnpm hygiene:diff` on one change.
// Each returns what the tool printed, parsed: reading it is the job of report.mjs and hygiene-diff/report.mjs.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { cloudUsageOf, withImportClosure } from './report.mjs'

export const ROOT = path.resolve(import.meta.dirname, '../..')
export const CLOUD_DIR = path.join(ROOT, 'cloud')
export const MINUTE = 60_000
// apps/ui lints itself with Next's config, the root config lints the engine, the packages and the desktop app.
export const UI_APP = 'apps/ui'
const ESLINT_OF = {
    [UI_APP]: ['--filter', 'rerun', 'exec', 'eslint'],
    root: ['exec', 'eslint'],
}
const SOURCE_FILE = /\.(tsx?|mts|mjs|js)$/
const SKIPPED_DIRS = new Set(['node_modules', '.next', 'dist', 'out', '.git', '.turbo'])

export function run(command, args, { cwd = ROOT, timeout = 20 * MINUTE, okStatuses = [0], env = {} } = {}) {
    const result = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', ...env } })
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

const APP_FILE_ENDINGS = ['.ts', '.tsx', '.mts', '.mjs', '.js', '/index.ts', '/index.tsx']

function readAppFile(appPath) {
    for (const ending of APP_FILE_ENDINGS) {
        const file = `${appPath}${ending}`
        const absolute = path.join(ROOT, UI_APP, file)
        if (existsSync(absolute)) return { file, source: readFileSync(absolute, 'utf8') }
    }
    return null
}

// What Rerun Cloud reads of apps/ui, directly or through the files it imports, or null when cloud/ is not
// in this checkout.
export const cloudUsage = () => (existsSync(CLOUD_DIR) ? withImportClosure(cloudUsageOf(cloudSources(CLOUD_DIR)), readAppFile) : null)

export function knipReport() {
    const { stdout } = run('pnpm', ['exec', 'knip', '--reporter', 'json', '--no-progress', '--no-exit-code', '--no-config-hints'])
    return JSON.parse(stdout.slice(stdout.indexOf('{')))
}

export function jscpdReport(scratch) {
    const output = path.join(scratch, 'jscpd')
    const result = run('pnpm', ['exec', 'jscpd', '--config', '.jscpd.json', '--reporters', 'json', '--output', output, '--absolute', '--silent'])
    return readJson(path.join(output, 'jscpd-report.json'), 'jscpd', result)
}

// `config` is UI_APP or 'root'; `targets` are relative to the folder of that config (`.` lints all of it).
export function eslintReport(scratch, config, targets, { env } = {}) {
    const output = path.join(scratch, `eslint-${config.replace(/\W/g, '-')}.json`)
    // ESLint exits with 1 when it finds an error: that is a finding, not a failure of the tool.
    const result = run('pnpm', [...ESLINT_OF[config], '--no-warn-ignored', '--format', 'json', '--output-file', output, ...targets], { okStatuses: [0, 1], env })
    return readJson(output, `eslint of ${config}`, result)
}
