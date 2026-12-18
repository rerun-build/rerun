import type { CoworkerLook, StickerIconPage } from '@rerun/contracts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { CoworkerLookEditor } from './CoworkerLookEditor'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, SvgXml: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape, Image: Shape, Text: Shape }
})
// The preview says what it draws, the grids lay out without a measure, the native controls are plain buttons.
jest.mock('@/components/buddy/AgentBuddy', () => {
    const { Text: RNText } = jest.requireActual('react-native')
    return { AgentBuddy: ({ look, size }: { look?: unknown; size: number }) => (size === 120 ? <RNText testID="preview">{JSON.stringify(look)}</RNText> : null) }
})
jest.mock('@/components/coworker/look-cells', () => ({
    ...jest.requireActual('@/components/coworker/look-cells'),
    Cells: ({ items, cellOf }: { items: readonly unknown[]; cellOf: (item: unknown, size: number) => unknown }) => items.map(item => cellOf(item, 40)),
}))
jest.mock('@/components/ui/SegmentedControl', () => {
    const { Pressable: RNPressable, Text: RNText, View } = jest.requireActual('react-native')
    return {
        SegmentedControl: ({ options, onChange }: { options: { value: string; label: string }[]; onChange: (value: string) => void }) => (
            <View>
                {options.map(option => (
                    <RNPressable key={option.value} accessibilityRole="tab" onPress={() => onChange(option.value)}>
                        <RNText>{option.label}</RNText>
                    </RNPressable>
                ))}
            </View>
        ),
    }
})
jest.mock('@/components/ui/ColorWell', () => ({ ColorWell: () => null }))
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable: RNPressable } = jest.requireActual('react-native')
    return { GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <RNPressable accessibilityLabel={label} onPress={onPress} /> }
})
jest.mock('expo-file-system', () => ({ File: class { base64 = async () => 'cGljdHVyZQ==' } }))
jest.mock('expo-image-picker', () => ({
    launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///picked.png', fileSize: 7 }] })),
    UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}))

const WORN: CoworkerLook = { eyes: 'round', mouth: 'smile', color: '#0f52ff', material: 'clay' }
const PICTURE = 'data:image/png;base64,iVBORw0KGgo='
const PAGE: StickerIconPage = { total: 2, icons: [{ name: 'Rocket', svg: '<svg/>' }, { name: 'Brain', svg: '<svg/>' }] }

async function renderEditor(look: CoworkerLook | null | undefined = WORN, listIcons: (q: string, offset: number) => Promise<StickerIconPage> = jest.fn(async () => PAGE)) {
    const onSave = jest.fn()
    const shrinkPicture = jest.fn(async () => ({ kind: 'image' as const, src: PICTURE }))
    await render(<CoworkerLookEditor agentId="agent-scout" look={look} iconSvg={null} listIcons={listIcons} shrinkPicture={shrinkPicture} saving={false} onCancel={jest.fn()} onSave={onSave} />)
    const save = () => fireEvent.press(screen.getByRole('button', { name: 'Save' }))
    return { onSave, listIcons, shrinkPicture, save }
}

const openFace = () => fireEvent.press(screen.getByRole('button', { name: 'Face and sticker' }))

