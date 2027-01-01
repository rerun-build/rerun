import { execFile, spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { rm, writeFile } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { canSudo, isRoot, rootCommand } from '../../cli/commands/exec.js'
import { commandShell, shellArgs, shellQuote } from '../../lib/command-shell.js'
import { logger } from '../../lib/logger.js'
import { activeWorkCgroup, BACKGROUND_OOM_SCORE_ADJ, SCRIPTS_CGROUP, SCRIPTS_CPU_WEIGHT, scriptsMemoryMax, WORK_PIDS_MAX, WORK_SWAP_MAX } from './cgroups.js'

// What has to outlive the engine runs in a systemd unit of its own, beside `rerun.service`: a restart or
// an update of the engine never touches it (RER-1685). This is the only file that talks to systemd about
// it. Every unit is transient, nothing is written in /etc, and a reboot leaves none behind.
//
//   rerun.slice/rerun-scripts.slice/
//     rerun-script-<runId>.service   the command of a script routine
//     rerun-left-<pid>.scope         a command a coworker left running, moved here with what it started
//
// Freezing or stopping `rerun-scripts.slice` freezes or stops all of it.

const SCRIPTS_SLICE = 'rerun-scripts.slice'
// A slice named with a dash sits inside the one its name starts with: that one faces system.slice, where
// the engine is, so the weight goes there.
const SCRIPTS_PARENT_SLICE = 'rerun.slice'
const SCRIPT_UNIT_PREFIX = 'rerun-script-'
const LEFT_UNIT_PREFIX = 'rerun-left-'

// In memory, readable by the service user alone: the variables of the command, Vault secrets included,
// never show in `systemctl show` nor on the disk.
const FILES_DIR = '/run/rerun-scripts'

// A journal of their own: a chatty script pushes out neither the log of the engine nor fills the disk.
const LOG_NAMESPACE = 'rerun-scripts'
const JOURNAL_CONF_DIR = `/run/systemd/journald@${LOG_NAMESPACE}.conf.d`
const JOURNAL_CONF = '[Journal]\nSystemMaxUse=128M\nRuntimeMaxUse=32M\n'
const OUTPUT_LINES = 20_000

const COMMAND_TIMEOUT_MS = 20_000
const STOP_GRACE_SEC = 5
// Every second while a script just started or was asked to stop, then less often: one may run for months.
const LOOK_INTERVAL_MS = 1_000
const LOOK_INTERVAL_SETTLED_MS = 5_000
const LOOK_CLOSELY_MS = 60_000

// A script with no limit starts again a second after it crashed or was killed, and is given up on once
// it did so this many times within the window: one that takes up to three minutes to crash each time is.
const RESTART_DELAY_SEC = 1
const RESTART_BURST = 20
const RESTART_WINDOW_SEC = 3600

// What a shell exits with when a SIGTERM ends it.
const TERMINATED_EXIT_CODE = 143

const unitOf = (runId: string): string => `${SCRIPT_UNIT_PREFIX}${runId}.service`
const fileOf = (runId: string): string => join(FILES_DIR, `${runId}.sh`)

function execute(command: string[], input?: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = execFile(command[0]!, command.slice(1), { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 16 * 1024 ** 2 }, (err, stdout, stderr) => {
            if (err) reject(new Error(stderr.trim() || err.message))
            else resolve(stdout)
        })
        child.stdin?.end(input)
    })
}

const asRoot = (command: string[], input?: string): Promise<string> => execute(rootCommand(command), input)

const systemdHere = (): boolean => existsSync('/run/systemd/system') && (isRoot() || canSudo())

let available: boolean | undefined

// Decided once, after the engine split its cgroup: Docker, macOS and a service user without sudo keep
// their scripts inside the engine.
export function scriptUnitsAvailable(): boolean {
    available ??= activeWorkCgroup() !== null && systemdHere()
    return available
}

let ready: Promise<void> | null = null

