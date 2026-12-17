import { existsSync } from 'node:fs'
import { arch, platform } from 'node:os'
import { resolve } from 'node:path'
import { agyToolsDir } from '../config/paths.js'
import { passedThroughEnv, pinnedCli } from './pinned-cli.js'

// The one Antigravity CLI a box runs a Google AI plan on. It ships five or six times a week: the pin
// moves with an engine release, after the live test (`antigravity.live.test.ts`). Its own updater is
// switched off (`AGY_CLI_DISABLE_AUTO_UPDATE`): it renames the running binary under a live process.
export const AGY_VERSION = '1.5.32'

// The `digest` GitHub publishes for each asset of the release (the archive holds one file, `antigravity`).
export const AGY_SHA256: Record<string, string> = {
    linux_x64: 'e27ebe5049e0dd31d5d7340ac02375e15cacc892e879050343ad2446ffb35a5b',
    linux_arm64: '81645d3773b58e47a172b714110cc86ac98ff3533d60bd6169b736234817fa32',
    linux_x64_musl: '0c083a2d9686a8a765dd4b855739021449af76d77edd764b0ca83389503e8d8e',
    linux_arm64_musl: '10106a35c3f8bc5a70eebc2b24282d01b93b115d425867e095a5509dc51a5717',
    mac_arm64: '635d63a0ef40890a9f5ed2079278925e3de568ae543e777309ead23b33699c82',
}

const RELEASE_URL = 'https://github.com/google-antigravity/antigravity-cli/releases/download'

export class AgyUnavailableError extends Error {}

function isMusl(): boolean {
    return ['/lib/ld-musl-x86_64.so.1', '/lib/ld-musl-aarch64.so.1'].some(path => existsSync(path))
}

// The asset this machine runs, or null where Google publishes none (a Windows box, an Intel Mac).
export function agyAsset(os = platform(), cpu = arch(), musl = os === 'linux' && isMusl()): string | null {
    const machine = cpu === 'x64' ? 'x64' : cpu === 'arm64' ? 'arm64' : null
    if (!machine) return null
    if (os === 'linux') return `linux_${machine}${musl ? '_musl' : ''}`
    if (os === 'darwin' && machine === 'arm64') return 'mac_arm64'
    return null
}

const agy = pinnedCli({
    name: 'Antigravity',
    version: AGY_VERSION,
    binary: 'antigravity',
    configuredVar: 'RERUN_AGY_PATH',
    toolsDir: agyToolsDir,
    asset: () => agyAsset(),
    archiveUrl: (asset, version) => `${RELEASE_URL}/${version}/agy_cli_${asset}.tar.gz`,
    archiveSha256: asset => AGY_SHA256[asset],
    // The archive is 126 MB and unpacks to 355 MB; the CLI unpacks itself again at each start.
    freeBytesNeeded: 1_250 * 1024 * 1024,
    unavailable: message => new AgyUnavailableError(message),
})

// A machine Google publishes no CLI for runs Google AI only on a binary of its own (`RERUN_AGY_PATH`).
export const agyRunsHere = agy.runsHere
export const installedAgyPath = agy.installedPath
// The configured path first (a developer's own `agy`, a test's fake), then the pinned install.
export const agyPath = agy.path
export const agyInstalled = agy.installed
// On the first sign-in, and on the first run after a restore (the backups leave `tools/` out).
export const ensureAgyInstalled = agy.ensureInstalled
// What `update-cli-tools` does for Antigravity, by the engine itself: the CLI lives in the data dir.
export const updateInstalledAgy = agy.updateInstalled

// `SSH_CONNECTION` makes a sign-in print its link instead of opening a browser.
export function agyProcessEnv(home: string, { signIn = false }: { signIn?: boolean } = {}): NodeJS.ProcessEnv {
    return {
        ...passedThroughEnv(),
        HOME: home,
        PATH: '/usr/local/bin:/usr/bin:/bin',
        TERM: 'dumb',
        AGY_CLI_FORCE_FILE_TOKEN_STORAGE: '1',
        AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
        ...(signIn ? { SSH_CONNECTION: '127.0.0.1 0 127.0.0.1 0' } : {}),
    }
}

// `--gemini-dir` must be absolute: a relative one falls back to the real home without a word.
export function agyAcpArgs(home: string, extra: string[] = []): string[] {
    return ['acp', `--gemini-dir=${resolve(home, '.gemini')}`, '--app-data-dir=antigravity-cli', '--disable-telemetry', ...extra]
}
