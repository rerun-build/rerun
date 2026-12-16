// Plays Antigravity's CLI (1.5.32) as the tests need it, from what it printed on a real sign-in:
// `acp --login` prints the Google link, reads one line, and on the code `good-code` (or an address
// carrying it) writes its token file and exits 0. `usage --json` prints `usage`. The engine hands the
// CLI an emptied environment, so the test's settings come from `<this script>.json`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const settingsFile = `${process.argv[1]}.json`
const settings = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, 'utf8')) : {}

const args = process.argv.slice(2)
const home = process.env.HOME
const state = `${home}/.gemini/antigravity-cli`

if (args[0] === 'usage') {
    process.stdout.write(settings.usage ?? '{}')
    process.exit(settings.usageExit ?? 0)
}

if (args[0] === 'acp' && args.includes('--login')) {
    if (settings.noLink) {
        process.stdout.write('Something went wrong before the link.\n')
        process.exit(3)
    }
    process.stdout.write('Open this link in a browser to log in with Google:\n\n')
    process.stdout.write('  \u001b[1mhttps://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=x.apps.googleusercontent.com&prompt=consent&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&state=s\u001b[0m\n\n')
    process.stdout.write('Then paste the authorization code, or the full URL of the page you land on, and press Enter:\n')
    createInterface({ input: process.stdin }).once('line', line => {
        if (!/good-code/.test(line)) {
            process.stderr.write('Error: invalid_grant\n')
            process.exit(1)
        }
        mkdirSync(state, { recursive: true })
        const email = settings.email ?? 'person@example.com'
        const token = { token: { access_token: 'access', token_type: 'Bearer', refresh_token: settings.refreshToken ?? 'refresh-1', expiry: '2026-12-16T12:00:00Z', expires_in: 3599 }, auth_method: 'consumer', id_token_email: email }
        writeFileSync(`${state}/antigravity-oauth-token`, JSON.stringify(token), { mode: 0o644 })
        process.stdout.write(`Logged in as ${email}\n`)
        process.exit(0)
    })
} else {
    process.stderr.write(`fake agy: unknown command ${args.join(' ')}\n`)
    process.exit(2)
}