function prepareOnce(): Promise<void> {
    ready ??= prepare().catch(err => {
        ready = null
        throw err
    })
    return ready
}

async function prepare(): Promise<void> {
    await asRoot(['install', '-d', '-m', '700', '-o', String(process.getuid!()), '-g', String(process.getgid!()), FILES_DIR])
    await asRoot(['install', '-d', '-m', '755', JOURNAL_CONF_DIR])
    await asRoot(['tee', join(JOURNAL_CONF_DIR, 'size.conf')], JOURNAL_CONF)
    await asRoot(['systemctl', 'set-property', '--runtime', SCRIPTS_PARENT_SLICE, `CPUWeight=${SCRIPTS_CPU_WEIGHT}`])
    await asRoot(['systemctl', 'set-property', '--runtime', SCRIPTS_SLICE, `MemoryMax=${scriptsMemoryMax(totalmem())}`, `MemorySwapMax=${WORK_SWAP_MAX}`, `TasksMax=${WORK_PIDS_MAX}`])
}

// `timeoutSec` 0: no limit.
export type ScriptLaunch = { runId: string; command: string; cwd: string; env: Record<string, string>; timeoutSec: number }

export function scriptFileText({ command, cwd, env, timeoutSec }: ScriptLaunch, shell: string = commandShell()): string {
    const run = [shell, ...shellArgs(shell, command)].map(shellQuote).join(' ')
    return [
        ...Object.entries(env)
            .filter(([name]) => /^[A-Za-z_]\w*$/.test(name))
            .map(([name, value]) => `export ${name}=${shellQuote(value)}`),
        `cd ${shellQuote(cwd)} || exit 1`,
        // systemd takes a SIGTERM for a clean end and would not start the script again: this shell stays
        // above the command and turns the signal, sent to either of them, into a failure.
        ...(timeoutSec === 0 ? [`trap 'exit ${TERMINATED_EXIT_CODE}' TERM INT HUP`, `${run} &`, 'wait $!'] : [`exec ${run}`]),
        '',
    ].join('\n')
}

export function launchArguments({ runId, timeoutSec }: Pick<ScriptLaunch, 'runId' | 'timeoutSec'>, { uid, gid }: { uid: number; gid: number }, shell: string = commandShell()): string[] {
    const properties = [
        // Its exit code stays readable until the engine took it, and what it left in the background stays up.
        'RemainAfterExit=yes',
        'KillMode=control-group',
        `TimeoutStopSec=${STOP_GRACE_SEC}`,
        `LogNamespace=${LOG_NAMESPACE}`,
        'LogRateLimitIntervalSec=0',
        'OOMPolicy=continue',
        `OOMScoreAdjust=${BACKGROUND_OOM_SCORE_ADJ}`,
        ...(timeoutSec === 0 ? ['Restart=on-failure', `RestartSec=${RESTART_DELAY_SEC}`, `StartLimitIntervalSec=${RESTART_WINDOW_SEC}`, `StartLimitBurst=${RESTART_BURST}`] : [`RuntimeMaxSec=${timeoutSec}`]),
    ]
    return ['--quiet', `--unit=${unitOf(runId)}`, `--description=Rerun script ${runId}`, `--slice=${SCRIPTS_SLICE}`, `--uid=${uid}`, `--gid=${gid}`, ...properties.map(property => `--property=${property}`), shell, fileOf(runId)]
}

// Throws only when nothing was started: the caller may then run the command another way.
export async function launchScriptUnit(launch: ScriptLaunch): Promise<void> {
    await prepareOnce()
    await writeFile(fileOf(launch.runId), scriptFileText(launch), { mode: 0o600 })
    try {
        await asRoot(['systemd-run', ...launchArguments(launch, { uid: process.getuid!(), gid: process.getgid!() })])
    } catch (err) {
        const started = await scriptUnits().then(
            units => units.has(launch.runId),
            () => true,
        )
        if (started) return
        await rm(fileOf(launch.runId), { force: true })
        throw err
    }
}

