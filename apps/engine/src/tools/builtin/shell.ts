import { execFile, type ExecFileOptions } from 'node:child_process'
import { promisify } from 'node:util'
import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { assertCommandAllowed } from '../sandbox.js'
import { agentProcessEnv } from '../../agents/process-env.js'
import { childProcessEnv } from '../../lib/child-env.js'
import { commandShell, shellArgs } from '../../lib/command-shell.js'
import { HostBreaker, hostsOf, httpFailureInOutput, networkFailureInCommand, withHostBreaker, type HostAttempt } from '../host-breaker.js'
import type { RunContext } from '../../runtime/context.js'
import { diskIsShortNow, workOomKills } from '../../runtime/resources/monitor.js'
import { DISK_FULL_MESSAGE, mentionsDiskFull } from '../../runtime/resources/disk.js'
import { activeWorkCgroup } from '../../runtime/resources/cgroups.js'
import { authorMetadata, sendNotification } from '../../runtime/notify.js'
import { guardBrainSkills } from '../../skills/brain.js'
import { logger } from '../../lib/logger.js'

export type ShellRunner = (command: string, options: ExecFileOptions & { shell: string }) => Promise<{ stdout: string; stderr: string }>

const execFileAsync = promisify(execFile)

const runInShell: ShellRunner = async (command, { shell, ...options }) => {
    const { stdout, stderr } = await execFileAsync(shell, shellArgs(shell, command), { ...options, encoding: 'utf8' })
    return { stdout, stderr }
}

type ShellError = { stdout?: string; stderr?: string; message: string; code?: number | string; killed?: boolean; signal?: string }

export function shellTools(ctx: RunContext, run: ShellRunner = runInShell): ToolSet {
    const { cwd, env: agentEnv } = agentProcessEnv(ctx.agent)
    const env = childProcessEnv(agentEnv)
    const breaker = ctx.hostBreaker ?? new HostBreaker()
    return {
        shell_exec: tool({
            description: 'Run a shell command in the coworker workspace, the working directory (pwd), whose absolute path is in $RERUN_WORKSPACE. Use it to inspect your workspace, run scripts and install what you need: pip install <lib>, sudo apt-get update && sudo apt-get install -y <pkg>. Your files live here, not under install paths like /opt/rerun.',
            inputSchema: z.object({
                command: z.string().describe('The shell command to execute'),
                timeoutMs: z.number().int().positive().max(600_000).default(120_000),
            }),
            execute: async ({ command, timeoutMs }) => {
                assertCommandAllowed(command)
                // What was already changed before this command is put back unnamed: only what changes
                // while it runs is this coworker's.
                await guardBrainSkills().catch(err => logger.warn({ err, agent: ctx.agent.id }, 'brain skills: checking for changes before a command failed'))
                const output = await withHostBreaker(breaker, hostsOf(command), async (): Promise<HostAttempt> => {
                    const oomKillsBefore = workOomKills()
                    try {
                        const { stdout, stderr } = await run(command, { shell: commandShell(), cwd, env, timeout: timeoutMs, maxBuffer: 10_000_000, signal: ctx.abortSignal })
                        const text = `${stdout}${stderr ? `\n[stderr]\n${stderr}` : ''}`.slice(0, 50_000) || '(no output)'
                        return { text, failed: httpFailureInOutput(`${stdout}\n${stderr}`) }
                    } catch (e) {
                        if (ctx.abortSignal?.aborted) throw e
                        const err = e as ShellError
                        const timedOut = err.killed === true && err.signal === 'SIGTERM'
                        const outOfMemory = !timedOut && killedForMemory(err, oomKillsBefore)
                        const head = timedOut ? `Command timed out after ${Math.round(timeoutMs / 1000)} s and was killed` : outOfMemory ? memoryFullMessage() : `Command failed: ${err.message}`
                        const output = `${err.stdout ?? ''}\n${err.stderr ?? ''}`
                        const failed = timedOut || networkFailureInCommand({ command, exitCode: err.code, output }) ? true : null
                        if (mentionsDiskFull(output) && diskIsShortNow()) return { text: `${DISK_FULL_MESSAGE}\n${head}\n${output}`.slice(0, 50_000), failed }
                        return { text: `${head}\n${output}`.slice(0, 50_000), failed }
                    }
                })
                return `${output}${await undoBrainSkillChanges(ctx)}`
            },
        }),
    }
}

// The shell runs as the engine's user, so it can write into the skills of the Brain: what the command
// changed there is put back at once, the coworker is told why and the people are warned.
async function undoBrainSkillChanges(ctx: RunContext): Promise<string> {
    const name = ctx.agent.config?.name ?? ctx.agent.id
    const shown = ctx.agent.config?.displayName?.trim() || name
    const undone = await guardBrainSkills(`agent:${name}`).catch(err => {
        logger.warn({ err, agent: ctx.agent.id }, 'brain skills: checking for changes made from the shell failed')
        return null
    })
    if (!undone || (undone.skills.length === 0 && !undone.meta)) return ''
    const what = [undone.skills.length > 0 && `the Brain skill${undone.skills.length === 1 ? '' : 's'} ${undone.skills.map(slug => `"${slug}"`).join(', ')}`, undone.meta && 'who uses and edits the skills of the Brain'].filter(Boolean).join(' and ')
    await sendNotification({
        kind: 'info',
        agentId: ctx.agent.id,
        sessionId: ctx.sessionId,
        runId: ctx.runId ?? null,
        message: `${shown} changed ${what} from its shell, outside the Brain. The change was undone.`,
        metadata: ctx.author ? authorMetadata(ctx.author) : null,
    }).catch(err => logger.warn({ err, agent: ctx.agent.id }, 'brain skills: warning about a change made from the shell failed'))
    return `\n\n[The skills of the Brain are read-only from the shell: your change to ${what} was undone. Change a skill you may edit with skill_edit, skill_update or skill_write_file; otherwise ask a person.]`
}

// The kernel kills with SIGKILL, and the counter of work/ moved while the command ran. A shell kills
// the child, not itself: its exit code is then 128 + 9.
function killedForMemory(err: ShellError, oomKillsBefore: number | null): boolean {
    if (oomKillsBefore === null) return false
    if (err.signal !== 'SIGKILL' && err.code !== 137) return false
    return (workOomKills() ?? 0) > oomKillsBefore
}

export function memoryFullMessage(): string {
    const limit = activeWorkCgroup()?.memoryMax
    const gb = limit ? ` (limit ${(limit / 1024 ** 3).toFixed(1)} GB)` : ''
    return `Command stopped: the memory of the machine is full${gb}. Free some memory (close a browser, stop a long-running process) or split the work into smaller steps.`
}
