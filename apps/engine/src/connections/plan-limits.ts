import { DAY_MS, AGY_MODEL_PREFIX, AGY_THIRD_PARTY_WINDOW_LABEL, agyModelId, antigravityQuotaGroup, antigravityWindowMeters, kimiUsagesSchema, modelLabel, opencodeUsageSchema, type PlanLimitWindow, type PlanLimits } from '@rerun/contracts'

// Kept in memory on purpose: a reading is only as good as its age, and the next run or the next
// read refills it. Nothing here is worth a file a restored data-dir would have to carry.
const readings = new Map<string, PlanLimits>()

export function recordPlanLimits(connectionId: string, windows: PlanLimitWindow[]): void {
    if (!windows.length) return
    readings.set(connectionId, { windows, capturedAt: new Date().toISOString() })
}

export function readPlanLimits(connectionId: string): PlanLimits | null {
    return readings.get(connectionId) ?? null
}

export function forgetPlanLimits(connectionId: string): void {
    readings.delete(connectionId)
}

type ClaudeWindow = { utilization?: number | null; resets_at?: string | null } | null

// The part of Claude Code's `/usage` answer read here. Every field is optional because the SDK
// ships it as experimental: a shape that moved must read as "no reading", never throw.
export type ClaudePlanUsage = {
    rate_limits?: {
        five_hour?: ClaudeWindow
        seven_day?: ClaudeWindow
        seven_day_opus?: ClaudeWindow
        seven_day_sonnet?: ClaudeWindow
        model_scoped?: ({ display_name?: string } & NonNullable<ClaudeWindow>)[]
    } | null
}

function claudeWindow(kind: PlanLimitWindow['kind'], label: string | null, window: ClaudeWindow | undefined): PlanLimitWindow[] {
    if (typeof window?.utilization !== 'number') return []
    return [{ kind, label, usedPercent: window.utilization, resetsAt: window.resets_at ?? null }]
}

export function planLimitWindowsFromClaude(usage: ClaudePlanUsage | null | undefined): PlanLimitWindow[] {
    const limits = usage?.rate_limits
    if (!limits) return []
    // `model_scoped` is the newer list and names the same buckets as the two fixed fields, so the
    // fixed fields only speak when it is absent.
    const scoped = (limits.model_scoped ?? []).flatMap(w => claudeWindow('model', w.display_name ?? null, w))
    const models = scoped.length ? scoped : [...claudeWindow('model', 'Opus', limits.seven_day_opus), ...claudeWindow('model', 'Sonnet', limits.seven_day_sonnet)]
    return [...claudeWindow('session', null, limits.five_hour), ...claudeWindow('weekly', null, limits.seven_day), ...models]
}

type ClaudeLimit = { kind?: string; percent?: number | null; resets_at?: string | null; scope?: { model?: { display_name?: string | null } | null } | null } | null

// The answer of `GET /api/oauth/usage`, the endpoint behind the CLI's `/usage`. It carries the same
// fixed windows as the CLI's reading, and names the per-model buckets in `limits` rather than in
// `model_scoped`.
export type ClaudeUsageAnswer = Omit<NonNullable<ClaudePlanUsage['rate_limits']>, 'model_scoped'> & { limits?: ClaudeLimit[] | null }

export function planLimitWindowsFromClaudeUsage(answer: ClaudeUsageAnswer | null | undefined): PlanLimitWindow[] {
    if (!answer || typeof answer !== 'object') return []
    const modelScoped = (Array.isArray(answer.limits) ? answer.limits : []).flatMap(limit => {
        const name = limit?.kind === 'weekly_scoped' ? limit.scope?.model?.display_name : null
        return name ? [{ display_name: name, utilization: limit?.percent ?? null, resets_at: limit?.resets_at ?? null }] : []
    })
    return planLimitWindowsFromClaude({
        rate_limits: { five_hour: answer.five_hour, seven_day: answer.seven_day, seven_day_opus: answer.seven_day_opus, seven_day_sonnet: answer.seven_day_sonnet, model_scoped: modelScoped },
    })
}

type CodexWindow = { usedPercent?: number | null; windowDurationMins?: number | null; resetsAt?: number | null } | null

// The part of the app-server's `account/rateLimits/read` answer read here.
export type CodexRateLimits = { rateLimits?: { primary?: CodexWindow; secondary?: CodexWindow } | null }

