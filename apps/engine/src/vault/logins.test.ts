import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-vault-logins-'))

const { describe, expect, it } = await import('vitest')
const { loginVariable, newPassword, siteOfLogin } = await import('./logins.js')

describe('siteOfLogin', () => {
    it('names the site whatever the subdomain, and keeps two customers of a shared host apart', () => {
        expect(siteOfLogin('https://login.portal.co.uk/signup?next=/')).toBe('portal.co.uk')
        expect(siteOfLogin('https://WWW.Portal.com')).toBe('portal.com')
        expect(siteOfLogin('https://acme.github.io/join')).toBe('acme.github.io')
    })

    it('names none for an address in clear, an IP, a local host or a bare suffix', () => {
        for (const url of ['http://portal.com', 'https://192.0.2.4', 'https://localhost:3000', 'https://co.uk', 'https://github.io', 'portal.com']) expect(siteOfLogin(url), url).toBeNull()
    })
})

describe('newPassword', () => {
    it('always holds one character of each kind, never twice the same password', () => {
        const passwords = Array.from({ length: 200 }, () => newPassword({ length: 8 }))
        for (const password of passwords) expect(password).toMatch(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#%*\-_?])[\w!@#%*\-?]{8}$/)
        expect(new Set(passwords).size).toBe(passwords.length)
    })
})

it('names a variable after its site, and counts the next ones', () => {
    expect(loginVariable('my-portal.co.uk', new Set())).toBe('LOGIN_MY_PORTAL_CO_UK_PASSWORD')
    expect(loginVariable('portal.com', new Set(['LOGIN_PORTAL_COM_PASSWORD', 'LOGIN_PORTAL_COM_PASSWORD_2']))).toBe('LOGIN_PORTAL_COM_PASSWORD_3')
})
