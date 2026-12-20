import { z } from 'zod'
import { homedir } from 'node:os'
import { resolve } from 'node:path'

const schema = z.object({
    RERUN_DATA_DIR: z.string().default(resolve(homedir(), '.rerun')),
    RERUN_PORT: z.coerce.number().int().positive().default(3000),
    RERUN_HOST: z.string().default('127.0.0.1'),
    RERUN_API_KEY: z.string().optional(),
    RERUN_HUB_BASE_URL: z.preprocess(v => (v === '' ? undefined : v), z.string().url().optional()),
    RERUN_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    // Absolute path to the Codex CLI. Set it when the binary is not on the service user's PATH,
    // or to keep the provider's bundled @openai/codex in node_modules/.bin from shadowing it.
    RERUN_CODEX_PATH: z.string().optional(),
    // Absolute path to the Antigravity CLI (\`agy\`). Unset, the engine downloads the version it pins on
    // the first Google AI plan connected, under the data dir.
    RERUN_AGY_PATH: z.string().optional(),
    // Absolute path to Kimi Code CLI (`kimi`). Unset, the engine downloads the version it pins on the
    // first Kimi Code plan connected, under the data dir.
    RERUN_KIMI_PATH: z.string().optional(),
    // `on` opens the desktop of the agents on this box ahead of the release, `off` keeps it shut after.
    RERUN_DESKTOP: z.string().optional(),
    // `on` accepts linked computers on this box ahead of the release, `off` refuses them after.
    RERUN_REMOTE_COMPUTERS: z.string().optional(),
    // `off` stops every check-in of the Chief of Staff on this box, whatever its own switch says.
    RERUN_FOREMAN_CHECKINS: z.string().optional(),
    // How long a conversation stays idle before it is summarised on the edge of its cache (54 minutes
    // by default): the token bench and a test shorten it.
    // Sends every call to Microsoft of a Microsoft 365 Copilot connection (sign-in, chat, uploads, Copilot
    // Studio) to this origin instead: the tests and `verify:ui` point it at scripts/verify/fake-copilot.mjs.
    RERUN_COPILOT_TEST_ORIGIN: z.preprocess(v => (v === '' ? undefined : v), z.string().url().optional()),
    RERUN_IDLE_COMPACTION_DELAY_SEC: z.coerce.number().positive().optional().catch(undefined),
})

export type Env = z.infer<typeof schema>

let cached: Env | null = null

export function env(): Env {
    if (cached) return cached
    const parsed = schema.safeParse(process.env)
    if (!parsed.success) {
        const issues = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join(', ')
        throw new Error(`Invalid environment: ${issues}`)
    }
    cached = parsed.data
    return cached
}

// The key and the hub of a server that paired itself are only known once the data-dir is read,
// after the first modules have read the environment: they are set here, on both copies.
export function setEnv(values: Partial<Pick<Env, 'RERUN_API_KEY' | 'RERUN_HUB_BASE_URL'>>): void {
    for (const [key, value] of Object.entries(values)) if (value !== undefined) process.env[key] = value
    if (cached) cached = { ...cached, ...values }
}

// `RERUN_DESKTOP=off` keeps the screen, the computer tools and their packages off this box.
export function desktopEnabled(): boolean {
    return env().RERUN_DESKTOP !== 'off'
}

// `RERUN_REMOTE_COMPUTERS=off` refuses the computers' socket and offers no `remote_*` tool.
export function remoteComputersEnabled(): boolean {
    return env().RERUN_REMOTE_COMPUTERS !== 'off'
}

// The emergency stop of the Chief of Staff's check-ins, above the switch each workspace has.
export function checkinsEnabled(): boolean {
    return env().RERUN_FOREMAN_CHECKINS !== 'off'
}
