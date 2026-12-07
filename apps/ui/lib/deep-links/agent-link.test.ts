import { MESSAGE_LINK_PARAM, SESSION_LINK_PARAM } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { agentLinkOf } from './agent-link'

const link = (query: Record<string, string>) => agentLinkOf(new URLSearchParams(query))

describe('agentLinkOf', () => {
    it('needs an agent', () => {
        expect(link({})).toBeNull()
        expect(link({ agent: '' })).toBeNull()
        expect(link({ tab: 'files' })).toBeNull()
    })

    it('opens the tab the link names, the chat otherwise', () => {
        expect(link({ agent: 'a1', tab: 'files' })).toEqual({ kind: 'tab', agentId: 'a1', tab: 'files' })
        expect(link({ agent: 'a1' })).toEqual({ kind: 'tab', agentId: 'a1', tab: 'chat' })
        expect(link({ agent: 'a1', tab: 'nowhere' })).toEqual({ kind: 'tab', agentId: 'a1', tab: 'chat' })
    })

    it('opens a conversation on its message, whatever the tab says', () => {
        expect(link({ agent: 'a1', [SESSION_LINK_PARAM]: 's1', [MESSAGE_LINK_PARAM]: 'm1', tab: 'files' })).toEqual({ kind: 'message', agentId: 'a1', sessionId: 's1', messageId: 'm1' })
        expect(link({ agent: 'a1', [SESSION_LINK_PARAM]: 's1' })).toEqual({ kind: 'message', agentId: 'a1', sessionId: 's1', messageId: undefined })
    })
})
