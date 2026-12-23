import { errorMessage, isRecord, sleep } from '@rerun/contracts'
import { spawn } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, readlinkSync, realpathSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, resolve } from 'node:path'
import { prepareDataDir } from '../../datadir/ladder.js'
import { desktopEnabled, env } from '../../config/env.js'
import { detectLayout, type Layout } from '../../runtime/layout.js'
import { readLastUpdate, writeLastUpdate } from '../../runtime/last-update.js'
import { CODEX_VERSION, installedCodexVersion } from '../../runtime/codex-cli.js'
import { asRoot, canSudo, hasCommand, isRoot, run } from './exec.js'
import {
    type Artifact,
    CLI_ENTRY,
    cleanAptCache,
    currentLink,
    defaultLayoutOptions,
    downloadArtifact,
    installLayout,
    layoutEnv,
    legacyConfigFile,
    lockReleaseTree,
    moveConfigOutOfDataDir,
    parseArtifactArgs,
    pruneReleases,
    releaseBin,
    releaseDir,
    requireFreeSpace,
    runCliAsRoot,
    sweepRootCaches,
    switchCurrent,
    trimRootFilesystem,
} from './release.js'

const continuing = (what: string, err: unknown): void => {
    process.stdout.write(`${what} failed (continuing): ${errorMessage(err)}\n`)
}

async function browserInstalled(): Promise<boolean> {
    try {
        const { chromium } = await import('patchright')
        const executable = chromium.executablePath()
        return !!executable && existsSync(executable)
    } catch {
        return false
    }
}

// A checkout drives patchright through pnpm; a prebuilt package has it in its own node_modules.
function patchrightCommand(layout: Layout, args: string[]): { command: string; args: string[]; cwd: string } {
    if (layout.kind === 'monorepo') return { command: 'pnpm', args: ['--filter', 'rerun-engine', 'exec', 'patchright', ...args], cwd: layout.root }
    return { command: process.execPath, args: [resolve(layout.packageDir, 'node_modules', 'patchright', 'cli.js'), ...args], cwd: layout.packageDir }
}

// Every Playwright on the box shares ~/.cache/ms-playwright, and each `playwright install` deletes the
// browsers no live link of `.links/` names. The engine's link points into its release folder, which
// pruning removes two updates later: a coworker's own install then deleted the engine's Chromium
// (RER-344). `install` rewrites that link to this release first, and downloads nothing already there.
export async function installBrowser(layout: Layout): Promise<void> {
    if (await browserInstalled()) {
        process.stdout.write('chromium already installed: linking it to this release\n')
    } else {
        const deps = patchrightCommand(layout, ['install-deps', 'chromium'])
        if (isRoot()) {
            run(deps.command, deps.args, { cwd: deps.cwd })
        } else if (canSudo()) {
            run('sudo', ['-n', deps.command, ...deps.args], { cwd: deps.cwd })
        } else {
            process.stdout.write('no passwordless sudo available: skipping chromium system dependencies (the browser may fail to launch)\n')
        }
    }
    const install = patchrightCommand(layout, ['install', '--no-shell', 'chromium'])
    run(install.command, install.args, { cwd: install.cwd })
}

const DESKTOP_PACKAGES = ['openbox', 'x11vnc', 'xdotool', 'thunar', 'xfce4-terminal', 'adwaita-icon-theme', 'tint2', 'hsetroot', 'curl', 'maim', 'x11-xserver-utils']

// The dock, the wallpaper, the screen capture and xmodmap (each typed character outside the keymap gets a key) are checked too, so a box that got its desktop before they existed installs them.
const desktopInstalled = (): boolean => ['openbox', 'x11vnc', 'xdotool', 'tint2', 'hsetroot', 'maim', 'xmodmap'].every(hasCommand)

const desktopInstallable = (): boolean => process.platform === 'linux' && hasCommand('apt-get')

