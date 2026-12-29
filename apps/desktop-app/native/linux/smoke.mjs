// Smoke test of the Linux screen helper, on an X display with a window manager (the CI runner under Xvfb
// and openbox, a test VM): it lists the windows, drives an xterm (click, type, keys), captures it with a
// dialog it owns and Chrome, and checks that the watch does not take its own events for the person's.
//
//   node native/linux/smoke.mjs [path to rerun-screen-helper]
//
// Needs xterm, zenity, xprop and setxkbmap, and Google Chrome or Chromium for the last check. With
// SMOKE_COMPOSITED=0, it checks a desktop without a compositing manager (the runner without xcompmgr).
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, checkCapture, finish, sleep, startHelper, TYPED } from '../smoke-harness.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const COMPOSITED = process.env.SMOKE_COMPOSITED !== '0'
const helperPath = resolve(process.argv[2] ?? join(here, 'build', 'rerun-screen-helper'))
const { helper, started, humans, request, waitForWindow } = startHelper(helperPath)

const background = (command, args) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } })
    child.unref()
    return child
}
const kill = child => {
    try {
        if (child) process.kill(-child.pid)
    } catch {}
}

function sampledChanges(before, after) {
    let changed = 0
    for (let offset = 0; offset < Math.min(before.length, after.length); offset += 4 * 97) if (before.readUInt32LE(offset) !== after.readUInt32LE(offset)) changed++
    return changed
}

