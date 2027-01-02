import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { MAX_TERMINALS, servePty, type PtyModule, type TerminalSize } from '@rerun/contracts'
import { childProcessEnv } from '../lib/child-env.js'
import { commandShell } from '../lib/command-shell.js'
import { logger } from '../lib/logger.js'
import { INTERACTIVE_ENV } from '../runtime/resources/cgroups.js'
import type { OpenedTerminal, TerminalEvents } from './types.js'

let loaded: PtyModule | null | undefined

// A native module: a system it was not built for runs the engine without it.
function ptyModule(): PtyModule | null {
    if (loaded !== undefined) return loaded
    try {
        loaded = createRequire(import.meta.url)('@lydell/node-pty') as PtyModule
    } catch (err) {
        logger.warn({ err }, 'node-pty did not load: no terminal on this machine')
        loaded = null
    }
    return loaded
}

export const machineShellAvailable = (): boolean => process.platform !== 'win32' && ptyModule() !== null

let open = 0

export function openMachineShell(size: TerminalSize, { output, exited }: TerminalEvents): OpenedTerminal {
    const pty = ptyModule()
    if (!pty) throw new Error('this machine cannot open a terminal')
    if (open >= MAX_TERMINALS) throw new Error(`this machine already has ${MAX_TERMINALS} terminals open`)
    const shell = commandShell()
    const env = childProcessEnv({}, { LANG: process.env.LANG || 'C.UTF-8', COLORTERM: 'truecolor', ...INTERACTIVE_ENV })
    const child = pty.spawn(shell, [], { ...size, name: 'xterm-256color', cwd: homedir(), env })
    open += 1
    const handle = servePty(child, {
        output,
        exited: exitCode => {
            open -= 1
            exited({ exitCode, reason: 'ended' })
        },
    })
    return { title: shell.slice(shell.lastIndexOf('/') + 1), handle }
}
