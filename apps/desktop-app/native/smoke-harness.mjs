// What the smoke tests of the Windows and Linux screen helpers share (`win/smoke.mjs`, `linux/smoke.mjs`):
// the helper started over its line protocol, the checks and their report, the capture check.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

export const TYPED = 'Rerun é 🚀 ok'
export const sleep = ms => new Promise(done => setTimeout(done, ms))

const failures = []
export const check = (ok, what) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
    if (!ok) failures.push(what)
}

export function startHelper(helperPath) {
    const helper = spawn(helperPath, [String(process.pid)], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, RERUN_SCREEN_TRACE: '1' } })
    helper.on('exit', (code, signal) => console.log(`helper exited: ${code ?? signal}`))
    const pending = new Map()
    const humans = []
    let nextId = 1
    let inFlight = 'nothing'
    let ready
    const started = new Promise(done => (ready = done))
    createInterface({ input: helper.stdout }).on('line', line => {
        const message = JSON.parse(line)
        if (message.event === 'ready') return ready()
        if (message.event === 'human') return humans.push({ kind: message.kind, during: inFlight })
        pending.get(message.id)?.(message)
        pending.delete(message.id)
    })
    const request = (cmd, fields = {}) =>
        new Promise((done, fail) => {
            const id = nextId++
            inFlight = cmd
            const timer = setTimeout(() => fail(new Error(`no answer to ${cmd}`)), 15_000)
            pending.set(id, message => {
                clearTimeout(timer)
                if (message.ok) done(message)
                else fail(new Error(`${cmd}: ${message.error}`))
            })
            helper.stdin.write(`${JSON.stringify({ ...fields, id, cmd })}\n`)
        })

    async function waitForWindow(match, what) {
        for (let attempt = 0; attempt < 40; attempt++) {
            const { windows } = await request('windows')
            const found = windows.find(match)
            if (found) return found
            await sleep(500)
        }
        const { windows } = await request('windows')
        throw new Error(`${what} never showed. Windows: ${windows.map(window => `${window.app} (${window.title})`).join(', ')}`)
    }

    return { helper, started, humans, request, waitForWindow }
}

// A capture is real when it is the window's size and not one flat colour (a black or empty picture).
export function checkCapture(capture, window, what, file) {
    const bytes = readFileSync(file)
    check(bytes.length === capture.width * capture.height * 4, `${what}: ${capture.width}x${capture.height} BGRA`)
    check(Math.abs(capture.width - window.width) <= 2 && Math.abs(capture.height - window.height) <= 2, `${what}: the size of the window (${window.width}x${window.height})`)
    const colours = new Set()
    for (let offset = 0; offset < bytes.length; offset += 4 * 97) colours.add(bytes.readUInt32LE(offset))
    check(colours.size > 4, `${what}: not one flat colour (${colours.size} colours sampled)`)
}

export function finish() {
    console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nall checks passed')
    process.exit(failures.length ? 1 : 0)
}
