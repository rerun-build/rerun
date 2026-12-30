import { delimiter, posix } from 'node:path'
import { isInheritedEnvVar } from '../lib/child-env.js'

// What a coworker's own variables may not decide: how the engine starts a process, and where a
// subscription CLI connects or with which credentials.

const LAUNCH_NAMES = new Set(['BASH_ENV', 'SHELLOPTS', 'PS4', 'NODE_OPTIONS', 'GIT_SSH_COMMAND'])
const LAUNCH_PREFIXES = ['LD_', 'DYLD_', 'BASH_FUNC_'] as const

const NETWORK_NAMES = new Set(['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED'])

// Whole families rather than the names known today: a new version of a CLI reads new ones. The Claude
// CLI is a Bun binary, and Bun takes options of its own from `BUN_*`.
const CLI_PREFIXES = { claude: ['ANTHROPIC_', 'CLAUDE_', 'BUN_'], codex: ['CODEX_'] } as const

const startsWithAny = (name: string, prefixes: readonly string[]) => prefixes.some(prefix => name.startsWith(prefix))

const isLaunchName = (name: string) => LAUNCH_NAMES.has(name) || startsWithAny(name, LAUNCH_PREFIXES)

const withoutNames = (env: Record<string, string>, drops: (name: string) => boolean) => Object.fromEntries(Object.entries(env).filter(([name]) => !drops(name)))

// An empty or a relative entry is looked up in the working directory, the coworker's workspace, which
// an imported archive fills; `/proc/self/cwd` is that same folder under an absolute name.
function isSafePathEntry(entry: string): boolean {
    return posix.isAbsolute(entry) && !entry.split('/').includes('..') && !/^\/(proc|dev)(\/|$)/.test(posix.normalize(entry))
}

// Used wherever a coworker's variables reach a process, whatever wrote them in its `.env`. A PATH left
// with no entry is dropped, so the engine's own applies.
export function stripForbiddenCoworkerEnv(env: Record<string, string>): Record<string, string> {
    const { PATH, ...rest } = withoutNames(env, isLaunchName)
    const path = PATH?.split(delimiter).filter(isSafePathEntry).join(delimiter)
    return path ? { ...rest, PATH: path } : rest
}

// The `.env` of an archive gives names for the new owner to fill, as the export writes it. A name of
// the machine is dropped rather than emptied: an empty value would replace the machine's own.
export function sanitizeImportedEnv(env: Record<string, string>): Record<string, string> {
    const kept = withoutNames(env, name => isLaunchName(name) || isInheritedEnvVar(name))
    return Object.fromEntries(Object.keys(kept).map(name => [name, '']))
}

// The CLI carries the token of the connection, so its endpoint, proxy and certificates are the engine's.
// Codex keeps the PATH, which the commands of its own shell use; Claude has no shell here.
export function coworkerEnvForCli(env: Record<string, string>, cli: keyof typeof CLI_PREFIXES): Record<string, string> {
    return withoutNames(env, name => NETWORK_NAMES.has(name.toUpperCase()) || startsWithAny(name, CLI_PREFIXES[cli]) || (cli === 'claude' && isInheritedEnvVar(name)))
}
