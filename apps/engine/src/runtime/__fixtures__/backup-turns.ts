// The models of the backup tests (loop.backup*.test.ts): each connection answers its own way, and the
// test says which one is out of its subscription or fails. Imported from `vi.hoisted`, so it reads
// nothing of the engine: the factories of `vi.mock` stay in the test files.

export type BackupAnswer =
    | 'limit'
    | 'limit-after-text'
    | 'limit-after-tools'
    | 'workspace-credits'
    | 'api-spend-limit'
    | 'not-in-plan'
    | 'rate-limited'
    | 'server-error'
    | 'timeout'
    | 'cut'
    | 'cut-after-text'
    | 'refused'
    | 'unauthorized'
    | 'plan-ended'
    | 'ok'

export function createBackupTurns() {
    return {
        sent: [] as Array<Record<string, unknown>>,
        // How long the hub takes to take a run's start, to tell an awaited start from one sent and forgotten.
        delays: { startedMs: 0 },
        efforts: [] as Array<{ connectionId: string; effort: unknown }>,
        // Keyed by connection, or by `connection:model` for one model of it.
        answers: new Map<string, BackupAnswer>(),
        prompts: [] as Array<{ connectionId: string; prompt: string }>,
        signals: [] as AbortSignal[],
    }
}

export type BackupTurns = ReturnType<typeof createBackupTurns>

export function notifyMock<Actual extends object>(actual: Actual, turns: BackupTurns) {
    return {
        ...actual,
        sendNotification: async (input: Record<string, unknown>) => {
            if (input.event === 'agent.run.started' && turns.delays.startedMs) await new Promise(done => setTimeout(done, turns.delays.startedMs))
            turns.sent.push(input)
            return { delivered: true }
        },
    }
}

export function toolsRegistryMock(turns: BackupTurns) {
    return {
        buildTools: async (ctx: { abortSignal: AbortSignal }) => {
            turns.signals.push(ctx.abortSignal)
            return { tools: {}, close: async () => {} }
        },
    }
}

const finish = { type: 'finish', finishReason: { unified: 'stop' }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } } }

export async function providersMock<Actual extends object>(actual: Actual, turns: BackupTurns) {
    const { MockLanguageModelV3 } = await import('ai/test')
    const { APICallError, LoadAPIKeyError } = await import('ai')
    return {
        ...actual,
        resolveModel: (agent: { resolved: { connection: { id: string } | null; model: string } }, _override: unknown, _tools: unknown, _mcp: unknown, options: { effort?: unknown } = {}) => {
            const connectionId = agent.resolved.connection?.id ?? ''
            turns.efforts.push({ connectionId, effort: options.effort })
            const answer = turns.answers.get(`${connectionId}:${agent.resolved.model}`) ?? turns.answers.get(connectionId) ?? 'ok'
            const apiError = (statusCode: number, message: string) => new APICallError({ message, url: 'https://api.example.test/v1/chat/completions', requestBodyValues: {}, statusCode, responseBody: JSON.stringify({ error: { message } }) })
            const failures: Record<string, unknown> = {
                'rate-limited': apiError(429, 'Rate limit exceeded: free-models-per-min'),
                'server-error': apiError(502, 'Bad gateway'),
                timeout: new Error('Cannot connect to API: Headers Timeout Error'),
                cut: new TypeError('terminated'),
                'cut-after-text': new TypeError('terminated'),
                refused: apiError(400, 'Invalid tool schema'),
                'api-spend-limit': apiError(400, 'You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.'),
                unauthorized: apiError(401, 'Invalid API key'),
                'plan-ended': new LoadAPIKeyError({ message: "Claude Code can't use your Claude subscription, usually because your plan has ended or a payment is past due · Pay or renew at https://claude.ai/settings/billing (if you just paid, try again shortly)" }),
            }
            const parts: unknown[] = [{ type: 'stream-start', warnings: [] }]
            if (answer === 'limit-after-text' || answer === 'cut-after-text') parts.push({ type: 'text-start', id: '0' }, { type: 'text-delta', id: '0', delta: 'Pulling the deals.' }, { type: 'text-end', id: '0' })
            // The Claude Code CLI: its whole tool loop is one step, and a spent plan is thrown at its end.
            if (answer === 'limit-after-tools')
                parts.push(
                    { type: 'text-start', id: '0' },
                    { type: 'text-delta', id: '0', delta: 'Writing the report.' },
                    { type: 'text-end', id: '0' },
                    { type: 'tool-call', toolCallId: 'toolu_1', toolName: 'mcp__rerun__fs_write', input: JSON.stringify({ path: 'report.md' }), providerExecuted: true },
                    { type: 'tool-result', toolCallId: 'toolu_1', toolName: 'mcp__rerun__fs_write', result: { written: 'report.md' }, providerExecuted: true },
                )
            if (answer === 'ok') parts.push({ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: `answered by ${agent.resolved.model}` }, { type: 'text-end', id: '1' }, finish)
            else if (answer === 'limit-after-text') parts.push({ ...finish, finishReason: { unified: 'other', raw: 'usage_limit_exceeded' } })
            else if (answer === 'workspace-credits') parts.push({ type: 'error', error: new Error('Your workspace is out of credits. Add credits to continue.') })
            else if (failures[answer]) parts.push({ type: 'error', error: failures[answer] })
            else if (answer === 'not-in-plan') parts.push({ type: 'error', error: new Error('API Error: Usage credits required for 1M context · turn on usage credits at https://claude.ai/settings/usage?from=cc_cli_limit_message (they take effect in a new session)') })
            else parts.push({ type: 'error', error: new Error("You've hit your session limit · resets 4:40pm") })
            return {
                model: new MockLanguageModelV3({
                    doStream: async ({ prompt }) => {
                        turns.prompts.push({ connectionId, prompt: JSON.stringify(prompt) })
                        return {
                            stream: new ReadableStream({
                                start(controller) {
                                    for (const part of parts) controller.enqueue(part as never)
                                    controller.close()
                                },
                            }),
                        }
                    },
                }),
                close: async () => {},
            }
        },
    }
}
