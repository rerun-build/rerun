import { COWORKER_REACTION_ID } from '@rerun/contracts'
import { render, screen } from '@testing-library/react-native'

import type { Coworker } from '@/types/coworker'

import { ReactionsSheet } from './ReactionSheets'

const mockAsked = jest.fn()
jest.mock('@/data/useMemberProfiles', () => ({
    useMemberProfiles: (ids: string[]) => {
        mockAsked(ids)
        return (id: string) => ({ id, name: `member ${id}` })
    },
}))
jest.mock('@/components/coworker/EmojiPicker', () => ({ EmojiGlyph: () => null, EmojiPicker: () => null }))
jest.mock('@/components/ui/GlassButton', () => ({ GlassButton: () => null }))
jest.mock('../AuthorAvatar', () => ({ AuthorAvatar: () => null }))
jest.mock('@/components/ui/CoworkerFace', () => {
    const { Text } = jest.requireActual('react-native')
    return { CoworkerFace: ({ coworker }: { coworker: { name: string } }) => <Text>{`face of ${coworker.name}`}</Text> }
})
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)

describe('who reacted to a message', () => {
    it('names the coworker, with its face, beside the members', async () => {
        await render(<ReactionsSheet reactions={[{ emoji: '👍', memberIds: ['ana', COWORKER_REACTION_ID] }]} coworker={{ id: 'agent-1', name: 'Nora' } as Coworker} onClose={() => {}} />)
        expect(screen.getByText('member ana')).toBeTruthy()
        expect(screen.getByText('Nora')).toBeTruthy()
        expect(screen.getByText('face of Nora')).toBeTruthy()
        expect(mockAsked).toHaveBeenCalledWith(['ana'])
    })
})
