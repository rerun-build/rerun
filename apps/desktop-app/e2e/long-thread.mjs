// A conversation that has grown for weeks opens on its last turns and stays fluid (RER-700): a
// standing thread of 1,520 messages and 6,772 tool calls used to reach the app whole (95 MB), froze
// it for 13 s on open and again at every run that ended in it.
//   pnpm verify:desktop --onboarded --engine --scenario apps/desktop-app/e2e/long-thread.mjs
// The thread is written straight into the local engine's data: no model, nothing spent.

import { DatabaseSync } from 'node:sqlite'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Where `pnpm verify:desktop --engine` keeps the local engine's data (scripts/verify/shared.mjs).
const ENGINE_DATA = join(dirname(fileURLToPath(import.meta.url)), '../../../.context/verify/engine-data')

const RUN = Date.now().toString(36)
const END = `RER700-END-${RUN}`
const RAN = `RER700-RAN-${RUN}`

// The shape of the customer's thread: a few huge replies among hundreds of small ones.
const USERS = 737
const ASSISTANTS = 783
const PAIRS = 6772

const OPEN_MAX_ENCODED_BYTES = 2_000_000
const RUN_END_MAX_ENCODED_BYTES = 1_000_000
const LONGEST_TASK_MS = 1000
const NEW_MESSAGE_WITHIN_MS = 3000
const KNOWLEDGE_BASE_WITHIN_MS = 2000

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

function check(condition, message) {
    if (!condition) throw new Error(`Check failed: ${message}`)
    console.log(`[e2e] ok: ${message}`)
}

async function waitUntil(read, predicate, message, timeoutMs = 120_000) {
    const deadline = Date.now() + timeoutMs
    let value
    while (Date.now() < deadline) {
        value = await read()
        if (predicate(value)) return value
        await sleep(250)
    }
    throw new Error(`Timed out: ${message} (last value: ${JSON.stringify(value)})`)
}

const WORDS = 'invoice payment client report revenue ledger customer account order shipment delivery refund balance quarter margin forecast pipeline contract renewal subscription ticket support'.split(' ')
const text = (size, salt) => {
    let out = ''
    for (let i = 0; out.length < size; i++) out += `${WORDS[(i * 7 + salt) % WORDS.length]}${(i + salt) % 5 === 0 ? i : ''} `
    return out.slice(0, size)
}

function pairsOf(index) {
    if (index === 100) return 458
    if (index === 400) return 300
    return Math.floor((PAIRS - 758) / (ASSISTANTS - 2)) + (index % 9 === 0 ? 1 : 0)
}

function reply(sessionId, index, pairs, marker) {
    const parts = [{ type: 'text', text: `Checking the ledger for run ${index}. ${text(300, index)}` }]
    for (let k = 0; k < pairs; k++) {
        const toolCallId = `call_${sessionId}_${index}_${k}`
        parts.push({ type: 'tool-call', toolCallId, toolName: 'read_file', input: { path: `ledger/${index}/${k}.csv` }, providerExecuted: false })
        parts.push({ type: 'tool-result', toolCallId, toolName: 'read_file', output: { type: 'text', value: text(1000 + ((index * 97 + k) % 24) * 1000, index + k) } })
    }
    parts.push({ type: 'text', text: `Done with step ${index}.${marker ? ` ${marker}` : ''}` })
    return parts
}