// `killed`: `status` is the number of a signal rather than an exit code.
export type ScriptUnit = { alive: boolean; timedOut: boolean; killed: boolean; status: number }

const UNIT_PROPERTIES = ['Id', 'ActiveState', 'SubState', 'Result', 'ExecMainCode', 'ExecMainStatus']
// ExecMainCode is the `si_code` of the SIGCHLD.
const CLD_EXITED = 1

export function parseScriptUnits(text: string): Map<string, ScriptUnit> {
    const units = new Map<string, ScriptUnit>()
    for (const block of text.split(/\n\s*\n/)) {
        const values = new Map(block.split('\n').map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)] as const))
        const id = values.get('Id')
        if (!id?.startsWith(SCRIPT_UNIT_PREFIX)) continue
        const code = Number(values.get('ExecMainCode'))
        units.set(id.slice(SCRIPT_UNIT_PREFIX.length, -'.service'.length), {
            alive: !['failed', 'inactive'].includes(values.get('ActiveState') ?? '') && values.get('SubState') !== 'exited',
            timedOut: values.get('Result') === 'timeout',
            killed: code > CLD_EXITED,
            status: Number(values.get('ExecMainStatus')),
        })
    }
    return units
}

export async function scriptUnits(): Promise<Map<string, ScriptUnit>> {
    return parseScriptUnits(await execute(['systemctl', 'show', `${SCRIPT_UNIT_PREFIX}*.service`, `--property=${UNIT_PROPERTIES.join(',')}`]))
}

type Watcher = { since: number; ended: (unit: ScriptUnit | null) => void }

const watchers = new Map<string, Watcher>()
let looking = false
let nextLook: NodeJS.Timeout | undefined

export function lookDelay(watchedSince: number[], now: number = Date.now()): number {
    return watchedSince.some(since => now - since < LOOK_CLOSELY_MS) ? LOOK_INTERVAL_MS : LOOK_INTERVAL_SETTLED_MS
}

async function look(): Promise<void> {
    if (looking) return
    looking = true
    clearTimeout(nextLook)
    // Only those asked for before the look: a unit started meanwhile may be missing from it.
    const asked = [...watchers]
    try {
        const units = await scriptUnits()
        for (const [runId, { ended }] of asked) {
            const unit = units.get(runId)
            if (unit?.alive) continue
            watchers.delete(runId)
            ended(unit ?? null)
        }
    } catch (err) {
        logger.warn({ err }, 'script units not read')
    }
    looking = false
    if (watchers.size > 0) nextLook = setTimeout(() => void look(), lookDelay([...watchers.values()].map(({ since }) => since))).unref()
}

// Resolves once the unit is over, null when it is gone without a trace.
export function scriptUnitEnd(runId: string): Promise<ScriptUnit | null> {
    return new Promise(resolve => {
        watchers.set(runId, { since: Date.now(), ended: resolve })
        void look()
    })
}

export async function stopScriptUnit(runId: string): Promise<void> {
    try {
        await asRoot(['systemctl', 'stop', unitOf(runId)])
    } catch (err) {
        logger.warn({ runId, err }, 'script unit did not stop, killing it')
        await asRoot(['systemctl', 'kill', '--signal=SIGKILL', unitOf(runId)]).catch(killError => logger.error({ runId, err: killError }, 'script unit could not be killed'))
    }
    const watcher = watchers.get(runId)
    if (!watcher) return
    watcher.since = Date.now()
    void look()
}

function stillPopulated(runId: string): boolean {
    try {
        return /^populated 1$/m.test(readFileSync(join(SCRIPTS_CGROUP, unitOf(runId), 'cgroup.events'), 'utf8'))
    } catch {
        return false
    }
}

