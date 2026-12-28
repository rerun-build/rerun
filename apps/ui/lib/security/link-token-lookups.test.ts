import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO = join(__dirname, '../../../..')
const ROOTS = ['apps/ui/app', 'apps/ui/lib', 'apps/ui/ee', 'cloud/apps/landing/app', 'cloud/apps/landing/lib', 'cloud/apps/admin/app', 'cloud/apps/admin/lib', 'cloud/packages/cloud/src']

const SELECT_HELPER = /^select(Single|MaybeSingle|Many|All|Count)(WithJoins)?$/
const SECRET_COLUMN = /^(token|code|\w+_token|\w+_code)$/

// A lookup whose secret is checked somewhere else, each with the reason it is safe.
const CHECKED_ELSEWHERE: Record<string, string> = {
    'apps/ui/ee/services/organization-team.service.ts token=token': 'readInvitation is private: its two callers take the token from organization.actions.ts, which parses it with linkTokenSchema',
    'apps/ui/app/api/_services/mcp-shares.service.ts token=token': 'the token was just minted by createAgentShare, it never comes from the caller',
    'apps/ui/app/api/v1/me/devices/push/route.ts token=body.token': 'apiRoute parses the body with the zod schema of its mobileApi entry before the handler runs',
    'apps/ui/app/api/v1/me/devices/push/route.ts token={ neq: token }': 'lastPhoneWorkspaceIds is private: its one caller passes body.token, which apiRoute parsed with the zod schema of its mobileApi entry',
}

// A value is checked when, before the lookup and in the same top-level statement, it went through a
// schema, the opaque token shape, a pattern, a typeof, or was built by trim, a schema or hashToken.
function isChecked(root: string, before: string): boolean {
    const name = root.replace(/[$]/g, '\\$')
    return [
        new RegExp(`\\b\\w*[Ss]chema\\.(?:safeParse|parse)\\(\\s*${name}\\b`),
        new RegExp(`\\bisOpaqueToken\\(\\s*${name}\\b`),
        new RegExp(`\\.test\\(\\s*${name}\\b`),
        new RegExp(`typeof\\s+${name}\\s*[!=]==?\\s*['"]string['"]`),
        new RegExp(`\\b(?:const|let)\\s+${name}\\s*=\\s*[^;\\n]*(?:\\.trim\\(\\)|\\b\\w*[Ss]chema\\.(?:safeParse|parse)\\(|\\bhashToken\\()`),
    ].some(pattern => pattern.test(before))
}

function unwrap(node: ts.Expression): ts.Expression {
    let current = node
    while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isNonNullExpression(current) || ts.isSatisfiesExpression(current) || ts.isTypeAssertionExpression(current)) current = current.expression
    return current
}

function isConstant(node: ts.Expression): boolean {
    return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node) || [ts.SyntaxKind.NullKeyword, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(node.kind) || (ts.isIdentifier(node) && node.text === 'undefined')
}

function rootName(node: ts.Expression): string | null {
    if (ts.isIdentifier(node)) return node.text
    if (ts.isPropertyAccessExpression(node)) return rootName(node.expression)
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) return rootName(node.expression)
    return null
}

// What a caller could have shaped in a value: the names to find a check for, and `null` for a form
// nothing here can read, which is never taken as checked.
function sources(node: ts.Expression): (string | null)[] {
    const value = unwrap(node)
    if (isConstant(value)) return []
    if (ts.isConditionalExpression(value)) return [...sources(value.whenTrue), ...sources(value.whenFalse)]
    if (ts.isBinaryExpression(value) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(value.operatorToken.kind)) return [...sources(value.left), ...sources(value.right)]
    if (ts.isObjectLiteralExpression(value)) {
        return value.properties.flatMap(property => {
            if (ts.isPropertyAssignment(property)) return sources(property.initializer)
            if (ts.isShorthandPropertyAssignment(property)) return sources(property.name)
            return [null]
        })
    }
    return [rootName(value)]
}

// The objects a filter is written in: the literal, or a constant of the same file it names or spreads.
function filterProperties(node: ts.Expression, sourceFile: ts.SourceFile, seen = new Set<ts.Node>()): ts.ObjectLiteralElementLike[] {
    const value = unwrap(node)
    if (seen.has(value)) return []
    seen.add(value)
    if (ts.isIdentifier(value)) {
        const declared = constObject(value.text, sourceFile)
        return declared ? filterProperties(declared, sourceFile, seen) : []
    }
    if (!ts.isObjectLiteralExpression(value)) return []
    return value.properties.flatMap(property => {
        if (ts.isSpreadAssignment(property)) return filterProperties(property.expression, sourceFile, seen)
        if (ts.isPropertyAssignment(property) && propertyName(property) === 'or') return filterProperties(property.initializer, sourceFile, seen)
        return [property]
    })
}

function constObject(name: string, sourceFile: ts.SourceFile): ts.Expression | null {
    let found: ts.Expression | null = null
    const visit = (node: ts.Node) => {
        if (found) return
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer && ts.isObjectLiteralExpression(unwrap(node.initializer))) found = node.initializer
        else ts.forEachChild(node, visit)
    }
    visit(sourceFile)
    return found
}

