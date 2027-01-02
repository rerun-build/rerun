import { tabHaptics } from './tab-haptics'

const mockSelection = jest.fn()
jest.mock('@/lib/haptics', () => ({ selectionAsync: () => mockSelection() }))

const press = (focused: boolean, isPrevented = false) => tabHaptics({ navigation: { isFocused: () => focused } }).tabPress({ data: { isPrevented } })

describe('tabHaptics', () => {
    beforeEach(() => mockSelection.mockClear())

    it('ticks once when another tab opens', () => {
        press(false)
        expect(mockSelection).toHaveBeenCalledTimes(1)
    })

    it('stays still on the tab already open and on one that cannot open', () => {
        press(true)
        press(false, true)
        expect(mockSelection).not.toHaveBeenCalled()
    })
})