const dir = mkdtempSync(join(tmpdir(), 'rerun-smoke-'))
const typedFile = join(dir, 'typed.txt')
// The terminal writes what is typed in it, once Return is pressed, to a file the test reads back.
const terminal = background('xterm', ['-u8', '-fa', 'DejaVu Sans Mono', '-fs', '14', '-geometry', '80x24+40+40', '-T', 'rerun-smoke', '-e', 'sh', '-c', `stty -echoctl; cat > '${typedFile}'`])
let dialog = null
let browser = null
try {
    await started
    check(true, `helper started (${helperPath})`)
    const state = await request('state')
    check(state.locked === false && state.displayAsleep === false && state.accessibility === true && state.wayland === false && state.composited === COMPOSITED, `state: ${JSON.stringify({ locked: state.locked, displayAsleep: state.displayAsleep, wayland: state.wayland, composited: state.composited })}`)
    check(Array.isArray((await request('screens')).screens), 'screens answers a list')

    const term = await waitForWindow(window => window.title === 'rerun-smoke', 'xterm')
    check(/^\d+$/.test(term.id) && term.width > 0 && term.pid > 0, `windows lists xterm: ${term.app} · ${term.title} at ${term.x},${term.y} ${term.width}x${term.height}, pid ${term.pid}`)

    await request('watch', { on: true })
    await request('raise', { windowId: term.id, pid: term.pid, title: term.title, x: term.x, y: term.y })
    const center = { x: term.x + term.width / 2, y: term.y + term.height / 2 }
    const hit = await request('windowAt', center)
    check(hit.windowId === term.id, `windowAt the centre is xterm (${hit.windowId})`)
    const ignored = await request('windowAt', { ...center, ignore: [term.id] })
    check(ignored.windowId !== term.id, `windowAt skips a window it is told to ignore (${ignored.windowId ?? 'nothing'})`)
    await request('click', { ...center, button: 'left', double: false })
    const cursor = await request('cursor')
    check(Math.abs(cursor.x - center.x) <= 2 && Math.abs(cursor.y - center.y) <= 2, `the click landed where asked (${cursor.x},${cursor.y})`)
    await request('type', { text: `${TYPED}\n` })
    await request('key', { combo: 'shift+a' })
    await request('key', { combo: 'Return' })
    await sleep(500)
    const typed = existsSync(typedFile) ? readFileSync(typedFile, 'utf8') : ''
    check(typed === `${TYPED}\nA\n`, `typed text read back: ${JSON.stringify(typed)}`)
    // A Russian layout first: no key of it types Latin letters, which go on spare keys.
    execFileSync('setxkbmap', ['-layout', 'ru,us'])
    await request('type', { text: `${TYPED}\n` })
    execFileSync('setxkbmap', ['-layout', 'us'])
    await sleep(500)
    const typedRussian = readFileSync(typedFile, 'utf8').slice(typed.length)
    check(typedRussian === `${TYPED}\n`, `typed with the Russian layout on: ${JSON.stringify(typedRussian)}`)
    await request('scroll', { ...center, dx: 0, dy: -3 })
    await request('drag', { x: center.x - 40, y: center.y, toX: center.x + 40, toY: center.y })
    await sleep(400)
    check(humans.length === 0, `the watch took none of the helper's own input for the person's (${humans.map(event => `${event.kind} during ${event.during}`).join(', ') || 'none'})`)
    await request('watch', { on: false })

    const termFile = join(dir, 'xterm.bgra')
    checkCapture(await request('capture', { windowId: term.id, path: termFile }), term, 'xterm', termFile)

    // Another window over it: the capture is still of xterm, compositing manager or not.
    const cover = background('xterm', ['-bg', 'red', '-geometry', '60x16+80+80', '-T', 'rerun-smoke-cover', '-e', 'sleep', '60'])
    const covering = await waitForWindow(window => window.title === 'rerun-smoke-cover', 'the covering xterm')
    await sleep(500)
    // Its title bar, drawn by openbox, lies over xterm: a click there lands on it, not on xterm.
    const onTitleBar = await request('windowAt', { x: covering.x + 40, y: covering.y - 8 })
    check(onTitleBar.windowId === covering.id, `windowAt on the title bar of a window over xterm names that window (${onTitleBar.windowId})`)
    const coveredFile = join(dir, 'xterm-covered.bgra')
    checkCapture(await request('capture', { windowId: term.id, path: coveredFile }), term, 'xterm under another window', coveredFile)
    check(sampledChanges(readFileSync(termFile), readFileSync(coveredFile)) < 20, 'the capture of a covered xterm does not show what covers it')
    kill(cover)

    // A dialog a window opens is a window of its own, transient for that window, as a file picker is: it
    // is listed with its owner, a click on it says so, and the owner's capture draws it. Zenity 4 dropped
    // --attach: the dialog is made transient for xterm by hand.
    dialog = background('zenity', ['--info', '--title', 'rerun-smoke-dialog', '--text', 'Rerun smoke'])
    const shown = await waitForWindow(window => window.title === 'rerun-smoke-dialog', 'the zenity dialog')
    execFileSync('xprop', ['-id', shown.id, '-f', 'WM_TRANSIENT_FOR', '32c', '-set', 'WM_TRANSIENT_FOR', term.id])
    const owned = await waitForWindow(window => window.owner === term.id, 'a dialog transient for xterm')
    check(true, `a dialog attached to xterm is listed with xterm as its owner: ${owned.title}`)
    const onDialog = await request('windowAt', { x: owned.x + owned.width / 2, y: owned.y + owned.height / 2 })
    check(onDialog.windowId === owned.id && onDialog.owner === term.id, `windowAt on that dialog names its owner (${onDialog.windowId}, owner ${onDialog.owner})`)
    const withDialog = join(dir, 'xterm-dialog.bgra')
    checkCapture(await request('capture', { windowId: term.id, path: withDialog }), term, 'xterm with that dialog', withDialog)
    const changed = sampledChanges(readFileSync(termFile), readFileSync(withDialog))
    check(changed > 50, `the capture of xterm draws that dialog over it (${changed} sampled pixels changed)`)
    kill(dialog)
    dialog = null
    let gone = false
    for (let attempt = 0; attempt < 20 && !gone; attempt++) {
        await sleep(250)
        gone = !(await request('windows')).windows.some(window => window.id === owned.id)
    }
    check(gone, 'the dialog leaves the list once closed')

    const unknown = await request('key', { combo: 'ctrl+nope' }).catch(err => err.message)
    check(typeof unknown === 'string' && unknown.includes('is not a key'), `an unknown key is refused: ${unknown}`)
    const twoKeys = await request('key', { combo: 'alt+x+tab' }).catch(err => err.message)
    check(typeof twoKeys === 'string' && twoKeys.includes('names two keys'), `a combo of two keys is refused: ${twoKeys}`)

    const chrome = ['google-chrome', 'chromium', 'chromium-browser'].find(name => {
        try {
            execFileSync('which', [name], { stdio: 'ignore' })
            return true
        } catch {
            return false
        }
    })
    if (!chrome) {
        check(false, 'Google Chrome or Chromium is installed, for its capture')
    } else {
        const page = `data:text/html,<body style="margin:0;background:linear-gradient(90deg,%23e33,%2333e)"><h1 style="color:white;font:64px sans-serif">Rerun smoke</h1>`
        browser = background(chrome, ['--ozone-platform=x11', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${join(dir, 'chrome')}`, '--new-window', '--window-size=900,700', page])
        const window = await waitForWindow(item => /chrom/i.test(item.app) || /Rerun smoke/.test(item.title), 'Chrome')
        check(/chrom/i.test(window.app), `Chrome is named by its desktop entry: ${window.app}`)
        await sleep(2000)
        const chromeFile = join(dir, 'chrome.bgra')
        checkCapture(await request('capture', { windowId: window.id, path: chromeFile }), window, 'chrome (GPU)', chromeFile)
    }
} catch (err) {
    check(false, err.message)
} finally {
    helper.stdin.end()
    for (const child of [terminal, dialog, browser]) kill(child)
    rmSync(dir, { recursive: true, force: true })
}
finish()
