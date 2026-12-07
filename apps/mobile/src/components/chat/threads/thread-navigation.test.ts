import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { opensGeneral, threadBackTarget, threadHref } from '@/components/chat/threads/thread-navigation'

const chat = (params: { id: string; to?: string }) => ({ name: 'chat/[id]', params })

describe('threadBackTarget', () => {
    it('goes back down when its own General is the screen under it', () => {
        expect(threadBackTarget(chat({ id: 'general', to: 'pulse' }), 'pulse', 'g1')).toBe('back')
        expect(threadBackTarget(chat({ id: 'g1', to: 'pulse' }), 'pulse', 'g1')).toBe('back')
    })

    it('puts the General in its place when opened from anywhere else', () => {
        expect(threadBackTarget({ name: 'index' }, 'pulse', 'g1')).toBe('replace')
        expect(threadBackTarget(undefined, 'pulse', 'g1')).toBe('replace')
        expect(threadBackTarget(chat({ id: 'general', to: 'scout' }), 'pulse', 'g1')).toBe('replace')
        expect(threadBackTarget(chat({ id: 'other-thread', to: 'pulse' }), 'pulse', 'g1')).toBe('replace')
    })

    it('knows the Foreman by a route without a coworker, opened on last or general', () => {
        expect(threadBackTarget(chat({ id: 'last' }), FOREMAN_AGENT_ID, null)).toBe('back')
        expect(threadBackTarget(chat({ id: 'general', to: 'pulse' }), FOREMAN_AGENT_ID, null)).toBe('replace')
    })
})

describe('opensGeneral', () => {
    it('reads general, last and the General known by its id', () => {
        expect(opensGeneral('general', null)).toBe(true)
        expect(opensGeneral('last', null)).toBe(true)
        expect(opensGeneral('g1', 'g1')).toBe(true)
        expect(opensGeneral('t1', 'g1')).toBe(false)
        expect(opensGeneral(null, null)).toBe(false)
    })
})

describe('threadHref', () => {
    it('names the coworker, never the Foreman', () => {
        expect(threadHref('pulse', 't1')).toEqual({ pathname: '/chat/[id]', params: { id: 't1', to: 'pulse' } })
        expect(threadHref(FOREMAN_AGENT_ID, 't1')).toEqual({ pathname: '/chat/[id]', params: { id: 't1' } })
    })
})
