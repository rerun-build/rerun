// A stand-in for Microsoft's sign-in, Microsoft 365 Copilot's chat hub, its image upload and Copilot
// Studio, so the Microsoft 365 Copilot connection runs in tests and `verify:ui` without an account.
// The engine reaches it through RERUN_COPILOT_TEST_ORIGIN=http://127.0.0.1:<port>.
//
//   node scripts/verify/fake-copilot.mjs <port>
//
// Sign-in: the device code flow. /oauth2/v2.0/devicecode hands out a code, and the engine polls
// /oauth2/v2.0/token (device_code grant), answered as approved at once. FAKE_COPILOT_REFUSE=1 answers
// `authorization_declined`; FAKE_COPILOT_BLOCK=1 answers a Conditional Access refusal (`AADSTS53003`).
// Chat: the brief turn answers OK; a message that names a file asks to read or write it with a tool
// block; a tool response is answered in plain text; FAKE_THROTTLE in a message blocks the account;
// a Claude model is refused as a tenant setting would; FAKE_CODE_BLOCK is answered with a Python block in
// plain prose.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(join(import.meta.dirname, '../../apps/engine/package.json'))
const { WebSocketServer } = require('ws')

const PORT = Number(process.argv[2] ?? 4620)
const RS = '\x1e'
const ACCOUNT = process.env.FAKE_COPILOT_ACCOUNT ?? 'alex@contoso.example'
let throttled = false

const b64url = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt = claims => `${b64url({ alg: 'none' })}.${b64url({ exp: Math.floor(Date.now() / 1000) + 3600, oid: '11111111-1111-4111-8111-111111111111', tid: '22222222-2222-4222-8222-222222222222', upn: ACCOUNT, ...claims })}.fake`

function json(res, status, body) {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
}

const readBody = req =>
    new Promise(resolve => {
        let text = ''
        req.on('data', chunk => (text += chunk))
        req.on('end', () => resolve(text))
    })

const REFUSE = process.env.FAKE_COPILOT_REFUSE === '1'
const BLOCK = process.env.FAKE_COPILOT_BLOCK === '1'

const DEVICE_PAGE = `<!doctype html><html><body style="font-family:system-ui;display:grid;place-items:center;height:100vh;margin:0">
<div><h1>Fake Microsoft</h1><p>Enter the code and sign in as ${ACCOUNT}. This window signs in on its own.</p></div></body></html>`

