// Smoke test of the Windows screen helper, on a Windows desktop with a session open (the CI runner, a
// test VM): it lists the windows, drives a Notepad (click, type, keys), captures it and Edge, and checks
// that the watch does not take its own events for the person's.
//
//   node native/win/smoke.mjs [path to rerun-screen-helper.exe]
import { execFileSync, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const helperPath = resolve(process.argv[2] ?? join(here, 'build', process.arch === 'arm64' ? 'arm64' : 'x64', 'rerun-screen-helper.exe'))
const TYPED = 'Rerun é 🚀 ok'
const sleep = ms => new Promise(done => setTimeout(done, ms))
const failures = []
const check = (ok, what) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
    if (!ok) failures.push(what)
}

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
            message.ok ? done(message) : fail(new Error(`${cmd}: ${message.error}`))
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

// A capture is real when it is the window's size and not one flat colour (a black or empty picture).
function checkCapture(capture, window, what, file) {
    const bytes = readFileSync(file)
    check(bytes.length === capture.width * capture.height * 4, `${what}: ${capture.width}x${capture.height} BGRA`)
    check(Math.abs(capture.width - window.width) <= 2 && Math.abs(capture.height - window.height) <= 2, `${what}: the size of the window (${window.width}x${window.height})`)
    const colours = new Set()
    for (let offset = 0; offset < bytes.length; offset += 4 * 97) colours.add(bytes.readUInt32LE(offset))
    check(colours.size > 4, `${what}: not one flat colour (${colours.size} colours sampled)`)
}

const dir = mkdtempSync(join(tmpdir(), 'rerun-smoke-'))
const notepad = spawn('notepad.exe', [], { detached: true, stdio: 'ignore' })
try {
    await started
    check(true, `helper started (${helperPath})`)
    const state = await request('state')
    check(state.locked === false && state.displayAsleep === false && state.accessibility === true, `state: ${JSON.stringify({ locked: state.locked, displayAsleep: state.displayAsleep })}`)

    const pad = await waitForWindow(window => /notepad/i.test(window.app) || /notepad/i.test(window.title), 'Notepad')
    check(/^\d+$/.test(pad.id) && pad.width > 0, `windows lists Notepad: ${pad.app} · ${pad.title} at ${pad.x},${pad.y} ${pad.width}x${pad.height}`)
    check(!pad.elevated, 'Notepad is not seen as run as administrator')

    await request('watch', { on: true })
    await request('raise', { windowId: pad.id, pid: pad.pid, title: pad.title, x: pad.x, y: pad.y })
    const center = { x: pad.x + pad.width / 2, y: pad.y + pad.height / 2 }
    const hit = await request('windowAt', center)
    check(hit.windowId === pad.id, `windowAt the centre is Notepad (${hit.windowId})`)
    await request('click', { ...center, button: 'left', double: false })
    const cursor = await request('cursor')
    check(Math.abs(cursor.x - center.x) <= 2 && Math.abs(cursor.y - center.y) <= 2, `the click landed where asked (${cursor.x},${cursor.y})`)
    await request('type', { text: TYPED })
    await request('key', { combo: 'ctrl+a' })
    await request('key', { combo: 'ctrl+c' })
    await sleep(300)
    const clipboard = execFileSync('powershell', ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw'], { encoding: 'utf8' }).trim()
    check(clipboard === TYPED, `typed text read back: ${JSON.stringify(clipboard)}`)
    await request('scroll', { ...center, dx: 0, dy: -3 })
    await sleep(400)
    check(humans.length === 0, `the watch took none of the helper's own input for the person's (${humans.map(event => `${event.kind} during ${event.during}`).join(', ') || 'none'})`)
    await request('watch', { on: false })

    const padFile = join(dir, 'notepad.bgra')
    checkCapture(await request('capture', { windowId: pad.id, path: padFile }), pad, 'notepad', padFile)

    // A dialog a window opens is a window of its own, owned by that window, as a file picker is: it is
    // listed with its owner, a click on it says so, and the owner's capture draws it. Notepad holds typed
    // text by now, so ctrl+o opens its prompt to save it first, or the Open dialog on a newer Notepad.
    await request('raise', { windowId: pad.id, pid: pad.pid, title: pad.title, x: pad.x, y: pad.y })
    await request('key', { combo: 'ctrl+o' })
    const picker = await waitForWindow(window => window.owner === pad.id, 'a dialog Notepad opened')
    check(true, `a dialog Notepad opened is listed with Notepad as its owner: ${picker.title}`)
    const onPicker = await request('windowAt', { x: picker.x + picker.width / 2, y: picker.y + picker.height / 2 })
    check(onPicker.windowId === picker.id && onPicker.owner === pad.id, `windowAt on that dialog names its owner (${onPicker.windowId}, owner ${onPicker.owner})`)
    const withPicker = join(dir, 'notepad-picker.bgra')
    checkCapture(await request('capture', { windowId: pad.id, path: withPicker }), pad, 'notepad with that dialog', withPicker)
    const [before, after] = [readFileSync(padFile), readFileSync(withPicker)]
    let changed = 0
    for (let offset = 0; offset < Math.min(before.length, after.length); offset += 4 * 97) if (before.readUInt32LE(offset) !== after.readUInt32LE(offset)) changed++
    check(changed > 50, `the capture of Notepad draws that dialog over it (${changed} sampled pixels changed)`)
    await request('key', { combo: 'escape' })
    let gone = false
    for (let attempt = 0; attempt < 20 && !gone; attempt++) {
        await sleep(250)
        gone = !(await request('windows')).windows.some(window => window.id === picker.id)
    }
    check(gone, 'the dialog leaves the list once closed')

    const unknown = await request('key', { combo: 'ctrl+nope' }).catch(err => err.message)
    check(typeof unknown === 'string' && unknown.includes('is not a key'), `an unknown key is refused: ${unknown}`)
    const twoKeys = await request('key', { combo: 'alt+x+tab' }).catch(err => err.message)
    check(typeof twoKeys === 'string' && twoKeys.includes('names two keys'), `a combo of two keys is refused: ${twoKeys}`)

    const page = `data:text/html,<body style="margin:0;background:linear-gradient(90deg,%23e33,%2333e)"><h1 style="color:white;font:64px sans-serif">Rerun smoke</h1>`
    const edge = spawn('cmd', ['/c', 'start', 'msedge', '--new-window', '--no-first-run', page], { stdio: 'ignore' })
    edge.unref()
    const browser = await waitForWindow(window => /edge/i.test(window.app), 'Edge')
    await sleep(2000)
    const edgeFile = join(dir, 'edge.bgra')
    checkCapture(await request('capture', { windowId: browser.id, path: edgeFile }), browser, 'edge (GPU)', edgeFile)
} catch (err) {
    check(false, err.message)
} finally {
    helper.stdin.end()
    try {
        process.kill(notepad.pid)
    } catch {}
    try {
        execFileSync('taskkill', ['/IM', 'msedge.exe', '/F'], { stdio: 'ignore' })
    } catch {}
    rmSync(dir, { recursive: true, force: true })
}
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nall checks passed')
process.exit(failures.length ? 1 : 0)
