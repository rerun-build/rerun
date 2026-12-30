import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Who may open a published page is decided in one place, which answers later: a caller that does not
// wait for it holds a promise, and a promise always reads as a yes.

const APP_ROOT = join(__dirname, '../..')
const ROOTS = ['app', 'lib', 'ee', 'cloud-oss', 'components', 'trigger', '../../cloud/packages/cloud/src'].map(dir => join(APP_ROOT, dir)).filter(existsSync)

function sources(dir: string): string[] {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name)
        if (name === 'node_modules' || name.startsWith('.')) return []
        if (statSync(path).isDirectory()) return sources(path)
        return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
    })
}

const FILES = [...ROOTS.flatMap(sources), join(APP_ROOT, 'proxy.ts')].map(path => ({ path: relative(APP_ROOT, path), text: readFileSync(path, 'utf8') }))

function callsOf(name: string): { path: string; call: string }[] {
    return FILES.flatMap(({ path, text }) => [...text.matchAll(new RegExp(`(?:function\\s+|await\\s+)?\\b${name}\\(`, 'g'))].map(match => ({ path, call: match[0] }))).filter(({ call }) => !call.startsWith('function'))
}

describe('the access to a published page', () => {
    it('is read from its cookie by the gate alone', () => {
        expect([...new Set(callsOf('openAccessCookie').map(({ path }) => path))]).toEqual(['lib/published/gate.ts'])
    })

    it.each(['mayOpenWithCookies', 'mayOpenRequest'])('is always waited for (%s)', name => {
        const calls = callsOf(name)
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.filter(({ call }) => !call.startsWith('await'))).toEqual([])
    })
})
