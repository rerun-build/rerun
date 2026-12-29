// What a command on a linked computer runs, read the way the approvals need it: the programs it
// starts, and whether it hides what it runs. Shared by the engine, which decides, and the card, which
// offers "Always allow". It reads, it never runs anything: a command it cannot read is opaque, and an
// opaque command always asks.

export type CommandShell = 'posix' | 'powershell'

export type CommandAnalysis = {
    // The programs it starts, in order, without repeats: `ffmpeg`, `python3`.
    programs: string[]
    // It runs something the reading cannot see: a substitution, a string handed to another shell,
    // a program that starts other programs (xargs, find -exec, env…), a variable set for it, a program
    // named by its path.
    opaque: boolean
    // One of the programs runs any code it is given (python, node…): allowing it allows anything.
    interpreter: boolean
}

// Programs that start other programs from their arguments: allowing them would allow anything.
const RELAYS = new Set([
    'sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh', 'cmd', 'powershell', 'pwsh', 'xargs', 'env', 'nohup', 'time', 'nice', 'renice', 'timeout', 'watch', 'exec', 'eval', 'source', '.',
    'parallel', 'ssh', 'start', 'start-process', 'invoke-command', 'invoke-expression', 'iex', 'start-job', 'osascript', 'open', 'script', 'su', 'sudo', 'doas', 'runas', 'stdbuf', 'unbuffer',
    'flock', 'chroot', 'strace', 'gdb', 'busybox', 'command', 'builtin', 'call', 'wsl', 'launchctl', 'systemd-run', 'at', 'crontab', 'schtasks', 'make', 'npx', 'pnpx', 'bunx', 'uvx', 'pipx',
])

// Programs that run any code they are given. Git is one: the config and the hooks of a repository,
// files a coworker can write in the working folder, make a plain `git status` run a command.
const INTERPRETERS = new Set(['python', 'python3', 'python2', 'py', 'node', 'nodejs', 'deno', 'bun', 'ruby', 'perl', 'php', 'lua', 'luajit', 'rscript', 'r', 'julia', 'java', 'jshell', 'groovy', 'scala', 'kotlin', 'swift', 'dotnet', 'awk', 'gawk', 'tclsh', 'wish', 'git'])

// The global options of git that take their value in the next word, so the subcommand comes after it.
const GIT_GLOBALS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--list-cmds', '--attr-source'])
// Options that hand git a program or a config, wherever they stand: `-c` sets core.fsmonitor or an alias,
// `--git-dir` reads the config of a repository the coworker wrote. git takes none of these by a shorter name.
const GIT_OPAQUE_ANYWHERE = /^(-c|--exec-path|--git-dir|--config-env)/
// The same, for the long options git also reads from a start of their name (`--conf`, `--receive=`).
const GIT_OPAQUE_LONG = ['config', 'upload-pack', 'receive-pack']
// The subcommands that run any command given to them, or one their config names.
const GIT_RUNS_ANYTHING = new Set(['filter-branch', 'send-email', 'instaweb', 'fetch-pack', 'send-pack', 'remote-ext', 'remote-fd', 'for-each-repo', 'daemon'])
const GIT_CONFIG_WRITES = ['add', 'replace-all', 'unset', 'unset-all', 'rename-section', 'remove-section', 'edit']
const GIT_CONFIG_READS = /^(--get(-all|-regexp|-urlmatch|-color|-colorbool)?|--list|-l)$/

// git reads a long option from any unambiguous start of its name (`--exe` is `--exec`), and a short
// one inside a group (`-ix` is `-i -x`, `-5O` is `-5 -O`). Reading too wide only asks.
function gitOption(token: string, short: string | null, long: string[]): boolean {
    if (short && new RegExp(`^-[A-Za-z0-9]*${short}`).test(token)) return true
    if (!token.startsWith('--')) return false
    const name = token.slice(2).split('=')[0]!
    return name.length > 0 && long.some(option => option.startsWith(name))
}

