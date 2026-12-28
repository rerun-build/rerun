import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const TEMPLATE = readFileSync(join(__dirname, '../../../../supabase/templates/email_change.html'), 'utf8')

// The link of this email confirms the change of address with a plain GET, without the session that
// asked for it: opened by the owner of the new address, or by a mail filter, it would hand that
// address to the account that asked. The code is checked in that account's own session instead.
describe('the email that confirms a change of address', () => {
    it('carries no link that confirms the change', () => {
        expect(TEMPLATE).not.toMatch(/\.ConfirmationURL|\.TokenHash|\.RedirectTo|\.SiteURL/)
    })

    it('still carries the code in every language', () => {
        const branches = TEMPLATE.match(/\{\{\s*(if|else)\b/g) ?? []
        const codes = TEMPLATE.match(/\{\{\s*\.Token\s*\}\}/g) ?? []
        expect(branches.length).toBeGreaterThan(1)
        expect(codes).toHaveLength(branches.length)
    })
})
