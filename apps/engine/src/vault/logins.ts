import { randomInt } from 'node:crypto'
import { getDomain } from 'tldts'
import type { VaultLogin } from '@rerun/contracts'
import { attachedVaultItems } from './runtime.js'
import type { LoadedVaultItem } from './types.js'

// The accounts a coworker made on sites (`login_create`): a secret of the Vault whose password no shell,
// prompt nor answer carries, and that `browser_fill` types on its own site alone.
export type VaultLoginItem = LoadedVaultItem & { config: LoadedVaultItem['config'] & { login: VaultLogin } }

type VaultHolder = Parameters<typeof attachedVaultItems>[0]

export const LOGINS_OFF = 'Your "Site accounts" capability is off, so you cannot use the logins of the Vault: ask the user to switch it on in your capabilities.'

const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const DIGITS = '23456789'
// The ones nearly every site takes, and that no HTML, JSON nor `.env` file writes another way.
const SYMBOLS = '!@#%*-_?'
const SITE_CHARS_IN_VARIABLE = 80

export const PASSWORD_LENGTH = { default: 20, min: 8, max: 64 } as const

const hasLogin = (item: LoadedVaultItem): item is VaultLoginItem => !!item.config.login

export const attachedLogins = (agent: VaultHolder): VaultLoginItem[] => attachedVaultItems(agent).filter(hasLogin)

export const loginNamed = (agent: VaultHolder, variable: string): VaultLoginItem | undefined => attachedLogins(agent).find(item => item.config.login.passwordVar === variable)

// A password as a page, an answer in JSON or an address would write it.
function writtenForms(password: string): string[] {
    const html = password.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    return [password, JSON.stringify(password).slice(1, -1), html, html.replace(/"/g, '&quot;'), encodeURIComponent(password), new URLSearchParams({ p: password }).toString().slice(2)]
}

export function loginSecrets(agent: VaultHolder): string[] {
    const passwords = attachedLogins(agent).flatMap(item => item.env[item.config.login.passwordVar] ?? [])
    return [...new Set(passwords.flatMap(writtenForms))]
}

// The registrable domain of a page: `app.site.com` and `login.site.com` are one site, two customers of a
// shared host (`a.github.io`) are two. Null for an address that is not https, an IP or a bare suffix.
export function siteOfLogin(url: string): string | null {
    if (!URL.canParse(url)) return null
    const { protocol, hostname } = new URL(url)
    return protocol === 'https:' ? getDomain(hostname, { allowPrivateDomains: true }) : null
}

const pick = (alphabet: string): string => alphabet[randomInt(alphabet.length)]!

export function newPassword({ length = PASSWORD_LENGTH.default, symbols = true }: { length?: number; symbols?: boolean } = {}): string {
    const alphabets = symbols ? [LOWER, UPPER, DIGITS, SYMBOLS] : [LOWER, UPPER, DIGITS]
    const all = alphabets.join('')
    const chars = [...alphabets.map(pick), ...Array.from({ length: length - alphabets.length }, () => pick(all))]
    for (let last = chars.length - 1; last > 0; last--) {
        const other = randomInt(last + 1)
        ;[chars[last], chars[other]] = [chars[other]!, chars[last]!]
    }
    return chars.join('')
}

export function loginVariable(site: string, taken: ReadonlySet<string>): string {
    const base = `LOGIN_${site.slice(0, SITE_CHARS_IN_VARIABLE).replace(/[^a-z0-9]+/gi, '_').toUpperCase()}_PASSWORD`
    for (let count = 1; ; count++) {
        const name = count === 1 ? base : `${base}_${count}`
        if (!taken.has(name)) return name
    }
}
