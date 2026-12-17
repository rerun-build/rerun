// Plays Kimi Code CLI (2.10.1) as the tests need it, from what it printed on a real sign-in
// (`.context/flows/.../research/poc.md`, M2). `--version` prints the version. `login --region global`
// opens the browser through whatever `open` / `xdg-open` the PATH holds, prints Kimi's link and code,
// then waits until the test approves or denies that code (settings `approved` / `denied`, lists of user
// codes) or the code expires (`expiresInSec`); approved, it writes what the real CLI writes in
// KIMI_CODE_HOME and exits 0. The engine hands the CLI an emptied environment, so the test's settings
// come from `<this script>.json`, re-read while it waits; what it did goes to `<this script>.log`.
// `acp` serves the protocol from the settings' `acp` (see serveAcp).
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const settingsFile = `${process.argv[1]}.json`
const readSettings = () => (existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {})
const log = entry => writeFileSync(`${process.argv[1]}.log`, `${JSON.stringify(entry)}\n`, { flag: 'a' })

const args = process.argv.slice(2)
const home = process.env.KIMI_CODE_HOME

// The real CLI names it after the endpoints of the region (`resolveKimiCodeOAuthKey`).
const CREDENTIALS = 'kimi-code-env-0e4f99c69cc27850'

function accessTokenOf(accountId) {
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url')
    return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ user_id: accountId, exp: Math.floor(Date.now() / 1000) + 900 })}.signature`
}

function writeCredentials(settings) {
    mkdirSync(`${home}/credentials`, { recursive: true, mode: 0o700 })
    const token = { access_token: accessTokenOf(settings.accountId ?? 'user-1'), refresh_token: settings.refreshToken ?? 'refresh-1', expires_at: Math.floor(Date.now() / 1000) + 900, scope: 'kimi-code', token_type: 'Bearer', expires_in: 900 }
    writeFileSync(`${home}/credentials/${CREDENTIALS}.json`, `${JSON.stringify(token, null, 2)}\n`, { mode: 0o600 })
}

function writeSignIn(settings) {
    writeCredentials(settings)
    writeFileSync(`${home}/config.toml`, `default_model = "kimi-code/kimi-for-coding"\n\n[providers."managed:kimi-code"]\nbase_url = "https://api.kimi.ai/coding/v1"\ntype = "kimi"\napi_key = ""\n\n[providers."managed:kimi-code".oauth]\nstorage = "file"\nkey = "oauth/${CREDENTIALS}"\noauth_host = "https://auth.kimi.ai"\n`, { mode: 0o600 })
    writeFileSync(`${home}/region.json`, JSON.stringify({ region: 'global' }), { mode: 0o600 })
}

function login() {
    const settings = readSettings()
    log({ argv: args, home, path: process.env.PATH, autoUpdate: process.env.KIMI_CODE_NO_AUTO_UPDATE, telemetry: process.env.KIMI_DISABLE_TELEMETRY })
    if (args[1] !== '--region' || args[2] !== 'global') {
        process.stderr.write('fake kimi: login expects --region global\n')
        process.exit(2)
    }
    if (settings.noLink) {
        process.stderr.write('Error: device authorization failed\n')
        process.exit(3)
    }
    const userCode = `${randomBytes(2).toString('hex').toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`
    const link = `https://www.kimi.ai/code/authorize_device?user_code=${userCode}`
    const opener = spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [link])
    log({ opener: opener.error ? opener.error.code : opener.status })
    const expiresIn = settings.expiresInSec ?? 1800
    process.stderr.write(`\u001b[2mOpening browser for Kimi device login: \u001b[0m${link}\n`)
    process.stderr.write(`If the browser did not open, paste the URL above and enter code: ${userCode}\n`)
    process.stderr.write(`Code expires in ${expiresIn}s.\nWaiting for authorization to complete…\n`)
    const deadline = Date.now() + expiresIn * 1000
    const wait = setInterval(() => {
        const now = readSettings()
        if ((now.approved ?? []).includes(userCode)) {
            clearInterval(wait)
            writeSignIn(now)
            process.stdout.write('Logged in to managed:kimi-code.\n')
            process.exit(now.loginExit ?? 0)
        }
        if ((now.denied ?? []).includes(userCode) || Date.now() > deadline) {
            clearInterval(wait)
            process.stderr.write('Error: device authorization was denied or expired\n')
            process.exit(1)
        }
    }, 25)
}

// What `session/prompt` answers on an account without a Kimi Code plan (measured on 17/12/2026).
const NO_PLAN = 'Authentication required: Your current subscription does not have access to Kimi Code right now. Upgrade your plan to keep coding with Kimi Code: https://www.kimi.com/code/#pricing'

