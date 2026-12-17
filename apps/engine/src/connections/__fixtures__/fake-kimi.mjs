// Plays Kimi Code CLI (2.10.1) as the tests need it, from what it printed on a real sign-in
// (`.context/flows/.../research/poc.md`, M2). `--version` prints the version. `login --region global`
// opens the browser through whatever `open` / `xdg-open` the PATH holds, prints Kimi's link and code,
// then waits until the test approves or denies that code (settings `approved` / `denied`, lists of user
// codes) or the code expires (`expiresInSec`); approved, it writes what the real CLI writes in
// KIMI_CODE_HOME and exits 0. The engine hands the CLI an emptied environment, so the test's settings
// come from `<this script>.json`, re-read while it waits; what it did goes to `<this script>.log`.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const settingsFile = `${process.argv[1]}.json`
const readSettings = () => (existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {})
const log = entry => writeFileSync(`${process.argv[1]}.log`, `${JSON.stringify(entry)}\n`, { flag: 'a' })

const args = process.argv.slice(2)
const home = process.env.KIMI_CODE_HOME

// The real CLI names it after the endpoints of the region (`resolveKimiCodeOAuthKey`).
const CREDENTIALS = 'kimi-code-env-0e4f99c69cc27850'

function accessTokenOf(accountId) {
    const part = value => Buffer.from(JSON.stringify(value)).toString('base64url')
    return `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ user_id: accountId, exp: Math.floor(Date.now() / 1000) + 900 })}.signature`
}

function writeSignIn(settings) {
    mkdirSync(`${home}/credentials`, { recursive: true, mode: 0o700 })
    const token = { access_token: accessTokenOf(settings.accountId ?? 'user-1'), refresh_token: settings.refreshToken ?? 'refresh-1', expires_at: Math.floor(Date.now() / 1000) + 900, scope: 'kimi-code', token_type: 'Bearer', expires_in: 900 }
    writeFileSync(`${home}/credentials/${CREDENTIALS}.json`, `${JSON.stringify(token, null, 2)}\n`, { mode: 0o600 })
    writeFileSync(`${home}/config.toml`, `default_model = "kimi-code/kimi-for-coding"\n\n[providers."managed:kimi-code"]\nbase_url = "https://api.kimi.ai/coding/v1"\ntype = "kimi"\napi_key = ""\n\n[providers."managed:kimi-code".oauth]\nstorage = "file"\nkey = "oauth/${CREDENTIALS}"\noauth_host = "https://auth.kimi.ai"\n`, { mode: 0o600 })
    writeFileSync(`${home}/region.json`, JSON.stringify({ region: 'global' }), { mode: 0o600 })
}

function login() {
    const settings = readSettings()
    log({ argv: args, home, path: process.env.PATH, autoUpdate: process.env.KIMI_CODE_NO_AUTO_UPDATE, telemetry: process.env.KIMI_DISABLE_TELEMETRY })
    if (args[1] !== '--region' || args[2] !== 'global') {
        process.stderr.write('fake kimi: login expects --region global\n')
        process.exit(2)
    }
    if (settings.noLink) {
        process.stderr.write('Error: device authorization failed\n')
        process.exit(3)
    }
    const userCode = `${randomBytes(2).toString('hex').toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`
    const link = `https://www.kimi.ai/code/authorize_device?user_code=${userCode}`
    const opener = spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [link])
    log({ opener: opener.error ? opener.error.code : opener.status })
    const expiresIn = settings.expiresInSec ?? 1800
    process.stderr.write(`\u001b[2mOpening browser for Kimi device login: \u001b[0m${link}\n`)
    process.stderr.write(`If the browser did not open, paste the URL above and enter code: ${userCode}\n`)
    process.stderr.write(`Code expires in ${expiresIn}s.\nWaiting for authorization to complete…\n`)
    const deadline = Date.now() + expiresIn * 1000
    const wait = setInterval(() => {
        const now = readSettings()
        if ((now.approved ?? []).includes(userCode)) {
            clearInterval(wait)
            writeSignIn(now)
            process.stdout.write('Logged in to managed:kimi-code.\n')
            process.exit(now.loginExit ?? 0)
        }
        if ((now.denied ?? []).includes(userCode) || Date.now() > deadline) {
            clearInterval(wait)
            process.stderr.write('Error: device authorization was denied or expired\n')
            process.exit(1)
        }
    }, 25)
}

const commands = {
    '--version': () => {
        process.stdout.write('2.10.1\n')
        process.exit(0)
    },
    login,
}

const command = commands[args[0]]
if (command) command()
else {
    process.stderr.write(`fake kimi: unknown command ${args.join(' ')}\n`)
    process.exit(2)
}
