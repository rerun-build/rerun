import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const APP_ROOT = join(__dirname, '../..')
const SOURCE_DIRS = ['app', 'lib', 'ee', 'cloud-oss']

// A body the hub relays (from the engine, a bucket, a provider) is served on the app's own origin:
// its type and disposition are the hub's to decide, through the helpers of `lib/files/content-type.ts`.
// This catches the copy written in one expression; a type carried through a variable is the review's to see.
const COPIED_HEADER = [
    /['"]content-(?:type|disposition)['"]\s*:\s*[\w.]+\.headers\.get\(/i,
    /\.set\(\s*['"]content-(?:type|disposition)['"]\s*,\s*[\w.]+\.headers\.get\(/i,
    /new Response\(.*\bheaders:\s*[\w.]+\.headers\s*[,}]/,
]

// The model proxies answer the engine's SDK (a POST signed with the machine's key, never a page a
// browser opens), and their type follows the provider's stream or JSON. Frozen: it can only shrink.
const RELAYED_AS_IS = ['cloud-oss/llm.ts', 'ee/lib/billing/openrouter-usage.ts']

function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) return []
        const path = join(dir, entry.name)
        if (entry.isDirectory()) return sourceFiles(path)
        return /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : []
    })
}

function copiedHeaders(source: string): number[] {
    return source.split('\n').flatMap((line, index) => (COPIED_HEADER.some(pattern => pattern.test(line)) ? [index + 1] : []))
}

describe('the type of a relayed answer', () => {
    it('spots a header copied from the upstream answer', () => {
        expect(copiedHeaders(`'Content-Type': res.headers.get('Content-Type') ?? 'text/csv',`)).toEqual([1])
        expect(copiedHeaders(`headers.set('Content-Type', engineRes.headers.get('content-type') ?? 'text/event-stream')`)).toEqual([1])
        expect(copiedHeaders(`'Content-Disposition': res.headers.get('Content-Disposition') ?? 'attachment',`)).toEqual([1])
        expect(copiedHeaders(`return new Response(upstream.body, { status: 200, headers: upstream.headers })`)).toEqual([1])
        expect(copiedHeaders(`const type = (res.headers.get('content-type') ?? '').split(';')[0]`)).toEqual([])
        expect(copiedHeaders(`headers: fileHeaders(res.headers.get('Content-Type') ?? 'application/octet-stream', name, exp, size)`)).toEqual([])
    })

    it('is never read off the upstream answer', () => {
        const files = SOURCE_DIRS.flatMap(dir => sourceFiles(join(APP_ROOT, dir)))
        expect(files.length).toBeGreaterThan(500)
        const found = files.flatMap(file => copiedHeaders(readFileSync(file, 'utf8')).map(line => ({ file: relative(APP_ROOT, file), line })))
        expect(found.filter(({ file }) => !RELAYED_AS_IS.includes(file)).map(({ file, line }) => `${file}:${line}`)).toEqual([])
        expect(RELAYED_AS_IS.filter(file => !found.some(offender => offender.file === file))).toEqual([])
    })
})
