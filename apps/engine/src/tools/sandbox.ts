import { resolve, relative, isAbsolute, sep, dirname, basename, join } from 'node:path'
import { lstat, readlink, realpath } from 'node:fs/promises'
import { workspaceDir } from '../config/paths.js'
import { isPathGone } from '../lib/errors.js'

const MAX_LINK_HOPS = 40

function assertInside(root: string, target: string, shown: string): void {
    const rel = relative(root, target)
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error(`Path escapes the root: ${shown}`)
}

// Textual only: enough for a cheap pre-check, not for an operation, since a symlink inside the root
// can point anywhere. The operations go through `resolveWithinReal`.
export function resolveWithin(root: string, path: string): string {
    const target = isAbsolute(path) ? path : resolve(root, path)
    assertInside(root, target, path)
    return target
}

// Where `path` lands once every symlink is followed, including the part that does not exist yet:
// the deepest existing ancestor goes through `realpath`, and a dangling link on the way is followed
// by hand so a write that would create its target is judged on where that target would be.
async function realpathExisting(path: string, hops = 0): Promise<string> {
    try {
        return await realpath(path)
    } catch (err) {
        if (!isPathGone(err)) throw err
    }
    const parent = dirname(path)
    if (parent === path) throw new Error(`Cannot resolve ${path}`)
    const candidate = join(await realpathExisting(parent, hops), basename(path))
    const info = await lstat(candidate).catch(() => null)
    if (!info?.isSymbolicLink()) return candidate
    if (hops >= MAX_LINK_HOPS) throw new Error(`Too many symbolic links: ${path}`)
    return realpathExisting(resolve(dirname(candidate), await readlink(candidate)), hops + 1)
}

export type ResolveRealOptions = {
    // Off for `rm` and `rename`, which act on a link itself and never on what it points to.
    followLast?: boolean
}

// Returns the textual path, not the real one: the caller still sees the link it was given (to write
// through it, to show it relative to the root), only now known to land inside the root. The check
// and the operation are two steps, so a link swapped in between is not caught: the files of a root
// belong to the one uid that runs the engine, this is defence in depth, not a boundary between users.
export async function resolveWithinReal(root: string, path: string, { followLast = true }: ResolveRealOptions = {}): Promise<string> {
    const target = resolveWithin(root, path)
    const realRoot = await realpathExisting(root)
    const real = followLast ? await realpathExisting(target) : join(await realpathExisting(dirname(target)), basename(target))
    assertInside(realRoot, real, path)
    return target
}

export function resolveInWorkspace(agentId: string, path: string): Promise<string> {
    return resolveWithinReal(workspaceDir(agentId), path)
}

