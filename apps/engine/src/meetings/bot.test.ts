import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-meet-bot-'))
process.env.RERUN_MEET_PATH = fileURLToPath(new URL('./fixtures/fake-meet-bot.mjs', import.meta.url))

const { afterEach, describe, expect, it, vi } = await import('vitest')
vi.doMock('../tools/virtual-display.js', () => ({ holdDisplay: async () => ({ display: null, startedByEngine: false, release: () => {} }), displayEnv: () => ({}) }))
const { MEET_VERSION, meetBotsRunning, startMeetBot, updateInstalledMeet } = await import('./bot.js')
const { meetToolsDir } = await import('../config/paths.js')
import type { MeetBotEvent } from './events.js'

describe('the bot of a call', () => {
    it('tells what happens in the call, writes in its chat, and leaves when asked', async () => {
        const events: MeetBotEvent[] = []
        const exited = new Promise<void>(done => {
            void startMeetBot({ botId: 'b1', meetingId: 'm1', agentId: 'ava', url: 'https://meet.google.com/abc-defg-hij', name: 'Ava Martin', onEvent: event => events.push(event), onExit: () => done() }).then(async bot => {
                expect(meetBotsRunning()).toBe(1)
                await vi.waitFor(() => expect(events.some(event => event.type === 'chat')).toBe(true))
                bot.send({ action: 'chat_send', text: 'Hello' })
                await vi.waitFor(() => expect(events.some(event => event.type === 'chat_sent')).toBe(true))
                bot.leave()
            })
        })
        await exited
        expect(events.map(event => (event.type === 'state' ? event.status : event.type))).toEqual(['joining', 'awaiting_admission', 'active', 'transcript', 'chat', 'chat_sent', 'completed'])
        expect(events.find(event => event.type === 'transcript')).toMatchObject({ speaker: 'Sam', text: 'Ava, where is the Q4 sheet?', completed: true })
        expect(meetBotsRunning()).toBe(0)
    })
})

// An `npm` that lays out the bot and a Playwright whose `install` makes the browsers folder; `xclip` is
// there too, so that nothing is installed on the machine that runs the test.
function fakeNpm(script: string): void {
    const bin = mkdtempSync(resolve(tmpdir(), 'rerun-meet-npm-'))
    for (const [name, body] of [['npm', script], ['xclip', '']]) {
        writeFileSync(resolve(bin, name!), `#!/bin/sh\n${body}\n`)
        chmodSync(resolve(bin, name!), 0o755)
    }
    vi.stubEnv('PATH', [bin, process.env.PATH].join(delimiter))
}

const NPM_INSTALL = `modules="$3/node_modules"
mkdir -p "$modules/rerun-meet/dist" "$modules/playwright"
echo "" > "$modules/rerun-meet/dist/cli.js"
echo "require('node:fs').mkdirSync(process.env.PLAYWRIGHT_BROWSERS_PATH)" > "$modules/playwright/cli.js"`

describe('the bot a machine already has', () => {
    const versions = () => readdirSync(resolve(meetToolsDir(MEET_VERSION), '..'))

    afterEach(() => vi.unstubAllEnvs())

    it('moves to the pin when the engine starts, and a machine without one is left alone', async () => {
        vi.stubEnv('RERUN_MEET_PATH', '')
        fakeNpm(NPM_INSTALL)
        expect(await updateInstalledMeet()).toBe('absent')
        expect(existsSync(meetToolsDir(MEET_VERSION))).toBe(false)

        mkdirSync(meetToolsDir('0.1.0'), { recursive: true })
        fakeNpm('mkdir -p "$3/node_modules"; exit 1')
        await expect(updateInstalledMeet()).rejects.toThrow()
        expect(versions()).toEqual(['0.1.0'])

        fakeNpm(NPM_INSTALL)
        expect(await updateInstalledMeet()).toBe('updated')
        expect(versions()).toEqual([MEET_VERSION])
        expect(await updateInstalledMeet()).toBe('current')
    })
})
