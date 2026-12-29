import { describe, expect, it } from 'vitest'
import { ENGLISH_MESSAGES } from '@rerun/i18n/messages/en'
import { createTranslator } from 'use-intl'
import { coworkerAccessSummary } from './access-summary'

const base = { boxName: 'Marketing', grantCount: 0 }
const t = createTranslator({ locale: 'en', messages: ENGLISH_MESSAGES, namespace: 'agent.accessSummary' })

describe('coworkerAccessSummary', () => {
    it('reads the same open Box for everyone', () => {
        expect(coworkerAccessSummary({ ...base, isAdmin: true, visibility: 'workspace', access: 'manage' }, t)).toBe('Everyone in the workspace')
        expect(coworkerAccessSummary({ ...base, isAdmin: false, visibility: null, access: 'use' }, t)).toBe('Everyone in the workspace')
    })

    it('counts the people of a restricted Box for an admin only', () => {
        expect(coworkerAccessSummary({ ...base, isAdmin: true, visibility: 'restricted', access: 'manage', grantCount: 3 }, t)).toBe('3 people, via Box Marketing')
        expect(coworkerAccessSummary({ ...base, isAdmin: true, visibility: 'restricted', access: 'manage', grantCount: 1 }, t)).toBe('1 person, via Box Marketing')
        expect(coworkerAccessSummary({ ...base, isAdmin: true, visibility: 'restricted', access: 'manage' }, t)).toBe('Admins only')
    })

    it('shows a member of a restricted Box their own level, never the count', () => {
        expect(coworkerAccessSummary({ ...base, isAdmin: false, visibility: 'restricted', access: 'use', grantCount: 5 }, t)).toBe('You can use this coworker')
        expect(coworkerAccessSummary({ ...base, isAdmin: false, visibility: 'restricted', access: 'manage', grantCount: 5 }, t)).toBe('You manage this coworker')
    })
})