describe('the appearance sheet of a coworker', () => {
    it('saves nothing until something changed, then the look tried on', async () => {
        const { onSave, save } = await renderEditor()
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
        await fireEvent.press(screen.getByRole('button', { name: 'Orange' }))
        expect(JSON.parse(screen.getByTestId('preview').props.children)).toMatchObject({ color: '#ff6a13', material: 'clay' })
        await save()
        expect(onSave).toHaveBeenCalledWith({ ...WORN, color: '#ff6a13' })
    })

    it('draws another look with the die, the sticker kept', async () => {
        const { onSave, save } = await renderEditor({ ...WORN, sticker: { kind: 'emoji', emoji: '🦊' } })
        await fireEvent.press(screen.getByLabelText('Another look at random'))
        await save()
        expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ sticker: { kind: 'emoji', emoji: '🦊' }, material: expect.any(String) }))
    })

    it('titles the eyes and the mouth behind Face and sticker', async () => {
        await renderEditor()
        await openFace()
        expect(screen.getByText('Eyes')).toBeTruthy()
        expect(screen.getByText('Mouth')).toBeTruthy()
    })

    it('puts an icon of the pack on its top, the rest of the look kept', async () => {
        const { onSave, listIcons, save } = await renderEditor()
        await openFace()
        await fireEvent.press(screen.getByRole('tab', { name: 'Sticker' }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Rocket' })).toBeTruthy())
        expect(listIcons).toHaveBeenCalledWith('', 0)
        await fireEvent.press(screen.getByRole('button', { name: 'Rocket' }))
        expect(JSON.parse(screen.getByTestId('preview').props.children).sticker).toEqual({ kind: 'icon', svg: '<svg/>' })
        await save()
        expect(onSave).toHaveBeenCalledWith({ ...WORN, sticker: { kind: 'icon', icon: 'Rocket' } })
    })

    it('wears an emoji typed in the search field', async () => {
        const { onSave, save } = await renderEditor()
        await openFace()
        await fireEvent.press(screen.getByRole('tab', { name: 'Sticker' }))
        await fireEvent.press(screen.getByRole('tab', { name: 'Emoji' }))
        await fireEvent.changeText(screen.getByTestId('sticker-search'), '🦊')
        await waitFor(() => expect(screen.getByText('Your emoji')).toBeTruthy())
        await fireEvent.press(screen.getByTestId('sticker-emoji-🦊'))
        await save()
        expect(onSave).toHaveBeenCalledWith({ ...WORN, sticker: { kind: 'emoji', emoji: '🦊' } })
    })

    it('prints a picture once the hub shrank it', async () => {
        const { onSave, shrinkPicture, save } = await renderEditor()
        await openFace()
        await fireEvent.press(screen.getByRole('tab', { name: 'Sticker' }))
        await fireEvent.press(screen.getByRole('tab', { name: 'Picture' }))
        await fireEvent.press(screen.getByRole('button', { name: 'Choose a picture' }))
        await waitFor(() => expect(shrinkPicture).toHaveBeenCalledWith('cGljdHVyZQ=='))
        await waitFor(() => expect(screen.getByTestId('sticker-picture')).toBeTruthy())
        await save()
        expect(onSave).toHaveBeenCalledWith({ ...WORN, sticker: { kind: 'image', src: PICTURE } })
    })

    it('keeps the look of the board and shows no choice while the saved one is read', async () => {
        await render(<CoworkerLookEditor agentId="agent-scout" look={undefined} iconSvg={null} listIcons={jest.fn(async () => PAGE)} shrinkPicture={jest.fn()} saving={false} disabled onCancel={jest.fn()} onSave={jest.fn()} />)
        expect(screen.getByTestId('preview').props.children).toBeUndefined()
        expect(screen.queryByRole('button', { name: 'Orange' })).toBeNull()
    })

    it('drops the icons of a search typed over when they come back last', async () => {
        let answerOld: (page: StickerIconPage) => void = () => {}
        const listIcons = jest.fn((q: string) => (q === 'r' ? new Promise<StickerIconPage>(resolve => (answerOld = resolve)) : Promise.resolve(q === 'ro' ? { total: 1, icons: [{ name: 'Robot2', svg: '<svg/>' }] } : PAGE)))
        await renderEditor(WORN, listIcons)
        await openFace()
        await fireEvent.press(screen.getByRole('tab', { name: 'Sticker' }))
        await waitFor(() => expect(screen.getByRole('button', { name: 'Rocket' })).toBeTruthy())
        await fireEvent.changeText(screen.getByTestId('sticker-search'), 'r')
        await waitFor(() => expect(listIcons).toHaveBeenCalledWith('r', 0))
        await fireEvent.changeText(screen.getByTestId('sticker-search'), 'ro')
        await waitFor(() => expect(screen.getByRole('button', { name: 'Robot2' })).toBeTruthy())
        await act(async () => answerOld(PAGE))
        expect(screen.getByRole('button', { name: 'Robot2' })).toBeTruthy()
        expect(screen.queryByRole('button', { name: 'Brain' })).toBeNull()
    })

    it('keeps a sticker it wears when its colour changes', async () => {
        const { onSave, save } = await renderEditor({ ...WORN, sticker: { kind: 'image', src: PICTURE } })
        await fireEvent.press(screen.getByRole('button', { name: 'Orange' }))
        await save()
        expect(onSave).toHaveBeenCalledWith({ ...WORN, color: '#ff6a13', sticker: { kind: 'image', src: PICTURE } })
    })
})
