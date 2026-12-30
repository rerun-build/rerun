// Smoke test of the Mac screen helper, on a Mac with a session open and Accessibility given to the
// terminal that runs it: it drives a TextEdit of its own (click, type, keys) and reads the text
// back, then checks that the watch does not take its own events for the person's. The text of the
// clipboard, which the read back goes through, is put back at the end.
//
//   node native/mac/smoke.mjs [path to rerun-screen-helper]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { check, finish, sleep, startHelper } from '../smoke-harness.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const helperPath = resolve(process.argv[2] ?? join(here, 'build', 'rerun-screen-helper'))
const { helper, started, humans, request } = startHelper(helperPath)

const textEditPids = () => {
    try {
        return execFileSync('pgrep', ['-x', 'TextEdit'], { encoding: 'utf8' }).split('\n').filter(Boolean).map(Number)
    } catch (err) {
        if (err.status === 1) return []
        throw err
    }
}

// A TextEdit of its own, told apart by its pid, so a document the person has open is never typed into.
async function openOwnTextEdit(file) {
    const theirs = new Set(textEditPids())
    execFileSync('open', ['-n', '-a', 'TextEdit', file, '--args', '-ApplePersistenceIgnoreState', 'YES'])
    for (let attempt = 0; attempt < 40; attempt++) {
        const ours = (await request('windows')).windows.find(window => window.app === 'TextEdit' && !theirs.has(window.pid))
        if (ours) return ours
        await sleep(500)
    }
    throw new Error('the TextEdit document never showed')
}

const pasteboard = () => execFileSync('pbpaste', { encoding: 'utf8' })
const savedClipboard = pasteboard()
const dir = mkdtempSync(join(tmpdir(), 'rerun-smoke-'))
const file = join(dir, 'rerun-smoke.txt')
writeFileSync(file, '')
let document
try {
    await started
    check(true, `helper started (${helperPath})`)
    const state = await request('state')
    check(state.locked === false && state.displayAsleep === false && state.accessibility === true, `state: ${JSON.stringify(state)}`)

    document = await openOwnTextEdit(file)
    check(true, `windows lists the TextEdit document at ${document.x},${document.y} ${document.width}x${document.height}`)
    const raise = { pid: document.pid, title: document.title, x: document.x, y: document.y }
    const center = { x: document.x + document.width / 2, y: document.y + document.height / 2 }
    const readBack = async () => {
        await request('raise', raise)
        await request('key', { combo: 'cmd+a' })
        await request('key', { combo: 'cmd+c' })
        await sleep(300)
        return pasteboard()
    }

    await request('watch', { on: true })
    await request('raise', raise)
    await request('click', { ...center, button: 'left', double: false })
    await request('type', { text: 'Alpha' })
    check((await readBack()) === 'Alpha', 'type writes in the document')

    // RER-1817: the combo just pressed (cmd+c) used to stay on what came next, so this text landed as
    // Cmd+text and wrote nothing.
    await request('type', { text: 'Bravo' })
    await request('type', { text: ' Charlie' })
    const afterCombo = await readBack()
    check(afterCombo === 'Bravo Charlie', `type after a combo with Cmd replaces the selection: ${JSON.stringify(afterCombo)}`)

    await request('raise', raise)
    await request('key', { combo: 'right' })
    await request('type', { text: ' ' })
    await request('key', { combo: 'shift+x' })
    await request('type', { text: ' é 🚀' })
    const mixed = await readBack()
    check(mixed === 'Bravo Charlie X é 🚀', `keys and accented text mix: ${JSON.stringify(mixed)}`)

    await sleep(400)
    check(humans.length === 0, `the watch took none of the helper's own input for the person's (${humans.map(event => `${event.kind} during ${event.during}`).join(', ') || 'none'})`)
    await request('watch', { on: false })
} catch (err) {
    check(false, err.message)
} finally {
    if (document) {
        try {
            process.kill(document.pid)
        } catch (err) {
            if (err.code !== 'ESRCH') console.log(`could not close the TextEdit document: ${err.message}`)
        }
    }
    execFileSync('pbcopy', { input: savedClipboard })
    helper.stdin.end()
    rmSync(dir, { recursive: true, force: true })
}
finish()
