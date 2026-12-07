import { GENERAL_PAGE_ID, generalHref, generalPaneKey } from '@/components/chat/conversation-pages'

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