// A git `config` that writes: everything but a read (`--get`, `--list`, `get`, `list`, one key alone).
// What follows `--` is a key or a value, even when it starts with a dash.
function gitConfigWrites(args: string[]): boolean {
    const end = args.indexOf('--')
    const options = end < 0 ? args : args.slice(0, end)
    if (options.some(arg => gitOption(arg, 'e', GIT_CONFIG_WRITES))) return true
    const positionals = [...options.filter(arg => !arg.startsWith('-')), ...(end < 0 ? [] : args.slice(end + 1))]
    if (positionals[0] === 'get' || positionals[0] === 'list') return false
    if (options.some(arg => GIT_CONFIG_READS.test(arg))) return false
    return positionals.length !== 1 || ['set', 'unset', 'edit', 'rename-section', 'remove-section'].includes(positionals[0]!)
}

// A git command that runs a command it is handed, or reads a config that can name one.
function gitRunsCode(words: string[]): boolean {
    if (words.some(word => GIT_OPAQUE_ANYWHERE.test(word) || gitOption(word, null, GIT_OPAQUE_LONG))) return true
    let at = 0
    while (at < words.length && words[at]!.startsWith('-')) at += GIT_GLOBALS_WITH_VALUE.has(words[at]!) ? 2 : 1
    const subcommand = words[at]
    const args = words.slice(at + 1)
    const has = (short: string | null, ...long: string[]) => args.some(arg => gitOption(arg, short, long))
    switch (subcommand) {
        case undefined:
            return false
        case 'rebase':
            return has('x', 'exec')
        case 'bisect':
            return args[0] === 'run'
        case 'difftool':
            return has('x', 'extcmd')
        case 'grep':
            return has('O', 'open-files-in-pager')
        case 'submodule':
            return args.includes('foreach')
        case 'config':
            return gitConfigWrites(args)
        case 'clone':
            return has('u', 'upload-pack', 'template')
        case 'ls-remote':
            return has('u', 'upload-pack', 'exec')
        case 'fetch':
        case 'pull':
            return has(null, 'upload-pack')
        case 'push':
            return has(null, 'receive-pack', 'exec')
        case 'archive':
            return has(null, 'exec')
        case 'init':
            return has(null, 'template')
        default:
            return GIT_RUNS_ANYTHING.has(subcommand)
    }
}

// PowerShell's own names for programs people know by their Unix name, and the other way round.
const POWERSHELL_ALIASES: Record<string, string> = {
    ls: 'get-childitem', dir: 'get-childitem', gci: 'get-childitem', cat: 'get-content', gc: 'get-content', type: 'get-content', cp: 'copy-item', copy: 'copy-item', cpi: 'copy-item',
    mv: 'move-item', move: 'move-item', mi: 'move-item', rm: 'remove-item', del: 'remove-item', erase: 'remove-item', rd: 'remove-item', rmdir: 'remove-item', ri: 'remove-item',
    echo: 'write-output', write: 'write-output', cd: 'set-location', sl: 'set-location', chdir: 'set-location', pwd: 'get-location', gl: 'get-location', mkdir: 'new-item', md: 'new-item', ni: 'new-item',
    ps: 'get-process', gps: 'get-process', kill: 'stop-process', spps: 'stop-process', curl: 'invoke-webrequest', wget: 'invoke-webrequest', iwr: 'invoke-webrequest', irm: 'invoke-restmethod',
    sort: 'sort-object', select: 'select-object', where: 'where-object', '?': 'where-object', '%': 'foreach-object', foreach: 'foreach-object', saps: 'start-process', sajb: 'start-job', icm: 'invoke-command',
}