const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`)
    const path = url.pathname
    if (path.endsWith('/oauth2/v2.0/devicecode')) {
        return json(res, 200, { device_code: `fake-device-${Date.now()}`, user_code: 'FAKECODE1', verification_uri: `${url.origin}/device`, expires_in: 900, interval: 5 })
    }
    if (path === '/device') {
        res.writeHead(200, { 'content-type': 'text/html' })
        return res.end(DEVICE_PAGE)
    }
    if (path.endsWith('/oauth2/v2.0/token')) {
        const form = new URLSearchParams(await readBody(req))
        if (form.get('grant_type') === 'urn:ietf:params:oauth:grant-type:device_code') {
            if (BLOCK) return json(res, 400, { error: 'authorization_declined', error_codes: [53003], error_description: 'AADSTS53003: Access has been blocked by Conditional Access policies.' })
            if (REFUSE) return json(res, 400, { error: 'authorization_declined', error_description: 'AADSTS70016: the user declined the sign-in' })
            // The person approved: a refresh token of the Office client family, swapped next for the chat scopes.
            return json(res, 200, { access_token: jwt({ scp: 'openid profile offline_access' }), refresh_token: `fake-refresh-${Date.now()}`, expires_in: 3600, token_type: 'Bearer' })
        }
        return json(res, 200, { access_token: jwt({ scp: form.get('scope') }), refresh_token: `fake-refresh-${Date.now()}`, expires_in: 3600, token_type: 'Bearer' })
    }
    if (path.endsWith('/m365Copilot/UploadFile')) return json(res, 200, { docId: `doc-${Date.now()}` })
    if (path.includes('/environments/~default')) return json(res, 200, { name: 'Default-22222222-2222-4222-8222-222222222222' })
    if (path.includes('/copilotstudio/minimalBots/api')) {
        if (path.endsWith('/publish')) return json(res, 200, { TitleId: 'T_fake' })
        if (req.method === 'POST') return json(res, 200, { bot: { schemaName: 'fake_bot' } })
        if (req.method === 'DELETE') return json(res, 204, {})
        return json(res, 200, [])
    }
    json(res, 404, { error: `fake-copilot does not serve ${path}` })
})

function replyTo(text, tone) {
    if (/FAKE_THROTTLE/.test(text)) throttled = true
    if (throttled) return { result: { value: 'Throttled', errorCode: 'PerUserThrottled', message: "We're temporarily unable to respond to this volume of requests." }, text: '' }
    if (/^Claude/.test(tone) || /FAKE_FORBIDDEN/.test(text)) return { result: { value: 'InternalError', errorCode: 'LlmDependencyForbidden' }, text: '' }
    if (/reply only: OK|single word OK/i.test(text)) return { result: { value: 'Success' }, text: 'OK' }
    if (/FAKE_CODE_BLOCK/.test(text)) return { result: { value: 'Success' }, text: 'Here is the script:\n```python\nprint("hello from Copilot")\n```\nRun it with python3.' }
    if (/<tool_response name="fs_write"/.test(text)) return { result: { value: 'Success' }, text: 'Done: the file is written.' }
    if (/<tool_response name="fs_read"/.test(text)) return { result: { value: 'Success' }, text: `It holds: ${/<tool_response name="fs_read"[^>]*>\n([\s\S]*?)\n<\/tool_response>/.exec(text)?.[1]?.slice(0, 200) ?? ''}` }
    const file = /\b([\w-]+\/[\w.-]+\.(?:md|txt))\b/.exec(text.split('## Message from the person').pop() ?? '')?.[1]
    if (file && /<tools>/.test(text)) {
        const write = /\b(create|write)\b/i.test(text.split('## Message from the person').pop() ?? '')
        return { result: { value: 'Success' }, text: write ? `\`\`\`fs_write\npath: ${file}\ncontent: |\n  Written by the fake Copilot.\n\`\`\`` : `\`\`\`fs_read\npath: ${file}\n\`\`\`` }
    }
    return { result: { value: 'Success' }, text: 'Hello from the fake Microsoft 365 Copilot.' }
}

const hub = new WebSocketServer({ noServer: true })
server.on('upgrade', (req, socket, head) => {
    if (!req.url?.includes('/m365Copilot/Chathub/')) return socket.destroy()
    hub.handleUpgrade(req, socket, head, ws => {
        let handshaken = false
        ws.on('message', data => {
            for (const chunk of data.toString().split(RS)) {
                if (!chunk) continue
                const frame = JSON.parse(chunk)
                if (!handshaken) {
                    handshaken = true
                    ws.send(JSON.stringify({}) + RS)
                    continue
                }
                if (frame.type !== 4 || frame.target !== 'chat') continue
                const args = frame.arguments[0]
                const reply = replyTo(args.message.text, args.tone)
                const messageId = `bot-${Date.now()}`
                if (reply.text) ws.send(JSON.stringify({ type: 1, target: 'update', arguments: [{ messages: [{ author: 'bot', messageId, text: reply.text, contentOrigin: 'DeepLeo' }] }] }) + RS)
                ws.send(JSON.stringify({ type: 2, invocationId: '0', item: { result: reply.result, messages: reply.text ? [{ author: 'bot', messageId, text: reply.text }] : [] } }) + RS)
                ws.send(JSON.stringify({ type: 3, invocationId: '0' }) + RS)
            }
        })
    })
})

server.listen(PORT, '127.0.0.1', () => console.log(`fake-copilot on http://127.0.0.1:${PORT}`))
