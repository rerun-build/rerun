import { existsSync } from 'node:fs'

// Models write bash (`${PIPESTATUS[0]}`, arrays, `<(…)`, `[[ ]]`), and `/bin/sh` is dash on Debian, where
// those lines failed (RER-1651). A machine without bash keeps the POSIX shell.
export function shellOf(exists: (path: string) => boolean): string {
    return exists('/bin/bash') ? '/bin/bash' : '/bin/sh'
}

let resolved: string | undefined

export function commandShell(): string {
    resolved ??= shellOf(existsSync)
    return resolved
}

// Started with a socket as its stdin (Node's `exec`), bash takes itself for a remote shell and runs
// /etc/bash.bashrc and ~/.bashrc before the command: a .bashrc a coworker rewrote would then run in
// every command of every coworker of the machine. dash takes no `--norc`.
export function shellArgs(shell: string, command: string): string[] {
    return shell.endsWith('bash') ? ['--norc', '-c', command] : ['-c', command]
}

// A word every POSIX shell reads back as it is.
export const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`
