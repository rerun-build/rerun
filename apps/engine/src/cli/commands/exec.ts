import { execFileSync } from 'node:child_process'

export function run(command: string, args: string[], options: { cwd?: string; input?: string } = {}): void {
    process.stdout.write(`\n$ ${command} ${args.join(' ')}\n`)
    execFileSync(command, args, { stdio: options.input === undefined ? 'inherit' : ['pipe', 'inherit', 'inherit'], cwd: options.cwd, input: options.input })
}

export function hasCommand(command: string): boolean {
    try {
        execFileSync('command', ['-v', command], { stdio: 'ignore', shell: '/bin/sh' })
        return true
    } catch {
        return false
    }
}

export function canSudo(): boolean {
    try {
        execFileSync('sudo', ['-n', 'true'], { stdio: 'ignore' })
        return true
    } catch {
        return false
    }
}

export const isRoot = (): boolean => process.getuid?.() === 0

// Directly as root, through a non-interactive sudo otherwise. Callers check `canSudo()` first.
export const rootCommand = (command: string[]): string[] => (isRoot() ? command : ['sudo', '-n', ...command])

export function asRoot(command: string[], input?: string): void {
    const [file, ...args] = rootCommand(command)
    run(file!, args, { input })
}