// Kept in step with the list in the installer of the boxes (cloud/infra/engine/install.sh), which only
// ever runs when a box is born.
export function installDesktop(): void {
    if (!desktopInstallable()) return
    if (desktopInstalled()) {
        process.stdout.write('desktop already installed\n')
        return
    }
    if (!isRoot() && !canSudo()) {
        process.stdout.write('no passwordless sudo available: skipping the desktop packages\n')
        return
    }
    try {
        // A box that has not installed anything since it was born holds package lists that point at versions the mirror dropped.
        asRoot(['apt-get', 'update', '-qq'])
        asRoot(['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y', '-qq', '--no-install-recommends', ...DESKTOP_PACKAGES])
    } catch (err) {
        continuing('desktop install', err)
    }
}

// Same reason as the browser below: the update that brought this build in ran the previous
// release's updater, which had never heard of these packages.
export function installDesktopInBackground(): boolean {
    if (!desktopEnabled() || !desktopInstallable() || desktopInstalled()) return false
    spawn(process.execPath, [CLI_ENTRY, 'install-desktop'], { stdio: 'ignore', detached: true }).unref()
    return true
}

// What the coworkers' commands reach for and a Debian box lacks: pip, as Debian ships python3 without it
// (RER-178), then `python`, `file`, `rg` and `sqlite3`, which failed one shell run in eight (RER-1651).
// Kept in step with the list in the installer of the boxes (cloud/infra/engine/install.sh).
const COWORKER_PACKAGES = ['python3-pip', 'python-is-python3', 'file', 'ripgrep', 'sqlite3']
const PYTHON_PACKAGES = ['python3-pip', 'python-is-python3']
const COMMAND_OF_PACKAGE: Record<string, string> = { 'python3-pip': 'pip3', 'python-is-python3': 'python', file: 'file', ripgrep: 'rg', sqlite3: 'sqlite3' }

const coworkerToolsInstallable = (): boolean => process.platform === 'linux' && hasCommand('apt-get')
// A machine without python3 still gets the other tools: pip and `python` only make sense beside it.
function wantedCoworkerPackages(): string[] {
    const python = hasCommand('python3')
    return COWORKER_PACKAGES.filter(name => python || !PYTHON_PACKAGES.includes(name))
}
const installed = (packages: string[]): boolean => packages.every(name => hasCommand(COMMAND_OF_PACKAGE[name]!))

export function installCoworkerTools(): void {
    if (!coworkerToolsInstallable()) return
    const packages = wantedCoworkerPackages()
    if (installed(packages)) {
        process.stdout.write('coworker tools already installed\n')
        return
    }
    if (!isRoot() && !canSudo()) {
        process.stdout.write('no passwordless sudo available: skipping the coworker tools\n')
        return
    }
    try {
        asRoot(['apt-get', 'update', '-qq'])
        asRoot(['env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', 'install', '-y', '-qq', '--no-install-recommends', ...packages])
    } catch (err) {
        continuing('coworker tools install', err)
    }
}

export function installCoworkerToolsInBackground(): boolean {
    if (!coworkerToolsInstallable() || installed(wantedCoworkerPackages())) return false
    spawn(process.execPath, [CLI_ENTRY, 'install-tools'], { stdio: 'ignore', detached: true }).unref()
    return true
}

// An engine can come up without the browser its build expects: the updater that installed it ran
// the previous release's code, which knew another package. A child process keeps the server
// answering during the ~170 MB download.
export async function installBrowserInBackground(): Promise<boolean> {
    if (await browserInstalled()) return false
    spawn(process.execPath, [CLI_ENTRY, 'install-browser'], { stdio: 'ignore', detached: true }).unref()
    return true
}

export async function installBrowserCommand(): Promise<void> {
    await installBrowser(detectLayout())
}

