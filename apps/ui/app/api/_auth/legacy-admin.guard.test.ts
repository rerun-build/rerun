import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { appSources, everyNode } from '@/test/app-sources'

// A right is a permission of the person's role (RER-1349): nobody is an admin or a member any more by a
// column. This reads the source: the helpers that asked "is it an admin" are gone for good, and the
// legacy `role` is compared with 'admin' or 'member' only where it still has to be.

const RETIRED = new Set(['requireAdminContext', 'isAdminActor', 'useIsWorkspaceAdmin'])

const LEGACY_VALUES = new Set(['admin', 'member'])
const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken])
const ROLE_NAME = /^(role|\w*Role)$/

// `role`, `ctx.role`, `legacyRole`, `(a?.role ?? b.role)`, `roleOf.get(id)`: an expression that reads a role.
function readsARole(node: ts.Expression): boolean {
    if (ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)) return readsARole(node.expression)
    if (ts.isBinaryExpression(node)) return readsARole(node.left) || readsARole(node.right)
    if (ts.isIdentifier(node)) return ROLE_NAME.test(node.text)
    if (ts.isPropertyAccessExpression(node)) return ROLE_NAME.test(node.name.text)
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'get') return /^role/i.test(node.expression.expression.getText())
    return false
}

const comparesALegacyRole = (node: ts.BinaryExpression) => {
    if (!EQUALITY.has(node.operatorToken.kind)) return false
    const [literal, other] = ts.isStringLiteralLike(node.right) ? [node.right, node.left] : ts.isStringLiteralLike(node.left) ? [node.left, node.right] : [null, null]
    return !!literal && LEGACY_VALUES.has(literal.text) && readsARole(other)
}

// Where `role` is still compared with 'admin' or 'member', and why it is not a right read off the column.
const COMPARISONS_ALLOWED: Record<string, string> = {
    'lib/auth/role-permissions.ts': 'legacyPermissions and isAdminMembership: what a row read without its role (a fixture) holds',
    'ee/services/organization-members.service.ts': "the organization's API still names a role `admin` or `member`, and a workspace with no roles to read (a fixture) takes that value",
    'ee/services/organization-team.service.ts': 'the team of an organization, owner or admin: not a role of a workspace',
    'ee/services/organization-people.service.ts': 'the role shown next to a person whose row carries no role to read (a fixture): nothing is allowed by it',
    'ee/components/organization/roles/roles.ts': 'the key of the built-in Admin role on the Roles page, to list what it holds: not the column of a membership',
}

describe('the source', () => {
    it('is really read', () => {
        expect(appSources.length).toBeGreaterThan(1000)
        expect(appSources.some(file => file.name === 'lib/auth/role-permissions.ts')).toBe(true)
    })

    it('never asks again whether someone is an admin', () => {
        const found: string[] = []
        for (const { name, text, tree } of appSources) {
            if (![...RETIRED].some(retired => text.includes(retired))) continue
            everyNode(tree(), node => {
                if (ts.isIdentifier(node) && RETIRED.has(node.text)) found.push(`${name}: ${node.text}`)
            })
        }
        expect(found).toEqual([])
    })

    it('compares the legacy role with admin or member only where it has to', () => {
        const found = new Set<string>()
        for (const { name, text, tree } of appSources) {
            if (!/'admin'|'member'|"admin"|"member"/.test(text)) continue
            everyNode(tree(), node => {
                if (ts.isBinaryExpression(node) && comparesALegacyRole(node)) found.add(name)
            })
        }
        const unexpected = [...found].filter(name => !(name in COMPARISONS_ALLOWED))
        const stale = Object.keys(COMPARISONS_ALLOWED).filter(name => !found.has(name))
        expect({ unexpected, stale }).toEqual({ unexpected: [], stale: [] })
    })
})
