// Plays Antigravity's CLI (1.5.32) as the tests need it, from what it printed on a real sign-in:
// `acp --login` prints the Google link, reads one line, and on the code `good-code` (or an address
// carrying it) writes its token file and exits 0. `usage --json` prints `usage`; `acp` serves the
// protocol from `acp` (see serveAcp). The engine hands the
// CLI an emptied environment, so the test's settings come from `<this script>.json`.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const settingsFile = `${process.argv[1]}.json`
const settings = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {}

const args = process.argv.slice(2)
const home = process.env.HOME
const state = `${home}/.gemini/antigravity-cli`

if (args[0] === 'usage') {
    process.stdout.write(settings.usage ?? '{}')
    process.exit(settings.usageExit ?? 0)
}

if (args[0] === 'acp' && args.includes('--login')) {
    if (settings.noLink) {
        process.stdout.write('Something went wrong before the link.\n')
        process.exit(3)
    }
    process.stdout.write('Open this link in a browser to log in with Google:\n\n')
    process.stdout.write('  \u001b[1mhttps://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=x.apps.googleusercontent.com&prompt=consent&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&state=s\u001b[0m\n\n')
    process.stdout.write('Then paste the authorization code, or the full URL of the page you land on, and press Enter:\n')
    createInterface({ input: process.stdin }).once('line', line => {
        if (!/good-code/.test(line)) {
            process.stderr.write('Error: invalid_grant\n')
            process.exit(1)
        }
        mkdirSync(state, { recursive: true })
        const email = settings.email ?? 'person@example.com'
        const token = { token: { access_token: 'access', token_type: 'Bearer', refresh_token: settings.refreshToken ?? 'refresh-1', expiry: '2026-12-16T12:00:00Z', expires_in: 3599 }, auth_method: 'consumer', id_token_email: email }
        writeFileSync(`${state}/antigravity-oauth-token`, JSON.stringify(token), { mode: 0o644 })
        process.stdout.write(`Logged in as ${email}\n`)
        process.exit(0)
    })
} else if (args[0] === 'acp') {
    serveAcp(settings.acp ?? {})
} else {
    process.stderr.write(`fake agy: unknown command ${args.join(' ')}\n`)
    process.exit(2)
}