// The updater that brings a release in is the previous release's code, so the CLIs are installed by
// the new release's `update-cli-tools`, and an engine that boots on a Codex other than its pin
// installs it itself. Codex is best-effort: a box that cannot reach npm still gets its engine
// update, it keeps the CLI it had and the models it cannot serve stay locked.
export function updateCliTools(): void {
    const installed = installedCodexVersion()
    if (installed === CODEX_VERSION) {
        process.stdout.write(`codex CLI already at ${CODEX_VERSION}\n`)
    } else {
        const codexPackage = `@openai/codex@${CODEX_VERSION}`
        try {
            if (!isRoot() && canSudo()) run('sudo', ['-n', 'npm', 'install', '-g', codexPackage])
            else run('npm', ['install', '-g', codexPackage])
        } catch (err) {
            continuing('codex CLI update', err)
        }
    }
    if (detectLayout().kind !== 'release') return
    try {
        for (const path of removeLegacyClaudeCli()) process.stdout.write(`removed ${path}\n`)
    } catch (err) {
        continuing('claude CLI cleanup', err)
    }
}

// `no-root`: the global npm prefix is root's and the service user cannot sudo into it (install.sh's
// sudoers only opens systemctl), so the spawn would fail silently at every boot.
export function updateCliToolsInBackground(): 'spawned' | 'no-root' | false {
    if (detectLayout().kind !== 'release' || installedCodexVersion() === CODEX_VERSION) return false
    if (!isRoot() && !canSudo()) return 'no-root'
    spawn(process.execPath, [CLI_ENTRY, 'update-cli-tools'], { stdio: 'ignore', detached: true }).unref()
    return 'spawned'
}

const LEGACY_CLAUDE_LINK = '/usr/local/bin/claude'

// Claude runs on the binary the Agent SDK ships inside each release. The one install.sh used to
// fetch with claude.ai/install.sh was never on that path, and kept ~250 MB per version it saw.
// Release layout and Linux only: on a checkout, or on a developer's Mac, the same folder is their
// own Claude Code.
export function removeLegacyClaudeCli(home = homedir(), platform = process.platform): string[] {
    const install = resolve(home, '.local', 'share', 'claude')
    const launcher = resolve(home, '.local', 'bin', 'claude')
    if (platform !== 'linux' || !existsSync(install)) return []
    const removed: string[] = []
    if (symlinkTarget(LEGACY_CLAUDE_LINK) === launcher && (isRoot() || canSudo())) {
        asRoot(['rm', '-f', LEGACY_CLAUDE_LINK])
        removed.push(LEGACY_CLAUDE_LINK)
    }
    if (symlinkTarget(launcher)?.startsWith(`${install}/`)) {
        rmSync(launcher, { force: true })
        removed.push(launcher)
    }
    rmSync(install, { recursive: true, force: true })
    removed.push(install)
    return removed
}

function symlinkTarget(path: string): string | null {
    try {
        return lstatSync(path).isSymbolicLink() ? resolve(dirname(path), readlinkSync(path)) : null
    } catch {
        return null
    }
}

const DROP_CACHES = '/proc/sys/vm/drop_caches'
const RETURN_MEMORY_SCRIPT = `sync; echo 3 > ${DROP_CACHES}; echo 1 > /proc/sys/vm/compact_memory`

// A build leaves ~5 GiB of page cache in the VM, and the host only gets it back once the guest
// frees it. The image's return-memory timer does that every 10 min and skips busy boxes, so a
// fleet-wide update outran it and swapped a host until it stopped answering. Freeing it here,
// before the restart, hands it back before the update queue moves on to the next box.
function returnMemoryToHost(): void {
    if (!existsSync(DROP_CACHES)) return
    try {
        if (isRoot()) run('sh', ['-c', RETURN_MEMORY_SCRIPT])
        else if (canSudo()) run('sudo', ['-n', 'sh', '-c', RETURN_MEMORY_SCRIPT])
        else process.stdout.write('no passwordless sudo available: skipping memory return\n')
    } catch (err) {
        continuing('memory return', err)
    }
}