// Forgets a unit that is over. What the command left running in the background keeps it up.
export async function clearScriptUnit(runId: string): Promise<void> {
    await rm(fileOf(runId), { force: true })
    if (stillPopulated(runId)) return
    // One or the other applies, whether it failed or ended well: the other one finds nothing to do.
    for (const action of ['stop', 'reset-failed']) await asRoot(['systemctl', action, unitOf(runId)]).catch(err => logger.debug({ runId, action, err }, 'script unit already forgotten'))
}

// The end of what it printed, over all its restarts.
export async function scriptUnitOutput(runId: string, maxChars: number): Promise<string> {
    await asRoot(['journalctl', `--namespace=${LOG_NAMESPACE}`, '--sync']).catch(err => logger.warn({ runId, err }, 'script journal not flushed'))
    const [command, ...args] = rootCommand(['journalctl', `--namespace=${LOG_NAMESPACE}`, `--unit=${unitOf(runId)}`, '--output=cat', '--quiet', '--no-pager', `--lines=${OUTPUT_LINES}`])
    return new Promise(resolve => {
        let output = ''
        const child = spawn(command!, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: COMMAND_TIMEOUT_MS })
        child.stdout.setEncoding('utf8')
        child.stdout.on('data', (chunk: string) => {
            output += chunk
            if (output.length > maxChars * 2) output = output.slice(-maxChars - 1)
        })
        child.on('error', err => {
            logger.warn({ runId, err }, 'script output not read')
            resolve(output)
        })
        child.on('close', () => resolve(output))
    })
}

const MANAGER = ['org.freedesktop.systemd1', '/org/freedesktop/systemd1', 'org.freedesktop.systemd1.Manager']

// The scope a process of a left command runs in, from its /proc/<pid>/cgroup.
export function leftScopeOf(procCgroup: string | null): string | null {
    return procCgroup?.match(new RegExp(`/(${LEFT_UNIT_PREFIX}\\d+\\.scope)`))?.[1] ?? null
}

// Moves a running process out of the engine's service, untouched. Alone: what it starts from then on is
// born beside it, and one child gone in between would have the whole move refused.
export async function moveOutOfEngine(pid: number): Promise<string> {
    await prepareOnce()
    const scope = `${LEFT_UNIT_PREFIX}${pid}.scope`
    const properties = [
        ['PIDs', 'au', '1', String(pid)],
        ['Slice', 's', SCRIPTS_SLICE],
        ['Description', 's', 'Command left running by a coworker'],
        ['TimeoutStopUSec', 't', String(STOP_GRACE_SEC * 1_000_000)],
        // systemd lets a running process join a unit only when it is delegated (`joinScope`).
        ['Delegate', 'b', 'true'],
    ]
    await asRoot(['busctl', 'call', ...MANAGER, 'StartTransientUnit', 'ssa(sv)a(sa(sv))', scope, 'fail', String(properties.length), ...properties.flat(), '0'])
    return scope
}

// What it had already started follows it, or the next restart of the engine stops it, and often the
// command with it. One that ended meanwhile is no loss.
export async function joinScope(scope: string, pids: number[]): Promise<void> {
    if (pids.length === 0) return
    const attach = (group: number[]) => asRoot(['busctl', 'call', ...MANAGER, 'AttachProcessesToUnit', 'ssau', scope, '', String(group.length), ...group.map(String)])
    try {
        await attach(pids)
    } catch {
        for (const pid of pids) {
            await attach([pid]).catch(err => {
                if (existsSync(`/proc/${pid}`)) throw err
            })
        }
    }
}

export async function stopScope(scope: string): Promise<void> {
    await asRoot(['systemctl', 'stop', scope])
}

// For a restore, which replaces the files they work on. A script with no limit starts again with the engine.
export async function stopEverythingBesideEngine(): Promise<void> {
    if (!existsSync(SCRIPTS_CGROUP) || !systemdHere()) return
    await asRoot(['systemctl', 'stop', SCRIPTS_SLICE])
    await asRoot(['systemctl', 'reset-failed', `${SCRIPT_UNIT_PREFIX}*`]).catch(err => logger.warn({ err }, 'failed script units not forgotten'))
}
