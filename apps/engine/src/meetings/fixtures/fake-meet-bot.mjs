#!/usr/bin/env node
// A stand-in for rerun-meet: gets let in, hears a line, echoes what it is asked to write in the chat,
// and leaves when told to. Used by the tests and by `verify:ui` (RERUN_MEET_PATH).
import { createInterface } from 'node:readline'

const say = event => process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`)
const args = process.argv.slice(2)
const name = args[args.indexOf('--name') + 1] ?? 'Coworker'
const step = Number(process.env.FAKE_MEET_STEP_MS ?? 50)
const wait = ms => new Promise(done => setTimeout(done, ms))

say({ type: 'state', status: 'joining' })
await wait(step)
say({ type: 'state', status: 'awaiting_admission' })
await wait(step)
say({ type: 'state', status: 'active' })
await wait(step)
say({ type: 'transcript', speaker: 'Sam', text: `${name.split(' ')[0]}, where is the Q4 sheet?`, completed: true })
say({ type: 'chat', from: 'Sam', text: 'Thanks for joining' })

createInterface({ input: process.stdin }).on('line', line => {
    const act = JSON.parse(line)
    if (act.action === 'chat_send') say({ type: 'chat_sent', posted: true })
    if (act.action === 'leave') {
        say({ type: 'state', status: 'completed', reason: 'stopped' })
        process.exit(0)
    }
})