const DAY_MINUTES = 24 * 60

// Codex does not say which window is which, and a plan with a single cap reports it as `primary`:
// a weekly one, or the 30-day one of ChatGPT Go. The duration is the only reliable tell; the slot
// is the fallback when it is missing.
function codexWindowKind(minutes: number): PlanLimitWindow['kind'] {
    if (minutes <= DAY_MINUTES) return 'session'
    return minutes <= 8 * DAY_MINUTES ? 'weekly' : 'monthly'
}

function codexWindow(window: CodexWindow | undefined, fallback: PlanLimitWindow['kind']): PlanLimitWindow[] {
    if (typeof window?.usedPercent !== 'number') return []
    const kind = typeof window.windowDurationMins === 'number' ? codexWindowKind(window.windowDurationMins) : fallback
    const resetsAt = typeof window.resetsAt === 'number' ? new Date(window.resetsAt * 1000).toISOString() : null
    return [{ kind, label: null, usedPercent: window.usedPercent, resetsAt }]
}

export function planLimitWindowsFromCodex(response: CodexRateLimits | null | undefined): PlanLimitWindow[] {
    const limits = response?.rateLimits
    if (!limits) return []
    return [...codexWindow(limits.primary, 'session'), ...codexWindow(limits.secondary, 'weekly')]
}

// OpenCode Go's `/usage` names its windows outright: `rolling` is the five-hour one. A window it
// answers with a status other than `ok` is spent whatever the percentage says.
const OPENCODE_WINDOWS = [
    ['rolling', 'session'],
    ['weekly', 'weekly'],
    ['monthly', 'monthly'],
] as const

export function planLimitWindowsFromOpencode(body: unknown): PlanLimitWindow[] {
    const parsed = opencodeUsageSchema.safeParse(body)
    if (!parsed.success) return []
    return OPENCODE_WINDOWS.flatMap(([field, kind]) => {
        const window = parsed.data.usage[field]
        if (!window) return []
        const usedPercent = window.status === 'ok' ? window.percent : Math.max(window.percent, 100)
        return [{ kind, label: null, usedPercent, resetsAt: window.resetsAt ?? null }]
    })
}

type GrokPeriod = { type?: unknown; start?: unknown; end?: unknown } | null | undefined
type GrokBilling = { config?: { creditUsagePercent?: unknown; currentPeriod?: GrokPeriod } | null } | null

const GROK_PERIOD_KINDS: Record<string, PlanLimitWindow['kind']> = { USAGE_PERIOD_TYPE_WEEKLY: 'weekly', USAGE_PERIOD_TYPE_MONTHLY: 'monthly' }
// A period of a type the proxy did not name yet is read off its length, and only when it looks
// like a week or a month.
function grokPeriodKind(period: NonNullable<GrokPeriod>): PlanLimitWindow['kind'] | null {
    if (typeof period.type === 'string' && GROK_PERIOD_KINDS[period.type]) return GROK_PERIOD_KINDS[period.type]!
    const days = (Date.parse(String(period.end)) - Date.parse(String(period.start))) / DAY_MS
    if (days >= 6 && days <= 8) return 'weekly'
    if (days >= 27 && days <= 32) return 'monthly'
    return null
}

// Grok Build's `/billing?format=credits`: one window, the share of the period's allowance spent. The
// proxy leaves the share out while nothing of the period is spent. Any other shape reads as no
// reading at all: no gauge is better than a wrong one.
export function planLimitWindowsFromGrok(body: unknown): PlanLimitWindow[] {
    const config = (body as GrokBilling)?.config
    const period = config?.currentPeriod
    if (!config || typeof config !== 'object' || !period || typeof period !== 'object') return []
    const share = config.creditUsagePercent
    if (share !== undefined && (typeof share !== 'number' || !Number.isFinite(share))) return []
    const kind = grokPeriodKind(period)
    if (!kind) return []
    const resetsAt = typeof period.end === 'string' && Number.isFinite(Date.parse(period.end)) ? new Date(period.end).toISOString() : null
    return [{ kind, label: null, usedPercent: share ?? 0, resetsAt }]
}

type AgyBucket = { id?: unknown; window?: unknown; remaining_fraction?: unknown; reset_time?: unknown; disabled?: unknown }

