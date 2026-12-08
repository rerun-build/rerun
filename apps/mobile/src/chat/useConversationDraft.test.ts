import { act, renderHook } from '@testing-library/react-native'
import { useState } from 'react'

import { useConversationDraft, useKeepDraft } from './useConversationDraft'

const mockDrafts = new Map<string, string>()

jest.mock('@/data/local-cache', () => ({
    cachedDraft: (workspaceId: number, conversation: string) => {
        const key = `${workspaceId}-${conversation}`
        return { read: () => mockDrafts.get(key) ?? null, save: (text: string) => mockDrafts.set(key, text), forget: () => mockDrafts.delete(key) }
    },
}))

type Props = { workspaceId: number | undefined; conversation: string }

// The pane starts and ends an edit in the same render as it changes the composer's text.
function useDraft({ workspaceId, conversation }: Props) {
    const [draft, setDraft, kept] = useConversationDraft(workspaceId, 'pulse', conversation)
    const [editing, setEditing] = useState(false)
    useKeepDraft(kept, draft, editing)
    const edit = (text: string) => {
        setEditing(true)
        setDraft(text)
    }
    const endEdit = () => {
        setEditing(false)
        setDraft(kept?.read() ?? '')
    }
    return { draft, setDraft, edit, endEdit }
}

const openDraft = (props: Partial<Props> = {}) => renderHook(useDraft, { initialProps: { workspaceId: 7, conversation: 'new', ...props } })

beforeEach(() => mockDrafts.clear())

describe('useConversationDraft', () => {
    it('takes the draft along when the conversation is born while it is typed', async () => {
        const { result, rerender } = await openDraft()
        await act(async () => result.current.setDraft('And one more thing'))
        await rerender({ workspaceId: 7, conversation: 's9' })

        expect(result.current.draft).toBe('And one more thing')
        expect(mockDrafts.get('7-pulse-s9')).toBe('And one more thing')
        expect(mockDrafts.has('7-pulse-new')).toBe(false)
    })

    it('shows what was kept once the workspace is known, rather than writing over it', async () => {
        mockDrafts.set('7-pulse-s1', 'Half a question')
        const { result, rerender } = await openDraft({ workspaceId: undefined, conversation: 's1' })
        await rerender({ workspaceId: 7, conversation: 's1' })

        expect(result.current.draft).toBe('Half a question')
        expect(mockDrafts.get('7-pulse-s1')).toBe('Half a question')
    })

    it('keeps the draft typed before an edit, and leaves no file for an empty one', async () => {
        const { result } = await openDraft({ conversation: 's1' })
        await act(async () => result.current.setDraft('Before the edit'))
        await act(async () => result.current.edit('The message edited again'))
        expect(mockDrafts.get('7-pulse-s1')).toBe('Before the edit')

        await act(async () => result.current.endEdit())
        expect(result.current.draft).toBe('Before the edit')

        await act(async () => result.current.setDraft(''))
        expect(mockDrafts.has('7-pulse-s1')).toBe(false)
    })
})
