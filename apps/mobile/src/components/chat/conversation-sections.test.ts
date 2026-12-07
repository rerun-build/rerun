import { stateOf } from '@/components/chat/conversation-sections'

describe('conversation state', () => {
    it('puts what waits on the person before what runs, then what finished unread', () => {
        expect(stateOf({ status: 'awaiting_approval', unseen: true })).toBe('needs-you')
        expect(stateOf({ status: 'error' })).toBe('needs-you')
        expect(stateOf({ status: 'working', unseen: true })).toBe('running')
        expect(stateOf({ status: 'idle', unseen: true })).toBe('new')
        expect(stateOf({ status: 'idle', unseen: false })).toBe('earlier')
    })

    it('reads a conversation without a known state as Earlier', () => {
        expect(stateOf({})).toBe('earlier')
    })
})