// The per-model buckets an Ultra plan has on top of its groups (`gemini-argon-weekly`), named after their model.
const AGY_MODEL_BUCKETS: Record<string, string> = { argon: modelLabel(agyModelId('gemini-4-argon')), carbon: modelLabel(agyModelId('gemini-4-carbon')) }

function agyWindowOf(bucket: AgyBucket): PlanLimitWindow | null {
    const id = typeof bucket.id === 'string' ? bucket.id : ''
    const kind = bucket.window === '5h' ? 'session' : bucket.window === 'weekly' ? 'weekly' : null
    if (!kind || typeof bucket.remaining_fraction !== 'number' || !Number.isFinite(bucket.remaining_fraction) || bucket.disabled === true) return null
    const usedPercent = Math.round(Math.min(Math.max(1 - bucket.remaining_fraction, 0), 1) * 1000) / 10
    // Nothing of an untouched window is spent yet, and it names no reset (or 1970).
    const reset = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : Number.NaN
    const resetsAt = Number.isFinite(reset) && reset > 0 ? new Date(reset).toISOString() : null
    const ownModel = /^gemini-(argon|carbon)-/.exec(id)?.[1]
    if (ownModel) return { kind: 'model', label: AGY_MODEL_BUCKETS[ownModel] ?? ownModel, usedPercent, resetsAt }
    if (id.startsWith('3p-')) return { kind, label: AGY_THIRD_PARTY_WINDOW_LABEL, usedPercent, resetsAt }
    if (id.startsWith('gemini-')) return { kind, label: null, usedPercent, resetsAt }
    return null
}

// `agy usage --json`: the plan's groups of models (Gemini, Claude and GPT), each with its 5-hour and
// weekly buckets of what is left. Any other shape reads as no reading at all.
export function planLimitWindowsFromAgy(body: unknown): PlanLimitWindow[] {
    const groups = (body as { command?: { data?: { groups?: unknown } } } | null)?.command?.data?.groups
    if (!Array.isArray(groups)) return []
    return groups.flatMap(group => (Array.isArray((group as { buckets?: unknown })?.buckets) ? ((group as { buckets: AgyBucket[] }).buckets.map(agyWindowOf).filter(Boolean) as PlanLimitWindow[]) : []))
}

type KimiWindow = { used_ratio?: number | null; reset_time?: string | null } | null | undefined

function kimiWindow(kind: PlanLimitWindow['kind'], window: KimiWindow): PlanLimitWindow[] {
    if (typeof window?.used_ratio !== 'number' || !Number.isFinite(window.used_ratio)) return []
    const reset = typeof window.reset_time === 'string' ? Date.parse(window.reset_time) : Number.NaN
    return [{ kind, label: null, usedPercent: Math.round(Math.max(window.used_ratio, 0) * 1000) / 10, resetsAt: Number.isFinite(reset) ? new Date(reset).toISOString() : null }]
}

// Kimi Code's `GET /coding/v1/usages`: the five hours, the week (legacy plans only) and the month,
// where the share of the month spent on code is the one a coworker runs into; the month for
// everything Kimi bills stands in when the plan names no code share. `{}` is an account without a
// Kimi Code plan: no window at all. Extra Usage (`boosterWallet`) has no place in a reading.
export function planLimitWindowsFromKimi(body: unknown): PlanLimitWindow[] {
    const usages = kimiUsagesSchema.safeParse(body).data?.usages
    if (!usages) return []
    const month = kimiWindow('monthly', usages.limit_month_code)
    return [...kimiWindow('session', usages.limit_5h), ...kimiWindow('weekly', usages.limit_7d), ...(month.length ? month : kimiWindow('monthly', usages.limit_month_total))]
}

// On a Google AI plan the Claude and GPT models run out apart from Gemini: `model` says which ones a
// refusal, a hold or a backup is about. Absent, any window of the connection counts.
const meters = (window: PlanLimitWindow, model: string | undefined): boolean => !model || !isAgyModel(model) || antigravityWindowMeters(window, model, modelLabel(model))

const isAgyModel = (model: string) => model.startsWith(AGY_MODEL_PREFIX)

// The window a refused call ran into, when the last reading says one is spent.
export function spentPlanWindow(connectionId: string, model?: string): PlanLimitWindow | null {
    return readings.get(connectionId)?.windows.find(window => window.usedPercent >= 100 && meters(window, model)) ?? null
}

