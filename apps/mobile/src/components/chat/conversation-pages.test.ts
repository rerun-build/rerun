import { GENERAL_PAGE_ID, generalHref } from '@/components/chat/conversation-pages'

describe('generalHref', () => {
    it('opens a coworker on its General, with its session when the opener knows it', () => {
        expect(generalHref('pulse', 'g1')).toEqual({ pathname: '/chat/[id]', params: { id: GENERAL_PAGE_ID, to: 'pulse', general: 'g1' } })
        expect(generalHref('pulse', null)).toEqual({ pathname: '/chat/[id]', params: { id: GENERAL_PAGE_ID, to: 'pulse' } })
    })
})