// The ACP server of 1.5.32 as recorded on a Google AI Pro account (`poc/fixtures/m3`, `m4`): what a
// session lists, the updates of a turn, a permission asked for each MCP call. Everything received is
// written to `<this script>.log`, one JSON line each, for the test to read.
//
// A server a process already took under a name, declared again under that name with another address,
// is kept for the new session as `<name>_<8 hex>`: a call to the plain name is then refused, as on a
// production box on 17/12/2026 (RER-1363). A turn's `lazyCall` step plays a call through `call_mcp_tool`.
function serveAcp(acp) {
    const log = message => writeFileSync(`${process.argv[1]}.log`, `${JSON.stringify(message)}\n`, { flag: 'a' })
    log({ argv: args, home, pid: process.pid })
    const declared = new Map()
    const serversOf = new Map()
    const takeServers = (sessionId, servers = []) => {
        const names = servers.map(server => {
            const config = JSON.stringify({ url: server.url, headers: server.headers, command: server.command, args: server.args })
            if (!declared.has(server.name)) declared.set(server.name, config)
            if (declared.get(server.name) === config) return server.name
            return `${server.name}_${createHash('sha256').update(config).digest('hex').slice(0, 8)}`
        })
        serversOf.set(sessionId, new Set(names))
    }
    const lazyCall = (sessionId, { server, tool, toolCallId }) => {
        const title = `MCP Tool ${tool}`
        const rawInput = { ServerName: server, ToolName: tool, Arguments: {} }
        send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call', toolCallId, status: 'in_progress', kind: 'execute', title, rawInput } } })
        const enabled = serversOf.get(sessionId)?.has(server)
        const rawOutput = enabled ? `${tool} answered` : `declaring permissions: model output error: invalid tool call error (invalid_args) tool ${tool} is not enabled for server ${server}`
        send({ method: 'session/update', params: { sessionId, update: { sessionUpdate: 'tool_call_update', toolCallId, status: enabled ? 'completed' : 'failed', kind: 'execute', title, rawOutput } } })
    }
    const send = message => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
    const models = acp.models ?? ['gemini-4-hydrogen', 'gemini-4-neon', 'claude-opus-5-5']
    let sessions = 0
    let current = null
    let nextRequest = 1000
    const answers = new Map()
    const ask = (method, params) =>
        new Promise(resolve => {
            const id = nextRequest++
            answers.set(id, resolve)
            send({ id, method, params })
        })
    const session = sessionId => ({
        sessionId,
        models: { availableModels: models.map(model => ({ modelId: `${model}-high`, name: model })), currentModelId: `${models[0]}-high` },
        configOptions: [
            { id: 'model', category: 'model', type: 'select', currentValue: acp.currentModel ?? models[0], options: models.map(value => ({ value, name: value })) },
            { id: 'thought_level', category: 'thought_level', type: 'select', currentValue: 'high', options: ['low', 'medium', 'high', 'xhigh'].map(value => ({ value })) },
        ],
        _meta: { antigravity: { tier: acp.tier ?? { name: 'Google AI Pro', id: 'g1-pro-tier' } } },
    })
    const turn = async (id, sessionId) => {
        for (const update of acp.turn ?? []) {
            if (current?.cancelled) break
            if (update.permission) {
                const outcome = await ask('session/request_permission', { sessionId, toolCall: update.permission, options: [{ optionId: 'allow', name: 'Allow', kind: 'allow_once' }, { optionId: 'deny', name: 'Deny', kind: 'reject_once' }] })
                log({ permission: update.permission.name ?? update.permission.title, outcome })
                continue
            }
            if (update.lazyCall) {
                lazyCall(sessionId, update.lazyCall)
                continue
            }
            if (update.waitMs) {
                await new Promise(resolve => setTimeout(resolve, update.waitMs))
                continue
            }
            send({ method: 'session/update', params: { sessionId, update } })
        }
        const cancelled = current?.cancelled
        current = null
        send({ id, result: { stopReason: cancelled ? 'cancelled' : (acp.stopReason ?? 'end_turn'), usage: acp.usage ?? { inputTokens: 100, outputTokens: 30, thoughtTokens: 10, cachedReadTokens: 400, cachedWriteTokens: 0, totalTokens: 530 } } })
    }
    createInterface({ input: process.stdin }).on('line', line => {
        const message = JSON.parse(line)
        log(message)
        if (message.id !== undefined && !message.method) return answers.get(message.id)?.(message.result ?? message.error)
        const { id, method, params } = message
        if (method === 'initialize') return send({ id, result: { protocolVersion: 1, agentInfo: { name: 'Antigravity ACP Server', version: '1.5.32' }, agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } } } })
        if (method === 'session/new') {
            if (acp.authRequired) return send({ id, error: { code: -32000, message: 'Authentication required' } })
            if (acp.newSessionError) return send({ id, error: acp.newSessionError })
            const sessionId = `session-${++sessions}`
            takeServers(sessionId, params.mcpServers)
            return send({ id, result: session(sessionId) })
        }
        if (method === 'session/resume') {
            if ((acp.goneSessions ?? []).includes(params.sessionId)) return send({ id, error: { code: -32002, message: `Session not found: ${params.sessionId}` } })
            takeServers(params.sessionId, params.mcpServers)
            return send({ id, result: { configOptions: session(params.sessionId).configOptions } })
        }
        if (method === 'session/set_config_option') {
            if ((acp.refusedModels ?? []).includes(params.value)) return send({ id, error: { code: -32602, message: `Unknown model ID: ${params.value}` } })
            return send({ id, result: {} })
        }
        if (method === 'session/prompt') {
            if (acp.promptError) return send({ id, error: acp.promptError })
            current = { id, cancelled: false }
            return void turn(id, params.sessionId)
        }
        if (method === 'session/cancel') {
            if (current) current.cancelled = true
            return
        }
        if (method === 'session/close') return send({ id, result: {} })
        if (id !== undefined) send({ id, error: { code: -32601, message: `unknown ${method}` } })
    })
}