const MODELS = [
    ['kimi-for-coding', 'K2.8 Preview'],
    ['kimi-for-coding-highspeed', 'K2.7 Code Highspeed'],
    ['k3', 'K3 (Retiring Dec 18)'],
    ['k3-256k', 'K3-256k (Retiring Dec 18)'],
    ['k3.1-pro', 'K3.1 Pro'],
    ['k3.1-pro-highspeed', 'K3.1 Pro Highspeed 2x Usage Cost'],
]

// The config options of `session/new` as 2.10.1 lists them.
function configOptions(current) {
    return [
        { type: 'select', id: 'model', name: 'Model', category: 'model', currentValue: current.model, options: MODELS.map(([id, name]) => ({ value: `kimi-code/${id}`, name })) },
        { type: 'select', id: 'thinking', name: 'Thinking', category: 'thought_level', currentValue: current.thinking, options: ['low', 'high', 'max'].map(value => ({ value, name: `Thinking ${value}` })) },
        { type: 'select', id: 'mode', name: 'Mode', category: 'mode', currentValue: current.mode, options: ['default', 'plan', 'auto', 'yolo'].map(value => ({ value, name: value })) },
    ]
}

// A tool of the MCP server the session was handed, called the way a client of Streamable HTTP does.
async function callMcpTool(server, name, args) {
    const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...Object.fromEntries((server.headers ?? []).map(header => [header.name, header.value])) }
    const post = async (id, method, params) => (await fetch(server.url, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) })).json()
    await post(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'fake-kimi', version: '2.10.1' } })
    const answer = await post(2, 'tools/call', { name, arguments: args })
    return answer.result ?? { content: [{ type: 'text', text: answer.error?.message ?? 'no answer' }], isError: true }
}