function propertyName(property: ts.ObjectLiteralElementLike): string | null {
    return property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : null
}

function topLevelStatement(node: ts.Node): ts.Node {
    let current = node
    while (current.parent && !ts.isSourceFile(current.parent)) current = current.parent
    return current
}

function findUnguardedLookups(file: string, source: string): { key: string; line: number }[] {
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const found: { key: string; line: number }[] = []

    const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && SELECT_HELPER.test(node.expression.text)) {
            const filters = node.arguments[node.expression.text.endsWith('WithJoins') ? 4 : 3]
            const before = filters ? source.slice(topLevelStatement(node).getStart(sourceFile), node.getStart(sourceFile)) : ''
            for (const property of filters ? filterProperties(filters, sourceFile) : []) {
                const column = propertyName(property)
                if (!column || !SECRET_COLUMN.test(column)) continue
                const value = ts.isShorthandPropertyAssignment(property) ? property.name : ts.isPropertyAssignment(property) ? property.initializer : null
                if (!value || sources(value).every(root => root !== null && isChecked(root, before))) continue
                found.push({ key: `${file} ${column}=${value.getText(sourceFile)}`, line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1 })
            }
        }
        ts.forEachChild(node, visit)
    }
    visit(sourceFile)
    return found
}

function sourceFiles(dir: string): string[] {
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        if (entry.name === 'node_modules' || entry.name === '.next') return []
        const path = join(dir, entry.name)
        if (entry.isDirectory()) return sourceFiles(path)
        return /\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
    })
}

const lookup = (filter: string, before = '') => `export async function open(token: string, body: { token: string }, ok: boolean, raw: string) {\n${before}  return selectMaybeSingle(client, 'shares', ['id'] as const, ${filter})\n}`
const keysOf = (source: string) => findUnguardedLookups('a.ts', source).map(found => found.key)

describe('a lookup by a secret of a link', () => {
    it('takes a value that was checked to be a string first', () => {
        const unguarded = ROOTS.flatMap(root => sourceFiles(join(REPO, root)))
            .flatMap(path => {
                const file = relative(REPO, path)
                return findUnguardedLookups(file, readFileSync(path, 'utf8')).map(found => ({ ...found, file }))
            })
            .filter(found => !(found.key in CHECKED_ELSEWHERE))
            .map(found => `${found.file}:${found.line}  ${found.key.slice(found.file.length + 1)}  (check it with a zod schema before the lookup)`)

        expect(unguarded).toEqual([])
    })

    it('keeps no exception for a lookup that is gone', () => {
        const present = new Set(ROOTS.flatMap(root => sourceFiles(join(REPO, root))).flatMap(path => findUnguardedLookups(relative(REPO, path), readFileSync(path, 'utf8')).map(found => found.key)))
        const stale = Object.keys(CHECKED_ELSEWHERE).filter(key => existsSync(join(REPO, key.split(' ')[0])) && !present.has(key))
        expect(stale).toEqual([])
    })

    it('tells a raw value from a checked one', () => {
        const joined = `export async function open(token: string) {\n  return selectMaybeSingleWithJoins(client, 'shares', ['id'] as const, JOINS, { token })\n}`

        expect(findUnguardedLookups('a.ts', lookup('{ invite_token: token }'))).toEqual([{ key: 'a.ts invite_token=token', line: 2 }])
        expect(findUnguardedLookups('a.ts', joined)).toEqual([{ key: 'a.ts token=token', line: 2 }])
        expect(keysOf(lookup('{ invite_token: parsed.data }', '  const parsed = linkTokenSchema.safeParse(token)\n  if (!parsed.success) return null\n'))).toEqual([])
    })

    it('reads a value through its casts, its fallbacks and the filter it sits in', () => {
        const raw = ['token as string', 'token!', '(token)', "token ?? ''", 'ok ? token : null', "body['token']", 'read(token)', 'await token', '`${token}`']
        for (const value of raw) expect(keysOf(lookup(`{ invite_token: ${value} }`))).toEqual([`a.ts invite_token=${value}`])

        expect(keysOf(lookup('{ or: { invite_token: token } }'))).toEqual(['a.ts invite_token=token'])
        expect(keysOf(lookup('FILTER', '  const FILTER = { invite_token: token }\n'))).toEqual(['a.ts invite_token=token'])
        expect(keysOf(lookup('{ ...FILTER, id: 1 }', '  const FILTER = { invite_token: token }\n'))).toEqual(['a.ts invite_token=token'])
        expect(keysOf(lookup('{ invite_token: { neq: token } }'))).toEqual(['a.ts invite_token={ neq: token }'])
    })

    it('takes a schema for a check, never a parse of anything', () => {
        expect(keysOf(lookup('{ invite_token: body.token }', '  const body = JSON.parse(raw)\n'))).toEqual(['a.ts invite_token=body.token'])

        const checked = '  const parsed = linkTokenSchema.safeParse(token)\n  if (!parsed.success) return null\n'
        for (const value of ['parsed.data as string', 'ok ? parsed.data : null', "'fixed'"]) expect(keysOf(lookup(`{ invite_token: ${value} }`, checked))).toEqual([])
        expect(keysOf(lookup('{ or: { invite_token: parsed.data } }', checked))).toEqual([])
    })
})
