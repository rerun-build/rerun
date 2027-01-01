import type { AiDataSettings } from '@rerun/contracts'
import { DEFAULT_AI_DATA } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { MAX_CLIENT_INVITES } from '@/ee/lib/organizations/new-client'

import { canInviteMore, clientForm, clientKey, clientOf, creditChoices, FIRST_INVITE, inviteProblems, isClientReady, withInvite, withoutInvite, type ClientDraft } from './draft'

const AI_DATA: AiDataSettings = { ...DEFAULT_AI_DATA, region: 'global' }
const draft = (changes: Partial<ClientDraft> = {}): ClientDraft => ({ name: ' Dental clinic ', logo: null, invites: [{ id: 1, email: ' Sam@Client.test ', role: 'admin' }, { id: 2, email: ' ', role: 'member' }], region: 'fsn1', aiRegion: 'global', aiProfileId: null, credits: 0, ...changes })

describe('the people a client starts with', () => {
    it('leaves an empty row out, and says which address is wrong or there twice', () => {
        const rows = [{ id: 1, email: '', role: 'admin' }, { id: 2, email: 'sam@', role: 'member' }, { id: 3, email: 'lea@client.test', role: 'member' }, { id: 4, email: 'LEA@client.test', role: 'member' }] as const
        expect([...inviteProblems(rows)]).toEqual([[2, 'invalid'], [4, 'twice']])
        expect(isClientReady(draft({ invites: [...rows] }))).toBe(false)
        expect(isClientReady(draft({ invites: [FIRST_INVITE] }))).toBe(true)
    })

    it('adds members after its first admin, up to the most a workspace is sent, and keeps one row', () => {
        const [first, second] = withInvite([FIRST_INVITE])
        expect(second).toMatchObject({ role: 'member', email: '' })
        expect(withoutInvite([first, second], first.id)).toEqual([second])
        expect(withoutInvite([{ ...first, email: 'sam@client.test' }], first.id)).toEqual([expect.objectContaining({ role: 'admin', email: '' })])
        const full = Array.from({ length: MAX_CLIENT_INVITES }, (_, id) => ({ id, email: '', role: 'member' as const }))
        expect(canInviteMore(full)).toBe(false)
        expect(withInvite(full)).toHaveLength(MAX_CLIENT_INVITES)
    })
})

describe('what is sent', () => {
    it('is trimmed, and follows the default route of the organization unless another was picked', () => {
        expect(clientOf(draft(), AI_DATA)).toEqual({ name: 'Dental clinic', invites: [{ email: 'sam@client.test', role: 'admin' }], region: 'fsn1', aiData: null, aiProfileId: null })
        expect(clientOf(draft({ aiRegion: 'eu' }), AI_DATA).aiData).toEqual({ ...AI_DATA, region: 'eu' })
    })

    it('carries an AI profile only once one was picked', () => {
        expect(clientOf(draft({ aiProfileId: 'premium' }), AI_DATA).aiProfileId).toBe('premium')
        expect(clientOf(draft(), AI_DATA).aiProfileId).toBeNull()
    })

    it('carries a new logo, keeps the one already hosted, or none', () => {
        const file = new File(['x'], 'logo.png', { type: 'image/png' })
        expect(clientForm(draft({ logo: { url: 'blob:1', file } }), AI_DATA).get('logoFile')).toBeInstanceOf(File)
        expect(clientForm(draft({ logo: { url: 'https://cdn.test/a.png', file: null } }), AI_DATA).get('keepLogo')).toBe('true')
        expect([...clientForm(draft(), AI_DATA).keys()]).toEqual(['client'])
    })

    it('opens another checkout only for another client', () => {
        expect(clientKey(draft(), AI_DATA)).toBe(clientKey(draft({ name: 'Dental clinic', credits: 250 }), AI_DATA))
        expect(clientKey(draft({ name: 'Other' }), AI_DATA)).not.toBe(clientKey(draft(), AI_DATA))
    })
})

it('offers only the credits the reserve covers', () => {
    expect(creditChoices(0)).toEqual([0])
    expect(creditChoices(600)).toEqual([0, 250, 500])
    expect(creditChoices(1000)).toEqual([0, 250, 500, 1000])
})