// The ACP server, as far as 2.10.1 was measured without a plan (`acp-account-summary.json`): the
// options of a session, the `-32000` of an account without Kimi Code. A turn plays `acp.turn`: an update
// sent as it is, `{ waitMs }`, `{ askPermission: { title } }` for a tool of its own, `{ rotateRefreshTo }`
// (a refresh of the sign-in, as the CLI does mid-turn), or `{ callTool: { name, arguments } }`, which
// asks the permission, then calls that tool of the session's `rerun` server. Everything received is
// written to the log.
function serveAcp() {
    const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    log({ argv: args, home })
    const sessions = new Map()
    let created = 0
    let active = 0
    let nextRequest = 1000
    const answers = new Map()
    const ask = (method, params) =>
        new Promise(resolve => {
            const id = nextRequest++
            answers.set(id, resolve)
            send({ id, method, params })
        })
    const turn = async (id, session) => {
        const acp = readSettings().acp ?? {}
        active++
        log({ promptStarted: session.id, active })
        for (const step of acp.turn ?? [{ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } }]) {
            if (session.cancelled) break
            if (step.waitMs) {
                const until = Date.now() + step.waitMs
                while (Date.now() < until && !session.cancelled) await new Promise(resolve => setTimeout(resolve, 20))
                continue
            }
            if (step.askPermission) {
                const toolCall = { sessionUpdate: 'tool_call', toolCallId: `call_${randomBytes(3).toString('hex')}`, title: step.askPermission.title, kind: 'execute', status: 'pending' }
                const outcome = await ask('session/request_permission', { sessionId: session.id, toolCall, options: [{ optionId: 'approve', name: 'Approve', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }] })
                log({ permission: step.askPermission.title, outcome })
                continue
            }
            if (step.rotateRefreshTo) {
                writeCredentials({ ...readSettings(), refreshToken: step.rotateRefreshTo })
                continue
            }
            if (step.callTool) {
                const toolCallId = `call_${randomBytes(3).toString('hex')}`
                const title = `mcp__rerun__${step.callTool.name}`
                const toolCall = { sessionUpdate: 'tool_call', toolCallId, title, kind: 'other', status: 'pending', rawInput: step.callTool.arguments ?? {} }
                send({ method: 'session/update', params: { sessionId: session.id, update: toolCall } })
                const outcome = await ask('session/request_permission', { sessionId: session.id, toolCall, options: [{ optionId: 'approve', name: 'Approve', kind: 'allow_once' }, { optionId: 'reject', name: 'Reject', kind: 'reject_once' }] })
                log({ permission: title, outcome })
                if (outcome?.outcome?.optionId !== 'approve') {
                    send({ method: 'session/update', params: { sessionId: session.id, update: { sessionUpdate: 'tool_call_update', toolCallId, status: 'failed', rawOutput: 'Rejected by the user' } } })
                    continue
                }
                const server = session.mcpServers.find(entry => entry.name === 'rerun')
                const result = await callMcpTool(server, step.callTool.name, step.callTool.arguments ?? {})
                const text = (result.content ?? []).filter(part => part.type === 'text').map(part => part.text).join('\n')
                send({ method: 'session/update', params: { sessionId: session.id, update: { sessionUpdate: 'tool_call_update', toolCallId, status: result.isError ? 'failed' : 'completed', rawOutput: text } } })
                continue
            }
            send({ method: 'session/update', params: { sessionId: session.id, update: step } })
        }
        active--
        log({ promptEnded: session.id })
        const cancelled = session.cancelled
        session.cancelled = false
        if (acp.noPlan && !cancelled) return send({ id, error: { code: -32000, message: NO_PLAN } })
        if (acp.promptError && !cancelled) return send({ id, error: acp.promptError })
        send({ id, result: { stopReason: cancelled ? 'cancelled' : (acp.stopReason ?? 'end_turn'), usage: acp.usage ?? { inputTokens: 100, outputTokens: 30, thoughtTokens: 10, cachedReadTokens: 400, totalTokens: 540 } } })
    }
    createInterface({ input: process.stdin }).on('line', line => {
        const message = JSON.parse(line)
        log(message)
        if (message.id !== undefined && !message.method) return answers.get(message.id)?.(message.result ?? message.error)
        const { id, method, params } = message
        const acp = readSettings().acp ?? {}
        if (method === 'initialize') return send({ id, result: { protocolVersion: 1, agentInfo: { name: 'Kimi Code CLI', version: '2.10.1' }, agentCapabilities: { loadSession: true, promptCapabilities: { image: true }, mcpCapabilities: { http: true, sse: true } }, authMethods: [{ id: 'login', name: 'Login', type: 'terminal', args: ['--login'] }] } })
        if (method === 'session/new') {
            if (acp.signedOut) return send({ id, error: { code: -32000, message: 'Authentication required' } })
            const session = { id: `session_${++created}`, mcpServers: params.mcpServers ?? [], current: { model: 'kimi-code/kimi-for-coding', thinking: 'max', mode: acp.mode ?? 'default' }, cancelled: false }
            sessions.set(session.id, session)
            return send({ id, result: { sessionId: session.id, configOptions: configOptions(session.current) } })
        }
        if (method === 'session/resume') {
            if ((acp.goneSessions ?? []).includes(params.sessionId)) return send({ id, error: { code: -32002, message: `Session not found: ${params.sessionId}` } })
            const session = sessions.get(params.sessionId) ?? { id: params.sessionId, current: { model: 'kimi-code/kimi-for-coding', thinking: 'max', mode: 'default' }, cancelled: false }
            session.mcpServers = params.mcpServers ?? []
            sessions.set(session.id, session)
            return send({ id, result: { configOptions: configOptions(session.current) } })
        }
        if (method === 'session/set_config_option') {
            if ((acp.refusedModels ?? []).includes(params.value)) return send({ id, error: { code: -32602, message: `Unknown model: ${params.value}` } })
            if (acp.configError) return send({ id, error: acp.configError })
            const session = sessions.get(params.sessionId)
            if (session) session.current[params.configId] = params.value
            return send({ id, result: { configOptions: configOptions(session?.current ?? {}) } })
        }
        if (method === 'session/prompt') return void turn(id, sessions.get(params.sessionId))
        if (method === 'session/cancel') {
            const session = sessions.get(params.sessionId)
            if (session && !acp.ignoreCancel) session.cancelled = true
            return
        }
        if (method === 'session/close') return send({ id, result: {} })
        // The sessions of earlier processes are `acp.listedSessions`, those of this one carry no date.
        if (method === 'session/list') return send({ id, result: { sessions: [...(acp.listedSessions ?? []), ...[...sessions.keys()].map(sessionId => ({ sessionId }))] } })
        if (method === 'session/delete') {
            sessions.delete(params.sessionId)
            return send({ id, result: {} })
        }
        if (id !== undefined) send({ id, error: { code: -32601, message: `unknown ${method}` } })
    })
}

const commands = {
    '--version': () => {
        process.stdout.write('2.10.1\n')
        process.exit(0)
    },
    login,
    acp: serveAcp,
}

const command = commands[args[0]]
if (command) command()
else {
    process.stderr.write(`fake kimi: unknown command ${args.join(' ')}\n`)
    process.exit(2)
}
