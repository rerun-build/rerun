#!/usr/bin/env node
// The raw screens behind the App Store and Google Play screenshots, taken from the real app on a
// seeded workspace: no lab route, no mock. The admin lab `app-store` frames them
// (cloud/apps/admin/app/render/lab/app-store), the `store-submit` skill uploads the result.
//
// Three commands, in this order:
//
//   seed    On the machine that runs the local stack (Supabase, the hub, never production). Creates
//           the test account, starts a local engine for its workspace, writes the Acme Studio demo
//           workspace into both (scripts/docs-media/demo-workspace.mjs), adds an AI connection on
//           OPENROUTER_API_KEY (the test key, never a production one) and writes the deep links of
//           each shot to .context/store-shots/links.json.
//   code    Same machine: prints the sign-in code the app just asked for, for that account.
//   shoot   Where the EAS CLI is signed in, against the Expo Cloud session described by
//           apps/mobile/.env.eas-simulator, with the app signed in as the test account. Opens each
//           screen, in light then dark, and writes <out>/{light,dark}/<id>.png.
//
//   node apps/mobile/scripts/capture-store-shots.mjs seed
//   node apps/mobile/scripts/capture-store-shots.mjs code
//   node apps/mobile/scripts/capture-store-shots.mjs shoot [--ipad | --duo] [--out <dir>] [id ...]
//
// The device reaches the local stack through tunnels: the `expo-cloud-simulator` skill of Rerun Cloud
// starts them (branch-stack.sh) and says how to sign the app in. Source the .context/expo-cloud/branch-stack.env
// it writes before `seed`: the workspace logo is stored at the hub's address as the device sees it
// (EXPO_PUBLIC_API_URL), and a device that cannot reach this machine's localhost shows the initials instead.
// Android is not covered: Expo Cloud does not hold an Android session, the Play captures in place stay.
//
// On an iPad and an unfolded Duo the home is the two-column view (it opens the last conversation).

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { COWORKERS, seedDemoWorkspace } from '../../../scripts/docs-media/demo-workspace.mjs'
import { ENGINE_PORT, PORT, REPO_ROOT, assertLocalProfile, chromium, fail, failEnvironment, linkTestEngine, listeningPid, localStack, log, migrateLocalStack, signIn, testAccount, waitFor } from '../../../scripts/verify/shared.mjs'

const MOBILE_DIR = join(REPO_ROOT, 'apps/mobile')
const WORK_DIR = join(REPO_ROOT, '.context/store-shots')
const LINKS_FILE = join(WORK_DIR, 'links.json')
const DATA_DIR = join(WORK_DIR, 'engine-data')
const STORE_OUT_DIR = join(REPO_ROOT, 'cloud/apps/admin/public/render-lab/app-store')
const STORE_EMAIL = 'store-shots@rerun.local'
// An EAS development build keeps the store bundle id.
const APP_ID = process.env.RERUN_IOS_BUNDLE_ID ?? 'build.rerun.app'
// Fast and cheap: the run only has to be seen working.
const MODEL = process.env.STORE_SHOTS_MODEL ?? 'google/gemini-3.8-flash'
// Long enough to still be running when the dark capture is taken.
const WORKING_PROMPT = 'Find 20 design agencies in Lisbon that work with software companies. Open the site of each one before you keep it, then give me the list with one line on why it fits.'
// A chat opened through the tunnel takes this long to load its history and scroll to its end.
const SETTLE_MS = 6_000
const APPEARANCE_MS = 3_000
const RUN_STARTED_MS = 6_000

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

function shotLinks(workspaceId) {
    const chatWith = (coworker) => `rerun://chat/general?to=${coworker.id}&workspace=${workspaceId}`
    return [
        { id: 'home', url: 'rerun://' },
        { id: 'manager', url: `rerun://chat/last?workspace=${workspaceId}` },
        { id: 'working', url: chatWith(COWORKERS.leadScout), send: WORKING_PROMPT },
        { id: 'approval', url: chatWith(COWORKERS.invoiceChaser) },
        { id: 'providers', url: 'rerun://providers' },
    ]
}