const serviceName = (): string => process.env.RERUN_SERVICE ?? 'rerun'

function restartService(): void {
    if (!hasCommand('systemctl')) {
        process.stdout.write('systemctl not found; restart the engine manually to load the new build\n')
        return
    }
    const service = serviceName()
    const useSudo = !isRoot() && hasCommand('sudo')
    run(useSudo ? 'sudo' : 'systemctl', useSudo ? ['systemctl', 'restart', service] : ['restart', service])
    process.stdout.write(`restarted ${service}\n`)
}

const IDLE_POLL_MS = 5_000
const HEALTH_TIMEOUT_MS = 2_000
const IDLE_WAIT_MAX_MS = 10 * 60_000

type EngineActivity = { activeRuns?: number; backgroundCommands?: number; desktopViewers?: number; liveMeetings?: number }

const connectionRefused = (err: unknown): boolean => isRecord(err) && isRecord(err.cause) && err.cause.code === 'ECONNREFUSED'

// Only a refused connection means the engine is down. A slow or broken answer comes from an engine
// still there, likely busy, and is read again.
async function readEngineActivity(): Promise<EngineActivity | 'down' | 'unknown'> {
    try {
        const res = await fetch(`http://127.0.0.1:${env().RERUN_PORT}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) })
        return res.ok ? ((await res.json()) as EngineActivity) : 'unknown'
    } catch (err) {
        return connectionRefused(err) ? 'down' : 'unknown'
    }
}

const atRest = (activity: EngineActivity): boolean => !activity.activeRuns && !activity.backgroundCommands && !activity.desktopViewers && !activity.liveMeetings

// The engine refused the update only if something ran when it was asked. A message sent during the
// download and the swap started a run that the restart would kill (RER-1153), so the restart waits for
// it, for a bounded time: the hub waits for the box to come back, and a box always busy still updates.
async function waitForIdleEngine(): Promise<void> {
    const deadline = Date.now() + IDLE_WAIT_MAX_MS
    let waiting = false
    for (;;) {
        const activity = await readEngineActivity()
        if (activity === 'down' || (activity !== 'unknown' && atRest(activity))) return
        if (Date.now() >= deadline) {
            process.stdout.write(`engine still busy after ${IDLE_WAIT_MAX_MS / 60_000} min: restarting\n`)
            return
        }
        if (!waiting) {
            const holding = activity === 'unknown' ? 'engine slow to answer /health' : `${activity.activeRuns ?? 0} run(s), ${activity.backgroundCommands ?? 0} background command(s), ${activity.desktopViewers ?? 0} screen viewer(s), ${activity.liveMeetings ?? 0} call(s)`
            process.stdout.write(`waiting for the engine to be at rest before restarting (${holding})\n`)
        }
        waiting = true
        await sleep(IDLE_POLL_MS)
    }
}

// The memory goes back to the host right before the restart, once the engine is at rest: freed while
// a run works, the cache would only fill again.
async function finishUpdate(noRestart: boolean, force: boolean): Promise<void> {
    if (!noRestart && !force && hasCommand('systemctl')) await waitForIdleEngine()
    returnMemoryToHost()
    if (noRestart) {
        process.stdout.write('skipping restart (--no-restart)\n')
        return
    }
    restartService()
}

export async function updateCommand(args: string[]): Promise<void> {
    const noRestart = args.includes('--no-restart')
    const force = args.includes('--force')
    const artifact = parseArtifactArgs(args)
    const layout = detectLayout()
    if (artifact) return updateFromArtifact(layout, artifact, noRestart, force)
    if (layout.kind === 'image') throw new Error('this engine was installed from an image: pull the new image to update it')
    if (layout.kind === 'release') throw new Error('this engine was installed from a release artifact: pass --artifact <url> --sha256 <hex> --commit <sha>')
    await updateFromGit(layout, noRestart, force)
}

async function updateFromGit(layout: Layout, noRestart: boolean, force: boolean): Promise<void> {
    const root = layout.root
    run('git', ['pull', '--ff-only'], { cwd: root })
    run('pnpm', ['--filter', 'rerun-engine...', 'install', '--prod=false', '--frozen-lockfile'], { cwd: root })
    run('pnpm', ['--filter', 'rerun-engine...', 'build'], { cwd: root })

    // Through the freshly built CLI: this process still runs the code it started with, and the new
    // build may expect another browser than the one it knows how to install.
    try {
        run(process.execPath, [CLI_ENTRY, 'install-browser'], { cwd: root })
    } catch (err) {
        continuing('chromium install', err)
    }
    try {
        run(process.execPath, [CLI_ENTRY, 'update-cli-tools'], { cwd: root })
    } catch (err) {
        continuing('CLI tools update', err)
    }
    if (desktopEnabled()) {
        try {
            run(process.execPath, [CLI_ENTRY, 'install-desktop'], { cwd: root })
        } catch (err) {
            continuing('desktop install', err)
        }
    }
    try {
        run(process.execPath, [CLI_ENTRY, 'install-tools'], { cwd: root })
    } catch (err) {
        continuing('coworker tools install', err)
    }

    await prepareDataDir()
    process.stdout.write('migrated data dir\n')
    await finishUpdate(noRestart, force)
}

// The space the updater owns, freed only when the disk is short: a box filled by its coworkers' data
// would otherwise fail every wave without ever giving back what is ours (RER-91). The customer's home
// is never touched.
function freeRegenerableSpace(): void {
    try {
        runCliAsRoot(['release', 'prune'])
    } catch (err) {
        continuing('release prune', err)
    }
    try {
        for (const path of sweepRootCaches()) process.stdout.write(`removed cache ${path}\n`)
    } catch (err) {
        continuing('root cache sweep', err)
    }
    if (hasCommand('apt-get')) {
        try {
            cleanAptCache()
            process.stdout.write('cleaned apt cache\n')
        } catch (err) {
            continuing('apt cache clean', err)
        }
    }
}

// On disk, unlike /tmp on a box, and writable by the service user: the download lands here before
// `rerun release place` hashes it again and unpacks it, as root, under the root-owned releases.
const UPDATE_STAGING_DIR = '/var/tmp'

// Every step that runs code runs the NEW release's bin.js: this process is the old release, and its
// own CLI_ENTRY resolves into the old folder. The updater dies with the restart it triggers, so the
// `restarting` mark is its last word; the engine that comes up on the new build settles it.
async function updateFromArtifact(layout: Layout, artifact: Artifact, noRestart: boolean, force: boolean): Promise<void> {
    if (layout.kind === 'image') throw new Error('an image does not take release artifacts: pull the new image instead')
    const root = layout.root
    const previousUpdate = readLastUpdate()
    writeLastUpdate({ status: 'running', commit: artifact.commit })
    const staging = resolve(UPDATE_STAGING_DIR, `rerun-update-${artifact.commit}`)
    try {
        if (!isRoot() && !canSudo()) throw new Error('passwordless sudo is required to install a release')
        // Before the free-space check, which the checkout alone can fail. A `release` updater runs from
        // a release that already serves; only a swap not yet confirmed (`restarting`) or an updater cut
        // short (`running`) leaves the checkout as the last build known to boot.
        if (layout.kind === 'release' && previousUpdate?.status !== 'restarting' && previousUpdate?.status !== 'running') {
            runCliAsRoot(['release', 'sweep-legacy', '--home', homedir()])
        }
        try {
            requireFreeSpace(root, artifact.bytes)
        } catch (err) {
            process.stdout.write(`${errorMessage(err)}, freeing regenerable space\n`)
            freeRegenerableSpace()
            requireFreeSpace(root, artifact.bytes)
        }

        const target = releaseDir(root, artifact.commit)
        if (existsSync(target)) {
            process.stdout.write(`release ${artifact.commit} already on disk\n`)
        } else {
            rmSync(staging, { recursive: true, force: true })
            mkdirSync(staging, { recursive: true })
            const tarball = resolve(staging, 'engine.tar.gz')
            process.stdout.write(`downloading ${artifact.url}\n`)
            const bytes = await downloadArtifact(artifact.url, tarball, artifact.sha256)
            process.stdout.write(`downloaded ${bytes} bytes, checksum ok\n`)
            runCliAsRoot(['release', 'place', '--tarball', tarball, '--commit', artifact.commit, '--sha256', artifact.sha256])
            rmSync(staging, { recursive: true, force: true })
        }

        const bin = releaseBin(target)
        run(process.execPath, [bin, 'migrate'])
        process.stdout.write('migrated data dir\n')
        try {
            run(process.execPath, [bin, 'install-browser'])
        } catch (err) {
            continuing('chromium install', err)
        }
        try {
            run(process.execPath, [bin, 'update-cli-tools'])
        } catch (err) {
            continuing('CLI tools update', err)
        }
        if (desktopEnabled()) {
            try {
                run(process.execPath, [bin, 'install-desktop'])
            } catch (err) {
                continuing('desktop install', err)
            }
        }
        try {
            run(process.execPath, [bin, 'install-tools'])
        } catch (err) {
            continuing('coworker tools install', err)
        }

        runCliAsRoot(['release', 'switch', '--commit', artifact.commit])
        // The launcher and the units are the new release's: this process would write its own, older ones.
        run(process.execPath, [bin, 'install-layout'])
        try {
            runCliAsRoot(['release', 'prune'])
        } catch (err) {
            continuing('release prune', err)
        }
        try {
            for (const path of sweepRootCaches()) process.stdout.write(`removed cache ${path}\n`)
        } catch (err) {
            continuing('root cache sweep', err)
        }
        try {
            trimRootFilesystem()
            process.stdout.write('trimmed /\n')
        } catch (err) {
            continuing('fstrim', err)
        }
        writeLastUpdate({ status: 'restarting', commit: artifact.commit })
    } catch (err) {
        rmSync(staging, { recursive: true, force: true })
        writeLastUpdate({ status: 'error', commit: artifact.commit, error: errorMessage(err) })
        throw err
    }
    await finishUpdate(noRestart, force)
}

// A dangling link counts: it was placed on purpose and `existsSync` would follow it to nothing.
function linkExists(path: string): boolean {
    try {
        lstatSync(path)
        return true
    } catch {
        return false
    }
}

export function rollbackCommand(): void {
    const layout = detectLayout()
    if (layout.kind !== 'release') throw new Error('rollback needs a release layout (releases/ beside a current link)')
    runCliAsRoot(['release', 'rollback'])
    writeLastUpdate({ status: 'restarting', commit: basename(realpathSync(currentLink(layout.root))) })
    restartService()
}

// Run by the installer on a fresh machine, from the release it just unpacked, and by every update
// from the release it brings in: points `current` at it when nothing does yet, then sets the layout
// a coworker's `rm` without sudo cannot break (RER-979): the releases owned by root, the config
// outside the data-dir, the launcher and the units.
export function installLayoutCommand(): void {
    const layout = detectLayout()
    if (layout.kind !== 'release') throw new Error('install-layout runs from a release under <root>/releases/<commit>/')
    const options = defaultLayoutOptions()
    if (!isRoot()) return runCliAsRoot(['install-layout'], layoutEnv(options))
    if (!linkExists(currentLink(layout.root))) switchCurrent(layout.root, layout.packageDir)
    for (const name of pruneReleases(layout.root)) process.stdout.write(`removed release ${name}\n`)
    moveConfigOutOfDataDir(legacyConfigFile(), options.config, options.user)
    lockReleaseTree(layout.root, options.user)
    for (const path of installLayout(layout.root, options)) process.stdout.write(`wrote ${path}\n`)
}
