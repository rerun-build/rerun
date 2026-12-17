// Stands in for `codex app-server --listen stdio://`: answers the handshake, then fails every turn
// the way Codex 0.166 does for a model the ChatGPT account cannot use. With FAKE_CODEX_TURN_USAGE, the
// turn makes two model calls instead, each followed by the usage of its thread, and runs until it is
// interrupted.
import { createInterface } from 'node:readline'

const THREAD_ID = 'thread-1'
const TURN_ID = 'turn-1'
const failure = {
    message: "The 'gpt-5.6-sol' model is not supported when using Codex with a ChatGPT account.",
    codexErrorInfo: 'modelNotFound',
    additionalDetails: null,
}

const send = message => process.stdout.write(`${JSON.stringify(message)}\n`)
const breakdown = (inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens) => ({ totalTokens: inputTokens + outputTokens, inputTokens, cachedInputTokens, outputTokens, reasoningOutputTokens })
const usageCalls = [
    { last: breakdown(300, 200, 20, 5), total: breakdown(1300, 1200, 120, 15), modelContextWindow: 258400 },
    { last: breakdown(400, 300, 30, 5), total: breakdown(1700, 1500, 150, 20), modelContextWindow: 258400 },
]
const turn = (status, error) => ({ id: TURN_ID, items: [], status, error })

createInterface({ input: process.stdin }).on('line', line => {
    const { id, method } = JSON.parse(line)
    if (method === 'initialize') send({ id, result: { userAgent: 'codex_cli_rs/0.166.0', capabilities: {} } })
    if (method === 'thread/start' || method === 'thread/resume') send({ id, result: { thread: { id: THREAD_ID } } })
    if (method === 'turn/start') {
        send({ id, result: { turn: turn('inProgress', null) } })
        send({ method: 'turn/started', params: { threadId: THREAD_ID, turn: turn('inProgress', null) } })
        if (process.env.FAKE_CODEX_TURN_USAGE) {
            for (const tokenUsage of usageCalls) send({ method: 'thread/tokenUsage/updated', params: { threadId: THREAD_ID, turnId: TURN_ID, tokenUsage } })
            return
        }
        send({ method: 'error', params: { error: failure, willRetry: false, threadId: THREAD_ID, turnId: TURN_ID } })
        send({ method: 'turn/completed', params: { threadId: THREAD_ID, turn: turn('failed', failure) } })
    }
    if (method === 'turn/interrupt') {
        send({ id, result: {} })
        send({ method: 'turn/completed', params: { threadId: THREAD_ID, turn: turn('interrupted', null) } })
    }
})
