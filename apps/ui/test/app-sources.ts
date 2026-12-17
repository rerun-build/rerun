import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import ts from 'typescript'

// The source files of the app and of Rerun Cloud's `@rerun/cloud`, for the tests that read the code
// itself to hold a rule. Paths are named from apps/ui, and `cloud/…` for the private side.

const UI = process.cwd()
const CLOUD = join(UI, '../../cloud/packages/cloud/src')
const SKIPPED = new Set(['node_modules', '.next', 'test', '__tests__', 'database.types.ts'])
// The static files of the app, at its root alone: `app/api/public` holds routes anyone may call.
const STATIC_FILES = 'public'

function sourcesIn(root: string, top = true): string[] {
    if (!existsSync(root)) return []
    return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
        if (SKIPPED.has(entry.name) || entry.name.startsWith('.') || (top && entry.name === STATIC_FILES)) return []
        const path = join(root, entry.name)
        if (entry.isDirectory()) return sourcesIn(path, false)
        return /\.tsx?$/.test(entry.name) && !/\.(test|spec|d)\.tsx?$/.test(entry.name) ? [path] : []
    })
}

const files = [...sourcesIn(UI).map(path => ({ name: relative(UI, path), path })), ...sourcesIn(CLOUD).map(path => ({ name: `cloud/${relative(CLOUD, path)}`, path }))]

export const appSources = files.map(({ name, path }) => {
    const text = readFileSync(path, 'utf8')
    return { name, text, tree: () => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS) }
})

export function everyNode(node: ts.Node, visit: (node: ts.Node) => void): void {
    visit(node)
    node.forEachChild(child => everyNode(child, visit))
}