// Detached with its log in a file: an engine that writes through this process stops answering the
// moment the seed is over.
async function startDetachedEngine(base, apiKey) {
    const running = listeningPid(ENGINE_PORT)
    if (running) {
        process.kill(Number(running))
        while (listeningPid(ENGINE_PORT)) await wait(500)
    }
    rmSync(DATA_DIR, { recursive: true, force: true })
    const logFile = openSync(join(WORK_DIR, 'engine.log'), 'a')
    const env = { ...process.env, RERUN_PORT: String(ENGINE_PORT), RERUN_HOST: '127.0.0.1', RERUN_API_KEY: apiKey, RERUN_HUB_BASE_URL: base, RERUN_DATA_DIR: DATA_DIR }
    spawn('pnpm', ['--filter', 'rerun-engine', 'dev'], { cwd: REPO_ROOT, env, detached: true, stdio: ['ignore', logFile, logFile] }).unref()
}

async function engineCall(apiKey, method, path, body) {
    const response = await fetch(`http://127.0.0.1:${ENGINE_PORT}${path}`, { method, headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const text = await response.text()
    if (!response.ok) fail(`Engine ${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`)
    return text ? JSON.parse(text) : null
}

// The model the `working` run is served by, and the one key the providers screen lists.
async function addAiConnection(apiKey) {
    const key = process.env.OPENROUTER_API_KEY
    if (!key) {
        log('No OPENROUTER_API_KEY: no AI connection is added, so `working` and `providers` cannot be captured.')
        return false
    }
    const connection = await engineCall(apiKey, 'POST', '/connections', { name: 'OpenRouter', provider: 'openrouter', models: [MODEL], keys: { OPENROUTER_API_KEY: key } })
    await engineCall(apiKey, 'PUT', '/connections/default', { connectionId: connection.id, model: MODEL })
    return true
}

async function seed() {
    mkdirSync(WORK_DIR, { recursive: true })
    const stack = localStack()
    assertLocalProfile(stack)
    if (migrateLocalStack()) failEnvironment(`Migrations were just applied: restart the hub on port ${PORT}, it still holds the old schema, then run \`seed\` again.`)
    const base = `http://localhost:${PORT}`
    const deviceHub = process.env.EXPO_PUBLIC_API_URL ?? base
    await waitFor(`${base}/api/version`)

    const account = await testAccount(stack, { fresh: false, email: STORE_EMAIL })
    // The first sign-in in a browser is what gives a new account its workspace.
    const browser = await chromium.launch({ headless: true, args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests'] })
    try {
        await signIn(await browser.newContext(), base, account)
    } finally {
        await browser.close()
    }

    const { workspaceId, apiKey } = await linkTestEngine(account.admin, account.userId)
    await startDetachedEngine(base, apiKey)
    await waitFor(`http://127.0.0.1:${ENGINE_PORT}/health`)
    log(`The workspace logo is served from ${deviceHub}.`)
    await seedDemoWorkspace({ admin: account.admin, workspaceId, userId: account.userId, email: account.email, apiKey, dataDir: DATA_DIR, hubUrl: deviceHub })
    const connected = await addAiConnection(apiKey)

    // A code still good for the address makes the hub mail that one again, which never arrives locally.
    await account.admin.from('sign_in_codes').delete().eq('email', STORE_EMAIL)

    const shots = shotLinks(workspaceId).filter((shot) => connected || !['working', 'providers'].includes(shot.id))
    writeFileSync(LINKS_FILE, `${JSON.stringify({ email: STORE_EMAIL, workspaceId, shots }, null, 4)}\n`)
    log(`Seeded workspace ${workspaceId}. Sign the app in as ${STORE_EMAIL}, then run \`shoot\`. Links: ${LINKS_FILE}`)
}

async function mailedCode(mailpit) {
    const found = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${STORE_EMAIL}`)}`)).json()
    const latest = found.messages?.[0]
    if (!latest) return null
    const message = await (await fetch(`${mailpit}/api/v1/message/${latest.ID}`)).json()
    return message.Text?.match(/\b\d{6}\b/)?.[0] ?? null
}

async function code() {
    const stack = localStack()
    const { createClient } = await import('@supabase/supabase-js')
    const admin = createClient(stack.url, stack.secretKey, { auth: { persistSession: false } })
    const { data: stored } = await admin.from('sign_in_codes').select('code').eq('email', STORE_EMAIL).maybeSingle()
    const status = spawnSync('pnpm', ['exec', 'supabase', 'status', '-o', 'env'], { cwd: REPO_ROOT, encoding: 'utf8' }).stdout ?? ''
    const mailpit = status.match(/^(?:MAILPIT|INBUCKET)_URL="?([^"\n]*)"?$/m)?.[1]
    const found = stored?.code ?? (mailpit ? await mailedCode(mailpit) : null)
    if (!found) fail(`No code for ${STORE_EMAIL} yet: ask for one in the app first.`)
    console.log(found)
}

function simulatorSession() {
    const file = join(MOBILE_DIR, '.env.eas-simulator')
    const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
    const env = Object.fromEntries([...text.matchAll(/^(\w+)='?([^'\n]*)'?$/gm)].map((match) => [match[1], match[2]]))
    if (!env.EAS_SIMULATOR_SESSION_ID) fail('No Expo Cloud session in apps/mobile/.env.eas-simulator: start one first (skill `expo-cloud-simulator`).')
    return env
}

async function shoot(argv) {
    if (!existsSync(LINKS_FILE)) fail(`${LINKS_FILE} is missing: run \`seed\` on the machine of the local stack first.`)
    const { shots } = JSON.parse(readFileSync(LINKS_FILE, 'utf8'))
    const flags = new Set(argv.filter((arg) => arg.startsWith('--')))
    const outAt = argv.indexOf('--out')
    const base = outAt === -1 ? STORE_OUT_DIR : resolve(argv[outAt + 1])
    const only = argv.filter((arg, index) => !arg.startsWith('--') && (outAt === -1 || index !== outAt + 1))
    const device = flags.has('--duo') ? 'duo' : flags.has('--ipad') ? 'ipad' : null
    const outDir = device ? join(base, device) : base
    // The lab frames the Duo in light only.
    const appearances = device === 'duo' ? ['light'] : ['light', 'dark']
    const picked = only.length ? shots.filter((shot) => only.includes(shot.id)) : shots

    const session = simulatorSession()
    const run = (...args) => spawnSync('npx', ['--yes', 'agent-device@latest', ...args, '--session', session.EAS_SIMULATOR_SESSION_ID, '--platform', 'ios'], { cwd: MOBILE_DIR, env: { ...process.env, ...session }, encoding: 'utf8' })
    const onDevice = (...args) => {
        const result = run(...args)
        if (result.status !== 0) fail(`agent-device ${args[0]} failed: ${(result.stderr || result.stdout).trim().slice(0, 400)}`)
    }
    // iOS asks "Open in Rerun?" for a link opened from outside the app, sometimes twice in a row.
    const openLink = async (url) => {
        onDevice('open', APP_ID, url)
        run('alert', 'accept')
        await wait(1500)
        run('alert', 'accept')
        await wait(SETTLE_MS)
    }

    if (device === 'duo') {
        onDevice('fold', 'open')
        onDevice('orientation', 'landscape-right')
    }
    for (const shot of picked) {
        onDevice('settings', 'appearance', appearances[0])
        await openLink(shot.url)
        if (shot.send) {
            // The composer is the one field of a chat, and its placeholder reads the same as the field.
            onDevice('fill', 'editable=true', shot.send)
            onDevice('press', 'label="Send"', '--timeout', '20000')
            await wait(RUN_STARTED_MS)
            // The first message a person sends is when iOS asks about notifications.
            run('alert', 'dismiss')
            // Opened again: the chat comes back with its run going and no keyboard over it.
            await openLink(shot.url)
        }
        for (const appearance of appearances) {
            if (appearance !== appearances[0]) {
                onDevice('settings', 'appearance', appearance)
                await wait(APPEARANCE_MS)
            }
            const file = join(outDir, appearance, `${shot.id}.png`)
            mkdirSync(join(outDir, appearance), { recursive: true })
            onDevice('screenshot', file, '--pixel-density', '3', '--normalize-status-bar')
            console.log(file)
        }
    }
    onDevice('settings', 'appearance', 'light')
}

const [command, ...rest] = process.argv.slice(2)
if (command === 'seed') await seed()
else if (command === 'code') await code()
else if (command === 'shoot') await shoot(rest)
else fail('Usage: capture-store-shots.mjs seed | code | shoot [--ipad | --duo] [--out <dir>] [id ...]')