function seedThread(engineAgentId, sessionId) {
    const db = new DatabaseSync(join(ENGINE_DATA, 'agents', engineAgentId, 'data', 'system.db'))
    db.exec('PRAGMA busy_timeout = 60000')
    const start = Date.now() - 30 * 24 * 3600 * 1000
    const step = (28 * 24 * 3600 * 1000) / (USERS + ASSISTANTS)
    let at = 0
    try {
        db.exec('BEGIN')
        db.prepare('INSERT INTO sessions (id, agent_id, title, status, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(sessionId, engineAgentId, 'Standing thread', 'open', 'api', new Date(start).toISOString(), new Date().toISOString())
        const insert = db.prepare('INSERT INTO messages (id, session_id, role, content_json, created_at) VALUES (?, ?, ?, ?, ?)')
        for (let i = 0; i < ASSISTANTS; i++) {
            if (i < USERS) insert.run(`${sessionId}-u${i}`, sessionId, 'user', JSON.stringify([{ type: 'text', text: `Run ${i}: ${text(5800, i)}` }]), new Date(start + step * at++).toISOString())
            insert.run(`${sessionId}-a${i}`, sessionId, 'assistant', JSON.stringify(reply(sessionId, i, pairsOf(i), i === ASSISTANTS - 1 ? END : null)), new Date(start + step * at++).toISOString())
        }
        db.exec('COMMIT')
    } catch (error) {
        db.exec('ROLLBACK')
        throw error
    } finally {
        db.close()
    }
}

function appendRun(engineAgentId, sessionId) {
    const db = new DatabaseSync(join(ENGINE_DATA, 'agents', engineAgentId, 'data', 'system.db'))
    db.exec('PRAGMA busy_timeout = 60000')
    try {
        const now = Date.now()
        const insert = db.prepare('INSERT INTO messages (id, session_id, role, content_json, created_at) VALUES (?, ?, ?, ?, ?)')
        insert.run(`${sessionId}-ran-u`, sessionId, 'user', JSON.stringify([{ type: 'text', text: 'One more run' }]), new Date(now).toISOString())
        insert.run(`${sessionId}-ran-a`, sessionId, 'assistant', JSON.stringify(reply(sessionId, 9000, 5, RAN)), new Date(now + 1).toISOString())
    } finally {
        db.close()
    }
}

async function engine({ engine_host: host, engine_api_key: apiKey }, method, path, body) {
    const response = await fetch(`http://${host}${path}`, { method, headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const answer = await response.text()
    if (!response.ok) throw new Error(`Engine ${method} ${path} answered ${response.status}: ${answer.slice(0, 300)}`)
    return answer ? JSON.parse(answer) : null
}

// What the page transferred for a conversation since `since` (CDP timestamps), and the longest task.
async function watchPage(page) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Network.enable')
    const requests = new Map()
    cdp.on('Network.requestWillBeSent', (event) => requests.set(event.requestId, { url: event.request.url, at: event.timestamp, encoded: 0 }))
    cdp.on('Network.loadingFinished', (event) => {
        const entry = requests.get(event.requestId)
        if (entry) entry.encoded = event.encodedDataLength
    })
    const mark = () => Math.max(0, ...[...requests.values()].map((entry) => entry.at))
    const transferred = (since, pattern) => [...requests.values()].filter((entry) => entry.at > since && pattern.test(entry.url)).reduce((sum, entry) => sum + entry.encoded, 0)
    const requested = (since, pattern) => [...requests.values()].filter((entry) => entry.at > since && pattern.test(entry.url)).map((entry) => entry.url)
    return { mark, transferred, requested }
}

const longestTask = (page, from) => page.evaluate((since) => Math.round(Math.max(0, ...(window.__longTasks ?? []).filter((task) => task.start >= since).map((task) => task.duration))), from)
const seen = (page, marker) => page.evaluate((m) => window.__seen?.[m] ?? null, marker)
const now = (page) => page.evaluate(() => performance.now())

// The element the conversation scrolls in: the first scrolling ancestor of its messages.
const scrollChat = (page, to) =>
    page.evaluate((where) => {
        let element = document.querySelector('[data-message-id]')?.parentElement
        while (element && !(element.scrollHeight > element.clientHeight && /auto|scroll/.test(getComputedStyle(element).overflowY))) element = element.parentElement
        if (!element) throw new Error('the conversation does not scroll')
        element.scrollTop = where === 'top' ? 0 : element.scrollHeight
    }, to)

export default async function longThread({ page, step, base, admin, workspaceId }) {
    await admin.from('workspaces').update({ subscription_status: 'active' }).eq('id', workspaceId)
    const { data: pool } = await admin.from('engine_pool').select('engine_api_key, engine_host').eq('claimed_by_workspace_id', workspaceId).single()
    const created = await engine(pool, 'POST', '/agents', { config: { name: `standing-${RUN}`, displayName: `Standing ${RUN}`, description: 'A thread that never closes' } })
    const { data: box } = await admin.from('spaces').insert({ workspace_id: workspaceId, name: `Box ${RUN}`, col_start: 0, row_start: 0, col_end: 7, row_end: 7, sidebar_order: 0 }).select('id').single()
    const { data: coworker, error } = await admin.from('agents').insert({ workspace_id: workspaceId, space_id: box.id, engine_agent_id: created.id, handle: `standing-${RUN}`, name: `Standing ${RUN}`, description: 'RER-700', col: 2, row: 2, sidebar_order: 0 }).select('id').single()
    if (error) throw new Error(`coworker: ${error.message}`)
    await engine(pool, 'GET', `/agents/${created.id}/sessions`)

    const engineSessionId = `standing-${RUN}`
    seedThread(created.id, engineSessionId)
    const at = new Date(Date.now() - 3600_000).toISOString()
    const { data: row, error: rowError } = await admin.from('sessions').insert({ agent_id: coworker.id, engine_session_id: engineSessionId, kind: 'thread', title: 'Standing thread', status: 'idle', source: 'api', first_message: 'Run 0', created_at: at, updated_at: at }).select('id').single()
    if (rowError) throw new Error(`session row: ${rowError.message}`)

    await page.addInitScript((markers) => {
        window.__longTasks = []
        window.__seen = {}
        try {
            new PerformanceObserver((list) => {
                for (const entry of list.getEntries()) window.__longTasks.push({ start: entry.startTime, duration: entry.duration })
            }).observe({ type: 'longtask', buffered: true })
        } catch {}
        const scan = (node) => {
            for (const marker of markers) if (window.__seen[marker] === undefined && node.textContent?.includes(marker)) window.__seen[marker] = performance.now()
        }
        const start = () => new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach(scan))).observe(document.documentElement, { childList: true, subtree: true })
        if (document.documentElement) start()
        else document.addEventListener('DOMContentLoaded', start)
    }, [END, RAN])

    // The home compiles once before anything is measured.
    await page.goto(`${base}/?agent=${coworker.id}`, { timeout: 240_000 })
    await page.waitForSelector('textarea', { timeout: 240_000 })
    const network = await watchPage(page)

    // Opening: the last turns only, without freezing the app.
    let since = network.mark()
    await page.goto(`${base}/?agent=${coworker.id}&session=${row.id}`, { waitUntil: 'commit' })
    await waitUntil(() => seen(page, END), (value) => value !== null, 'the last message of the thread shows')
    await sleep(3000)
    const opened = network.transferred(since, /\/api\/sessions\//)
    check(opened < OPEN_MAX_ENCODED_BYTES, `opening the thread transfers ${opened} bytes, under ${OPEN_MAX_ENCODED_BYTES}`)
    const openTask = await longestTask(page, 0)
    check(openTask < LONGEST_TASK_MS, `opening the thread blocks the app ${openTask} ms at most, under ${LONGEST_TASK_MS}`)
    await step('the thread opens on its last turns')

    // Scrolling up reads the turns before, and the message being read stays where it was.
    const firstBefore = await page.locator('[data-message-id]').first().getAttribute('data-message-id')
    since = network.mark()
    await scrollChat(page, 'top')
    await waitUntil(() => page.locator('[data-message-id]').first().getAttribute('data-message-id'), (id) => id !== firstBefore, 'older turns land above')
    check(network.requested(since, /\/api\/sessions\/[^/]+\/messages\?before=/).length > 0, 'scrolling up asks for the turns before the first message')
    const anchorTop = await page.locator(`[data-message-id="${firstBefore}"]`).evaluate((element) => element.getBoundingClientRect().top)
    check(anchorTop > -200, `the message read before stays in view after older turns land (${Math.round(anchorTop)} px from the top)`)
    await step('older turns land above')

    // A run ends in the thread on screen: only what is new comes back.
    await scrollChat(page, 'bottom')
    since = network.mark()
    const runStart = await now(page)
    await admin.from('sessions').update({ status: 'working', updated_at: new Date().toISOString() }).eq('id', row.id)
    await sleep(500)
    appendRun(created.id, engineSessionId)
    const runEnd = await now(page)
    await admin.from('sessions').update({ status: 'idle', updated_at: new Date().toISOString() }).eq('id', row.id)
    const ranAt = await waitUntil(() => seen(page, RAN), (value) => value !== null, 'the reply of the run shows', 20_000)
    const waited = Math.round(ranAt - runEnd)
    check(waited < NEW_MESSAGE_WITHIN_MS, `the reply of the run shows ${waited} ms after it ended, under ${NEW_MESSAGE_WITHIN_MS}`)
    await sleep(2000)
    const caughtUp = network.transferred(since, /\/transcript/)
    check(caughtUp < RUN_END_MAX_ENCODED_BYTES, `a run that ended transfers ${caughtUp} bytes, under ${RUN_END_MAX_ENCODED_BYTES}`)
    const runTask = await longestTask(page, runStart)
    check(runTask < LONGEST_TASK_MS, `a run that ended blocks the app ${runTask} ms at most, under ${LONGEST_TASK_MS}`)
    await step('a run that ended adds only what is new')

    // The Knowledge Base still opens at once with the thread on screen.
    const trigger = page.locator('button[aria-haspopup="menu"]').filter({ hasText: /workspace/i }).first()
    await trigger.click()
    const clicked = await now(page)
    await page.getByRole('menuitem', { name: /brain|knowledge/i }).click()
    await page.locator('[data-brain-workspace]').waitFor({ timeout: 30_000 })
    await waitUntil(() => page.locator('[data-brain-workspace] [data-slot="skeleton"]').count(), (count) => count === 0, 'the Knowledge Base loads', 30_000)
    const loaded = Math.round((await now(page)) - clicked)
    check(loaded < KNOWLEDGE_BASE_WITHIN_MS, `the Knowledge Base loads in ${loaded} ms with the thread on screen, under ${KNOWLEDGE_BASE_WITHIN_MS}`)
    await step('the Knowledge Base loads')
}
