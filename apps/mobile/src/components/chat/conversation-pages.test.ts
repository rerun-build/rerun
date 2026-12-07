import { GENERAL_PAGE_ID, generalHref, generalPaneKey, pageOf } from '@/components/chat/conversation-pages'

describe('generalPaneKey', () => {
    it('opens on the General the opener or the list already knows', () => {
        expect(generalPaneKey('g1', null)).toBe('g1')
    })

    it('keeps the pane of a General born from its own first send', () => {
        expect(generalPaneKey(null, null)).toBe(GENERAL_PAGE_ID)
        expect(generalPaneKey('g1', 'g1')).toBe(GENERAL_PAGE_ID)
    })

    it('mounts the pane again on a General born on another device', () => {
        expect(generalPaneKey(null, null)).not.toBe(generalPaneKey('g2', null))
    })
})

describe('generalHref', () => {
    it('opens a coworker on its General, with its session when the opener knows it', () => {
        expect(generalHref('pulse', 'g1')).toEqual({ pathname: '/chat/[id]', params: { id: GENERAL_PAGE_ID, to: 'pulse', general: 'g1' } })
        expect(generalHref('pulse', null)).toEqual({ pathname: '/chat/[id]', params: { id: GENERAL_PAGE_ID, to: 'pulse' } })
    })
})

describe('pageOf', () => {
    const general = { id: 'g1', kind: 'general' as const }
    const thread = { id: 't1', kind: 'thread' as const }
    const query = { sessionId: null, knownGeneralId: null, openedAsGeneral: false, bornId: null }

    it('holds the General the list names when opened as General', () => {
        expect(pageOf([thread, general], { ...query, sessionId: GENERAL_PAGE_ID, openedAsGeneral: true })).toEqual({ generalId: 'g1', general: true, conversationId: 'g1' })
    })

    it('holds the General the opener knew while the list does not say it', () => {
        expect(pageOf([], { ...query, sessionId: GENERAL_PAGE_ID, knownGeneralId: 'g0', openedAsGeneral: true })).toEqual({ generalId: 'g0', general: true, conversationId: 'g0' })
    })

    it('holds a General with no id yet, before its first send', () => {
        expect(pageOf([], { ...query, sessionId: GENERAL_PAGE_ID, openedAsGeneral: true })).toEqual({ generalId: null, general: true, conversationId: null })
    })

    it('holds General when the route names its own id', () => {
        expect(pageOf([general, thread], { ...query, sessionId: 'g1' })).toEqual({ generalId: 'g1', general: true, conversationId: 'g1' })
    })

    it('holds the thread the route names', () => {
        expect(pageOf([general, thread], { ...query, sessionId: 't1' })).toEqual({ generalId: 'g1', general: false, conversationId: 't1' })
    })

    it('holds a new thread, then the id its first send gave it', () => {
        expect(pageOf([general], query)).toEqual({ generalId: 'g1', general: false, conversationId: null })
        expect(pageOf([general], { ...query, bornId: 't9' })).toEqual({ generalId: 'g1', general: false, conversationId: 't9' })
    })

    it('leaves a conversation the hub keeps no row of out of General', () => {
        expect(pageOf([{ id: null, kind: 'general' }], { ...query, sessionId: GENERAL_PAGE_ID, knownGeneralId: 'g0', openedAsGeneral: true }).generalId).toBe('g0')
    })
})