// A spent subscription fails every run within seconds until its window resets, so the scheduler
// holds the connection's schedules until then. The reset time is read when the hold is checked, not
// when it is armed: every provider refreshes its windows during the run's teardown, seconds after
// the refusal armed the hold, so the reading a refused run leaves behind can still be under 100%
// when the hold is armed. Without a reset time the hold lasts
// PLAN_LIMIT_PROBE_MS, and the next due run is the probe.
const PLAN_LIMIT_PROBE_MS = 30 * 60_000

// Keyed by connection, and on a Google AI plan by what ran out: the group of models (Gemini keeps
// running when Claude's window is spent), or one model with a window of its own (Gemini 4 Argon on Ultra).
const limitLatches = new Map<string, number>()

const groupKey = (connectionId: string, model: string): string => `${connectionId}#${antigravityQuotaGroup(model)}`
const ownKey = (connectionId: string, model: string): string => `${connectionId}#model:${model}`

// The keys that hold `model`: on a Google AI plan its group and its own window, elsewhere the connection.
const keysOf = (connectionId: string, model: string | undefined): string[] => (model && isAgyModel(model) ? [groupKey(connectionId, model), ownKey(connectionId, model)] : [connectionId])

const latchKeysOf = (connectionId: string): string[] => [...limitLatches.keys()].filter(key => key === connectionId || key.startsWith(`${connectionId}#`))

// A model refused on its own window is held alone: the rest of its group still has room. A reading
// not in yet holds the whole group, the safe side, until the probe.
export function armPlanLimitLatch(connectionId: string, now = Date.now(), model?: string): void {
    if (!model || !isAgyModel(model)) return void limitLatches.set(connectionId, now)
    limitLatches.set(spentPlanWindow(connectionId, model)?.kind === 'model' ? ownKey(connectionId, model) : groupKey(connectionId, model), now)
}

// A key that cannot pay for one model (OpenRouter's "can only afford N", an endpoint's model outside
// its subscription) may still pay for its others, and no window refills it: held per model until the
// probe, and never what a paused run waits for (`planLimitLatchEndsAt` leaves it out).
const creditLatches = new Map<string, number>()

export function armCreditLatch(connectionId: string, model: string, now = Date.now()): void {
    creditLatches.set(ownKey(connectionId, model), now)
}

const creditKeysOf = (connectionId: string, model: string | undefined): string[] => (model ? [ownKey(connectionId, model)] : [...creditLatches.keys()].filter(key => key.startsWith(`${connectionId}#`)))

function isCreditLatched(connectionId: string, now: number, model: string | undefined): boolean {
    return creditKeysOf(connectionId, model).some(key => {
        const armedAt = creditLatches.get(key)
        return armedAt !== undefined && now < armedAt + PLAN_LIMIT_PROBE_MS
    })
}

// A run that went through frees what it ran on, and nothing else of the plan.
export function clearPlanLimitLatch(connectionId: string, model?: string): void {
    for (const key of model ? keysOf(connectionId, model) : latchKeysOf(connectionId)) limitLatches.delete(key)
    for (const key of creditKeysOf(connectionId, model)) creditLatches.delete(key)
}

function latchEndsAt(key: string, connectionId: string, model: string | undefined): number | null {
    const armedAt = limitLatches.get(key)
    if (armedAt === undefined) return null
    const resetsAt = Date.parse(spentPlanWindow(connectionId, model)?.resetsAt ?? '')
    return resetsAt > armedAt ? resetsAt : armedAt + PLAN_LIMIT_PROBE_MS
}

// With a model, when that model can run again; without one, when the first held part of the plan does.
export function planLimitLatchEndsAt(connectionId: string, model?: string): number | null {
    const ends = (model ? keysOf(connectionId, model) : latchKeysOf(connectionId)).map(key => latchEndsAt(key, connectionId, model)).filter((end): end is number => end !== null)
    if (!ends.length) return null
    return model ? Math.max(...ends) : Math.min(...ends)
}

export function isPlanLimitLatched(connectionId: string, now = Date.now(), model?: string): boolean {
    if (isCreditLatched(connectionId, now, model)) return true
    if (model) {
        const endsAt = planLimitLatchEndsAt(connectionId, model)
        return endsAt !== null && now < endsAt
    }
    return latchKeysOf(connectionId).some(key => {
        const endsAt = latchEndsAt(key, connectionId, undefined)
        return endsAt !== null && now < endsAt
    })
}
