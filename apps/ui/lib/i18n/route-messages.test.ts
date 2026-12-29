import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { messagesFor, pickMessageBranches, ROOT_MESSAGES, ROUTE_MESSAGES, type MessagesRoute } from './route-messages'

const UI = resolve(__dirname, '../..')
const APP = join(UI, 'app')
const CLOUD = resolve(UI, '../../cloud/packages/cloud/src')
const CLOUD_OSS = join(UI, 'cloud-oss')

function fileAt(path: string): string | null {
    if (existsSync(path) && statSync(path).isFile()) return path
    for (const extension of ['.tsx', '.ts', '/index.tsx', '/index.ts']) if (existsSync(path + extension)) return path + extension
    return null
}

function resolveImport(specifier: string, from: string): string | null {
    if (specifier.startsWith('.')) return fileAt(resolve(dirname(from), specifier))
    if (specifier.startsWith('@/')) return fileAt(join(UI, specifier.slice(2)))
    if (specifier.startsWith('@rerun/cloud/')) return fileAt(join(existsSync(CLOUD) ? CLOUD : CLOUD_OSS, specifier.slice('@rerun/cloud/'.length)))
    return null
}

const IMPORT = /(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g
const NAMESPACE = /(?:useTranslations|getTranslations)\(\s*['"`]([A-Za-z]+)/g

// Every namespace the files reached from `entries` ask next-intl for, following static and dynamic
// imports of the app and of Rerun Cloud. A toast's `useTranslations()` reads the root's provider.
function namespacesReachedFrom(entries: string[]): Set<string> {
    const seen = new Set<string>()
    const namespaces = new Set<string>()
    const walk = (file: string | null) => {
        if (!file || seen.has(file)) return
        seen.add(file)
        const source = readFileSync(file, 'utf8')
        for (const match of source.matchAll(NAMESPACE)) namespaces.add(match[1])
        for (const match of source.matchAll(IMPORT)) walk(resolveImport(match[1] ?? match[2], file))
    }
    for (const entry of entries) walk(entry)
    return namespaces
}

function filesNamed(dir: string, name: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        if (entry.isDirectory()) return entry.name === 'api' && dir === APP ? [] : filesNamed(join(dir, entry.name), name)
        return entry.name === name ? [join(dir, entry.name)] : []
    })
}

const ROUTE_OF_LAYOUT = /<RouteMessages route="(\w+)"/

// A layout may be the shared one of a component, exported again.
const REEXPORTED_LAYOUT = /export \{ \w+ as default \} from '([^']+)'/

function routeOfLayout(layout: string): MessagesRoute | null {
    const source = readFileSync(layout, 'utf8')
    const shared = source.match(REEXPORTED_LAYOUT)?.[1]
    const component = shared && resolveImport(shared, layout)
    if (component) return routeOfLayout(component)
    return (source.match(ROUTE_OF_LAYOUT)?.[1] as MessagesRoute | undefined) ?? null
}

// The nearest layout above a page that hands its segment its messages.
function providerOf(page: string): string | null {
    for (let dir = dirname(page); dir.startsWith(APP) && dir !== APP; dir = dirname(dir)) {
        const layout = join(dir, 'layout.tsx')
        if (existsSync(layout) && routeOfLayout(layout)) return layout
    }
    return null
}

const covered = (set: 'all' | readonly string[], namespace: string) => set === 'all' || set.some(path => path === namespace || path.startsWith(`${namespace}.`) || namespace.startsWith(`${path}.`))

describe('the messages each part of the app sends', () => {
    const pages = filesNamed(APP, 'page.tsx')

    it('come from a segment of its own for every page that reads some', () => {
        expect(pages.filter(page => !providerOf(page) && namespacesReachedFrom([page]).size > 0).map(page => relative(APP, page))).toEqual([])
    })

    it('cover every namespace the pages of each segment read', () => {
        const segments = new Map<string, string[]>()
        for (const page of pages) {
            const layout = providerOf(page)
            if (layout) segments.set(layout, [...(segments.get(layout) ?? [layout]), page])
        }
        const missing = [...segments].flatMap(([layout, entries]) => {
            const set = ROUTE_MESSAGES[routeOfLayout(layout)!]
            return [...namespacesReachedFrom(entries)].filter(namespace => !covered(set, namespace)).map(namespace => `${relative(APP, layout)}: ${namespace}`)
        })
        expect(missing).toEqual([])
    })

    it('cover at the root what the root layout and the error pages read', () => {
        const namespaces = namespacesReachedFrom(['layout.tsx', 'error.tsx', 'not-found.tsx'].map(file => join(APP, file)))
        expect([...namespaces].filter(namespace => !covered(ROOT_MESSAGES, namespace))).toEqual([])
    })
})

describe('pickMessageBranches', () => {
    const messages = { errors: { generic: 'Oops' }, billing: { startPlan: { failed: 'No' }, other: { a: 'b' } }, kit: { a: 'b' } }

    it('takes whole namespaces and single branches', () => {
        expect(pickMessageBranches(messages, ['errors', 'billing.startPlan', 'absent'])).toEqual({ errors: { generic: 'Oops' }, billing: { startPlan: { failed: 'No' } } })
    })

    it('never sends the kit through next-intl', () => {
        expect(messagesFor(messages, 'app')).toEqual({ errors: messages.errors, billing: messages.billing })
    })
})