// A substitution or a string run as code: the reading stops there.
// `${ cmd; }` and `${| cmd; }` run a command too (bash 5.3, ksh).
const POSIX_OPAQUE = [/\$\(/, /`/, /<\(/, />\(/, /\beval\b/, /\$\{[\s|]/]
const POWERSHELL_OPAQUE = [/\$\(/, /\biex\b/i, /invoke-expression/i, /&\s*\{/, /\[scriptblock\]/i, /-encodedcommand\b/i, /-enc\b/i, /\.invoke\(/i, /add-type\b/i]

// `quoted` says the word opened on a quote: `"FOO=1"` is a program name, `FOO="x y"` an assignment.
type Token = { text: string; quoted: boolean }

// PowerShell reads the curly quotes as plain quotes, so `'‘…'` and `"“…"` delimit a string.
const FANCY_SINGLE_QUOTES = /[\u2018\u2019\u201a\u201b]/g
const FANCY_DOUBLE_QUOTES = /[\u201c\u201d\u201e]/g
const foldFancyQuotes = (command: string, shell: CommandShell): string => (shell === 'powershell' ? command.replace(FANCY_SINGLE_QUOTES, "'").replace(FANCY_DOUBLE_QUOTES, '"') : command)

// `$'…'` reads its backslash escapes (bash, zsh), so `\'` does not close it. Only an odd run of `$`
// opens one, its first not escaped: `$$` is the process id, and the quote after it a plain one.
function isAnsiCQuote(command: string, quoteAt: number): boolean {
    if (command[quoteAt] !== "'") return false
    let at = quoteAt - 1
    let dollars = 0
    while (at >= 0 && command[at] === '$') {
        dollars++
        at--
    }
    let backslashes = 0
    while (at >= 0 && command[at] === '\\') {
        backslashes++
        at--
    }
    return (dollars - (backslashes % 2)) % 2 === 1
}

// A `#` opens a comment only where every shell agrees it does: at the start, after a space, a tab, a new
// line or an operator. PowerShell also ends a line, and so a comment, on a lone `\r`.
const commentOpensAfter = (before: string | undefined, shell: CommandShell): boolean => before === undefined || /[ \t\n;&|]/.test(before) || (shell === 'powershell' && before === '\r')

function commentEnd(command: string, start: number, shell: CommandShell): number {
    const ends = (shell === 'powershell' ? ['\n', '\r'] : ['\n']).map(end => command.indexOf(end, start)).filter(at => at >= 0)
    return ends.length > 0 ? Math.min(...ends) : command.length
}

// What PowerShell reads as a blank and JavaScript's `\s` does not.
const isBlank = (char: string, shell: CommandShell): boolean => /\s/.test(char) || (shell === 'powershell' && char === '\u0085')

// The index of the quote that closes the one at `start`, or -1. A double quote and an ANSI-C single
// quote read `\` as an escape; a plain single quote does not.
function quoteEnd(command: string, start: number, escapes: boolean): number {
    const quote = command[start]
    for (let i = start + 1; i < command.length; i++) {
        if (escapes && command[i] === '\\') i++
        else if (command[i] === quote) return i
    }
    return -1
}

const SIMPLE_ESCAPES: Record<string, string> = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?', '`': '`' }

// What bash would put in memory for a `$'…'` body: its escapes turned into their characters, so
// `\x73hutdown` reads as `shutdown`. An unknown escape keeps its character.
function decodeAnsiC(body: string): string {
    let out = ''
    for (let i = 0; i < body.length; i++) {
        if (body[i] !== '\\' || i + 1 >= body.length) {
            out += body[i]
            continue
        }
        const next = body[i + 1]!
        if (next === 'x') {
            const hex = /^[0-9a-fA-F]{1,2}/.exec(body.slice(i + 2))?.[0]
            if (hex) { out += String.fromCharCode(parseInt(hex, 16)); i += 1 + hex.length; continue }
        }
        if (next === 'u' || next === 'U') {
            const width = next === 'u' ? 4 : 8
            const hex = new RegExp(`^[0-9a-fA-F]{1,${width}}`).exec(body.slice(i + 2))?.[0]
            if (hex) { out += String.fromCodePoint(parseInt(hex, 16)); i += 1 + hex.length; continue }
        }
        if (next >= '0' && next <= '7') {
            const oct = /^[0-7]{1,3}/.exec(body.slice(i + 1))![0]
            out += String.fromCharCode(parseInt(oct, 8) & 0xff)
            i += oct.length
            continue
        }
        out += SIMPLE_ESCAPES[next] ?? next
        i += 1
    }
    return out
}

type Segmented = { segments: Token[][]; opaque: boolean }

// The command cut into its simple commands (on `|`, `||`, `&&`, `;`, `&`, a new line), each into
// words, quotes kept together and taken off. Null when a quote is left open: it cannot be read.
// `opaque` when a construct reads differently from one shell to the next, so the programs cannot be
// trusted: `\'` inside single quotes (a literal then the closing quote in POSIX, an escaped quote in fish)
// or inside `$'…'` (where dash and fish close earlier), a heredoc or a here-string (its body is text, not
// code, and a quote in it would shift every word after), a `#` some shells read as a comment and others
// not, a `(` glued to a word (a zsh glob qualifier, which can run code).
function segmentsOf(rawCommand: string, shell: CommandShell): Segmented | null {
    const command = foldFancyQuotes(rawCommand, shell)
    const segments: Token[][] = [[]]
    let word = ''
    let quoted = false
    let inWord = false
    let quote: '"' | "'" | null = null
    let ansiC = false
    let opaque = false
    const endWord = () => {
        if (inWord) segments[segments.length - 1]!.push({ text: word, quoted })
        word = ''
        quoted = false
        inWord = false
    }
    const endSegment = () => {
        endWord()
        if (segments[segments.length - 1]!.length > 0) segments.push([])
    }
    for (let i = 0; i < command.length; i++) {
        const char = command[i]!
        if (quote) {
            if (ansiC) {
                if (char === '\\' && command[i + 1] === "'") opaque = true
                if (char === '\\' && i + 1 < command.length) word += command[++i]
                else if (char === "'") { quote = null; ansiC = false }
                else word += char
                continue
            }
            if (char === quote) quote = null
            else if (char === '\\' && quote === '"' && shell === 'posix' && i + 1 < command.length) word += command[++i]
            else if (char === '`' && quote === '"' && shell === 'powershell' && i + 1 < command.length) word += command[++i]
            // fish reads only `\\` and `\'` as escapes inside single quotes: a pair of backslashes closes
            // nothing in either reading, a backslash before the quote does in one only.
            else if (char === '\\' && quote === "'" && shell === 'posix' && command[i + 1] === '\\') word += command[i] + command[++i]
            else {
                if (char === '\\' && quote === "'" && shell === 'posix' && command[i + 1] === "'") opaque = true
                word += char
            }
            continue
        }
        // A `#` that starts a word runs to the end of the line; `<# … #>` is a PowerShell block comment.
        if (shell === 'powershell' && char === '<' && command[i + 1] === '#') {
            endWord()
            const end = command.indexOf('#>', i + 2)
            i = (end < 0 ? command.length : end + 2) - 1
            continue
        }
        if (char === '#') {
            if (!inWord && commentOpensAfter(command[i - 1], shell)) {
                i = commentEnd(command, i, shell) - 1
                continue
            }
            if (!inWord) opaque = true
        }
        if (shell === 'posix' && char === '<' && command[i + 1] === '<' && command[i + 2] !== '<' && command[i - 1] !== '<') opaque = true
        if (shell === 'powershell' && char === '@' && (command[i + 1] === "'" || command[i + 1] === '"')) opaque = true
        if (char === '"' || char === "'") {
            quote = char
            ansiC = char === "'" && isAnsiCQuote(command, i)
            if (!inWord) quoted = true
            inWord = true
            continue
        }
        if (char === '\\' && shell === 'posix' && i + 1 < command.length) {
            word += command[++i]
            inWord = true
            continue
        }
        if (char === '`' && shell === 'powershell' && i + 1 < command.length) {
            word += command[++i]
            inWord = true
            continue
        }
        if (char === '|' || char === ';' || char === '\n' || char === '\r') {
            endSegment()
            if (command[i + 1] === '|' && char === '|') i++
            continue
        }
        // `2>&1`, `>&2`, `&>file`: a redirection, not a second command.
        if (char === '&' && (/[<>]$/.test(word) || command[i + 1] === '>')) {
            word += char
            inWord = true
            continue
        }
        if (char === '&') {
            endSegment()
            if (command[i + 1] === '&') i++
            continue
        }
        if (char === '(' || char === ')') {
            if (char === '(' && inWord && shell === 'posix') opaque = true
            endSegment()
            continue
        }
        // `{ cmd; }` groups commands; `${HOME}` and `{a,b}.mp4` are part of a word.
        if (char === '{' || char === '}') {
            const alone = shell === 'powershell' || (!inWord && (char === '}' || i + 1 >= command.length || /\s/.test(command[i + 1]!)))
            if (alone) {
                endSegment()
                continue
            }
        }
        if (isBlank(char, shell)) {
            endWord()
            continue
        }
        word += char
        inWord = true
    }
    if (quote) return null
    endWord()
    return { segments: segments.filter(segment => segment.length > 0), opaque }
}

// The text a real shell would run, for the never-run list (command-policy.ts): the `$'…'` escapes
// decoded, the quotes removed, a quoted string of several words turned into one neutral word as the data
// it is (`~/"Old Projects"` is not `~/`), the comments dropped. Not a parser — a conservative reveal, so an encoded `shutdown` or a spliced
// `s''udo` no longer hides from a plain pattern.
export function decodeCommandForScan(command: string, shell: CommandShell = 'posix'): string {
    const src = foldFancyQuotes(command, shell)
    let out = ''
    for (let i = 0; i < src.length; i++) {
        const char = src[i]!
        if (char === '\\' && shell === 'posix' && i + 1 < src.length) { out += src[++i]; continue }
        if (char === '`' && shell === 'powershell' && i + 1 < src.length) { out += src[++i]; continue }
        if (shell === 'powershell' && char === '<' && src[i + 1] === '#') {
            const end = src.indexOf('#>', i + 2)
            i = (end < 0 ? src.length : end + 2) - 1
            continue
        }
        if (char === '#' && commentOpensAfter(src[i - 1], shell)) {
            const end = commentEnd(src, i, shell)
            if (end >= src.length) break
            out += '\n'
            i = end
            continue
        }
        if (char === '"' || char === "'") {
            const ansi = shell === 'posix' && isAnsiCQuote(src, i)
            if (ansi) out = out.slice(0, -1) // drop the `$` that opened `$'…'`: it is syntax, not output
            const end = quoteEnd(src, i, ansi || char === '"')
            if (end < 0) { out += src.slice(i); break }
            const inside = src.slice(i + 1, end)
            const decoded = ansi ? decodeAnsiC(inside) : char === '"' ? inside.replace(/\\(["$`\\])/g, '$1') : inside
            out += /\s/.test(decoded) ? '_' : decoded
            i = end
            continue
        }
        out += char
    }
    return out
}

const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
const REDIRECTION = /^(?:\d*[<>]|&>)/
// The operator alone, its file in the next word: `> out.txt`, `2>> log`, `<<< text`.
const BARE_REDIRECTION = /^(?:\d*(?:>>?|>\||<<?<?|<>|[<>]&)|&>>?)$/

// The words of a simple command once its redirections are taken off. Without this `> ffmpeg rm x`
// would read as ffmpeg, the file, instead of rm, the program.
function commandWords(segment: Token[]): Token[] {
    const words: Token[] = []
    for (let i = 0; i < segment.length; i++) {
        const token = segment[i]!
        if (token.quoted || !REDIRECTION.test(token.text)) words.push(token)
        else if (BARE_REDIRECTION.test(token.text)) i++
    }
    return words
}

// The name a program is allowed under: its file name, lower case, without the extension Windows adds.
export function programName(word: string, shell: CommandShell = 'posix'): string {
    const base = word.split(/[\\/]/).pop() ?? word
    const lower = base.toLowerCase()
    const name = shell === 'powershell' || /\.(exe|cmd|bat|com|ps1)$/.test(lower) ? lower.replace(/\.(exe|cmd|bat|com|ps1)$/, '') : lower
    return shell === 'powershell' ? (POWERSHELL_ALIASES[name] ?? name) : name
}

// A command that runs sudo, the one way a linked computer lends its administrator rights. The engine
// refuses it unless the computer offers `admin`; the desktop app hands the password only to such a command.
const SUDO = /(?:^|[\s;&|(`$])sudo\b/i

export const asksForSudo = (command: string): boolean => SUDO.test(command)

export const isInterpreterProgram = (program: string): boolean => INTERPRETERS.has(program.toLowerCase())

export function analyzeCommand(command: string, shell: CommandShell = 'posix'): CommandAnalysis {
    const read = segmentsOf(command, shell)
    if (!read) return { programs: [], opaque: true, interpreter: false }
    const { segments } = read
    const opaquePatterns = shell === 'powershell' ? POWERSHELL_OPAQUE : POSIX_OPAQUE
    let opaque = read.opaque || opaquePatterns.some(pattern => pattern.test(command))
    const programs: string[] = []
    for (const segment of segments) {
        const words = commandWords(segment)
        const at = words.findIndex(token => !(shell === 'posix' && !token.quoted && ENV_ASSIGNMENT.test(token.text)))
        // A variable set for the command, or for the ones after it, changes what a program runs
        // (PATH, GIT_SSH_COMMAND, LD_PRELOAD): the same as `env`.
        if (shell === 'posix' && at !== 0) opaque = true
        const first = words[at]
        if (!first) continue
        // A program named by a path or a variable is whatever file sits there: `./ffmpeg` is not ffmpeg.
        if (/[\\/$]/.test(first.text)) opaque = true
        // PowerShell's call operator and a dot-sourced script hide the program in the next word.
        if (shell === 'powershell' && first.text === '.') opaque = true
        const program = programName(first.text, shell)
        if (!program) continue
        if (RELAYS.has(program)) opaque = true
        if (program === 'find' && words.some(token => /^-(exec|execdir|ok|okdir)$/.test(token.text))) opaque = true
        if (program === 'git' && gitRunsCode(words.slice(at + 1).map(token => token.text))) opaque = true
        // A Codex setting can start a program (`mcp_servers.x.command`) or approve an MCP tool.
        if (program === 'codex' && words.some(token => /^(-c|--config)/.test(token.text))) opaque = true
        if (!programs.includes(program)) programs.push(program)
    }
    return { programs, opaque, interpreter: programs.some(isInterpreterProgram) }
}

// The entries of "Always asks" that hold a command back: `git` holds every git command, `git push`
// the git commands that pass `push`, whatever comes between (`git -C repo push`). A wrong match only asks.
export function heldPrograms(command: string, entries: string[], shell: CommandShell = 'posix'): string[] {
    const read = segmentsOf(command, shell)
    if (!read || entries.length === 0) return []
    const started = read.segments.flatMap(segment => {
        const words = commandWords(segment)
        const at = words.findIndex(token => !(shell === 'posix' && !token.quoted && ENV_ASSIGNMENT.test(token.text)))
        const first = words[at]
        return first ? [{ program: programName(first.text, shell), args: words.slice(at + 1).map(token => token.text) }] : []
    })
    return entries.filter(entry => {
        const [head = '', ...rest] = entry.trim().split(/\s+/)
        const program = programName(head, shell)
        return started.some(start => start.program === program && rest.every(word => start.args.includes(word)))
    })
}

export function shellOfComputer(shell: string | undefined): CommandShell {
    return /^(powershell|pwsh)/i.test(shell ?? '') ? 'powershell' : 'posix'
}

// What "Always allow" keeps for one command, when it can keep anything: its one program, never a
// command that hides what it runs. Null when the card can only allow it once.
export function alwaysAllowFor(commands: string[], shell: CommandShell = 'posix'): { program: string; interpreter: boolean } | null {
    if (commands.length === 0) return null
    const analyses = commands.map(command => analyzeCommand(command, shell))
    if (analyses.some(analysis => analysis.opaque)) return null
    const programs = [...new Set(analyses.flatMap(analysis => analysis.programs))]
    if (programs.length !== 1) return null
    return { program: programs[0]!, interpreter: analyses.some(analysis => analysis.interpreter) }
}