// A power verb after `name.`, `).`, `].`, `?.`, `&.` or `->` is a method, `server.shutdown()` in a script,
// not the command of the machine (RER-2120). `/etc/rc.shutdown` and Python's `sh.shutdown()` read the same
// and pass too: this list stops a slip, it is not a jail.
const BLOCKED = [/\brm\s+-rf\s+\/(?:\s|$)/, /\bmkfs\b/, /(?<![\w)\]][?&]?\.|->)\b(shutdown|halt|poweroff|kexec)\b/, /\b(?:tel)?init\s+[06]\b/, /sysrq-trigger/, /\bdd\s+if=/, /:\(\)\s*\{/, /\bchown\s+-R\s+\//]

// Text a command reads as data (a heredoc body, a quoted sentence) is not run by this shell: a reply
// that mentions a trading halt is not `halt` (RER-1586). Handed to another shell, to an interpreter's
// inline code or to a command that runs its arguments, it is, so the whole command is read then.
// A shell or `env` reads on to the next one at most: that one reads the rest. A path piped into a shell
// is read from the last pipe before it.
const SHELL_WORD = String.raw`(?<![\w.-])(?:ba|z|da|k)?sh(?![\w.-])`
const ENV_WORD = String.raw`(?<![\w.-])env\b`
const RUNS_ITS_TEXT = new RegExp(
    [
        String.raw`${SHELL_WORD}(?:(?!${SHELL_WORD})[^\n|;&])*(?:<<|\s-\w*c\b)`,
        String.raw`\|\s*(?:sudo\s+)?(?:[^\s|]*\/)?(?:ba|z|da|k)?sh(?![\w.-])`,
        String.raw`(?<![\w.-])(?:sudo|doas|su|ssh|eval|exec|xargs|nohup|trap|watch)(?![\w.-])`,
        String.raw`\s-exec(?:dir)?\b`,
        String.raw`${ENV_WORD}(?:(?!${ENV_WORD})[^\n|;&])*\s(?:-\w*S\b|--split-string\b)`,
        String.raw`(?<![\w.-])(?:python[\d.]*|node|perl|ruby|php)(?:\s+-[A-Za-z]+)*?(?:\s+-(?:-eval|[A-Za-z]*[ceE])\b|\s+-(?=\s|$)|\s*<<)`,
    ].join('|'),
)
// Inside double quotes or an unquoted heredoc, the shell still runs `$(…)` and backticks.
const RUNS_A_COMMAND = /\$\(|`/
const ENDS_A_WORD = /[\s;|&<>()]/

type Heredoc = { delimiter: string; stripTabs: boolean; literal: boolean }

function commandTextToCheck(command: string): string {
    const text = withoutData(command)
    return RUNS_ITS_TEXT.test(text) ? command : text
}

// A quoted string is data only when it holds a sentence: a single quoted word ("halt") may be the
// command itself. Whatever cannot be read for sure (a quote never closed, a heredoc without its end
// line) is kept, so it is still checked.
function withoutData(command: string): string {
    let text = ''
    let heredocs: Heredoc[] = []
    let i = 0
    while (i < command.length) {
        const char = command[i]
        const operator = char === '<' ? heredocOperator(command, i) : null
        if (char === '\\') {
            text += command.slice(i, i + 2)
            i += 2
        } else if (char === "'" || char === '"') {
            const end = closingQuote(command, i, isAnsiCQuote(command, i))
            if (end < 0) return text + command.slice(i)
            const inside = command.slice(i + 1, end)
            const isData = /\s/.test(inside) && (char === "'" || !RUNS_A_COMMAND.test(inside))
            text += isData ? char + char : command.slice(i, end + 1)
            i = end + 1
        } else if (command.startsWith('((', i)) {
            const end = command.indexOf('))', i + 2)
            const next = end < 0 ? command.length : end + 2
            text += command.slice(i, next)
            i = next
        } else if (operator) {
            heredocs.push(operator.heredoc)
            text += command.slice(i, operator.end)
            i = operator.end
        } else if (char === '\n' && heredocs.length > 0) {
            text += '\n'
            const bodies = heredocBodies(command, i + 1, heredocs)
            if (!bodies) return text + command.slice(i + 1)
            text += bodies.kept
            i = bodies.end
            heredocs = []
        } else {
            text += char
            i++
        }
    }
    return text
}

// bash reads `$'…'` with its escapes: `\'` does not close it.
function isAnsiCQuote(command: string, start: number): boolean {
    return command[start] === "'" && command[start - 1] === '$' && command[start - 2] !== '\\'
}

function closingQuote(command: string, start: number, escapes = command[start] === '"'): number {
    const quote = command[start]
    for (let i = start + 1; i < command.length; i++) {
        if (escapes && command[i] === '\\') i++
        else if (command[i] === quote) return i
    }
    return -1
}

// `<<<` is a here-string, a single word: only `<<` and `<<-` open a heredoc.
function heredocOperator(command: string, start: number): { heredoc: Heredoc; end: number } | null {
    if (!command.startsWith('<<', start) || command[start - 1] === '<' || command[start + 2] === '<') return null
    let i = start + 2
    const stripTabs = command[i] === '-'
    if (stripTabs) i++
    while (command[i] === ' ' || command[i] === '\t') i++
    let delimiter = ''
    let literal = false
    while (i < command.length && !ENDS_A_WORD.test(command[i])) {
        const char = command[i]
        if (char === "'" || char === '"') {
            const end = closingQuote(command, i)
            if (end < 0) return null
            delimiter += command.slice(i + 1, end)
            literal = true
            i = end + 1
        } else if (char === '\\') {
            delimiter += command[i + 1] ?? ''
            literal = true
            i += 2
        } else {
            delimiter += char
            i++
        }
    }
    return delimiter ? { heredoc: { delimiter, stripTabs, literal }, end: i } : null
}

// An end line read with blanks around it stops a body earlier than the shell would: more is checked,
// never less.
function heredocBodies(command: string, start: number, heredocs: Heredoc[]): { kept: string; end: number } | null {
    let kept = ''
    let lineStart = start
    for (const heredoc of heredocs) {
        let body = ''
        for (;;) {
            if (lineStart >= command.length) return null
            const newline = command.indexOf('\n', lineStart)
            const lineEnd = newline < 0 ? command.length : newline
            const line = command.slice(lineStart, lineEnd)
            lineStart = lineEnd + 1
            if ((heredoc.stripTabs ? line.replace(/^\t+/, '') : line).trim() === heredoc.delimiter) break
            body += `${line}\n`
        }
        if (!heredoc.literal && RUNS_A_COMMAND.test(body)) kept += body
    }
    return { kept, end: Math.min(lineStart, command.length) }
}

export function assertCommandAllowed(command: string): void {
    const text = commandTextToCheck(command)
    for (const pattern of BLOCKED) {
        const matched = pattern.exec(text)?.[0]
        if (matched) throw new Error(`Command blocked by policy: ${command}\nMatched: ${matched}`)
    }
}
