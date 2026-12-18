import { fireEvent, render, screen } from '@testing-library/react-native'
import { useState, type ReactNode } from 'react'

import type { Block } from '@/components/brain/brain-model'
import { useBlockEditor } from '@/components/brain/BlockEditor'

jest.mock('@/components/brain/BrainParts', () => ({ KeyboardDock: ({ children }: { children: ReactNode }) => children }))
jest.mock('@/components/ui/GlassSurface', () => ({ GlassSurface: ({ children }: { children: ReactNode }) => children }))
jest.mock('@/components/ui/NativeMenu', () => {
    const { Pressable, Text } = jest.requireActual('react-native')
    const Menu = ({ trigger, children }: { trigger: ReactNode; children?: ReactNode }) => (
        <>
            {trigger}
            {children}
        </>
    )
    const Item = ({ label, onPress }: { label: string; onPress?: () => void }) => (
        <Pressable onPress={onPress}>
            <Text>{label}</Text>
        </Pressable>
    )
    return { NativeMenu: Menu, MenuItem: Item, MenuSection: ({ children }: { children: ReactNode }) => children }
})

const changes: Block[][] = []

function Editor({ start }: { start: Block[] }) {
    const [blocks, setBlocks] = useState(start)
    const editor = useBlockEditor({
        blocks,
        onChange: next => {
            changes.push(next)
            setBlocks(next)
        },
        pages: [],
    })
    return (
        <>
            {editor.fields}
            {editor.bar}
        </>
    )
}

describe('the bar of the block editor', () => {
    it('acts on the last block once the focused one went away', async () => {
        await render(
            <Editor
                start={[
                    { kind: 'text', text: 'Kept' },
                    { kind: 'text', text: '' },
                ]}
            />
        )
        const empty = screen.getAllByDisplayValue('')[0]
        await fireEvent(empty, 'focus')
        await fireEvent(empty, 'keyPress', { nativeEvent: { key: 'Backspace' } })
        expect(changes.at(-1)).toEqual([{ kind: 'text', text: 'Kept' }])
        await fireEvent.press(screen.getByText('Quote'))
        expect(changes.at(-1)).toEqual([{ kind: 'quote', text: 'Kept' }])
    })
})
