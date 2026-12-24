import type { InstalledServiceView } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { BOX_MANAGE_REASON } from '@/auth/access'

import { APPS_TO_CONNECT } from './__fixtures__/coworker-details'
import { CoworkerApps } from './CoworkerApps'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))
// The swipe itself needs the native gesture handler: drawn here as the row beside its action.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
    const { forwardRef } = jest.requireActual('react')
    const { View } = jest.requireActual('react-native')
    return forwardRef(({ children, renderRightActions }: { children: React.ReactNode; renderRightActions: (progress: { value: number }) => React.ReactNode }, _ref: unknown) => (
        <View>
            {children}
            {renderRightActions({ value: 1 })}
        </View>
    ))
})

const [, hubspot] = APPS_TO_CONNECT
const lent: InstalledServiceView = { ...hubspot, key: 'hubspot', vault: { itemId: 'vault-1', sharedWithAll: false } }
const shared: InstalledServiceView = { ...hubspot, key: 'hubspot', vault: { itemId: 'vault-2', sharedWithAll: true } }

// VoiceOver and TalkBack reach the action on the row, not behind it.
function removeByScreenReader() {
    let row = screen.getByText('HubSpot').parent
    while (row && !row.props.accessibilityActions) row = row.parent
    expect(row?.props.accessibilityActions).toEqual([{ name: 'remove', label: 'Remove' }])
    return fireEvent(row!, 'accessibilityAction', { nativeEvent: { actionName: 'remove' } })
}

describe("removing an app from a coworker's card", () => {
    beforeEach(() => jest.spyOn(Alert, 'alert').mockImplementation(() => {}))
    afterEach(() => jest.restoreAllMocks())

    it('asks first, says the connection is revoked, and removes only once confirmed', async () => {
        const onRemove = jest.fn()
        await render(<CoworkerApps apps={[hubspot]} connectingKey={null} onConnect={() => {}} onRemove={onRemove} onAdd={() => {}} onBack={() => {}} />)
        await removeByScreenReader()
        expect(onRemove).not.toHaveBeenCalled()
        const [title, message, buttons] = jest.mocked(Alert.alert).mock.calls[0]
        expect([title, message]).toEqual(['Remove HubSpot?', 'Its connection is revoked.'])
        buttons?.find(button => button.style === 'destructive')?.onPress?.()
        expect(onRemove).toHaveBeenCalledWith(hubspot)
    })

    it('says an account lent by the Vault stays there', async () => {
        await render(<CoworkerApps apps={[lent]} connectingKey={null} onConnect={() => {}} onRemove={() => {}} onAdd={() => {}} onBack={() => {}} />)
        await removeByScreenReader()
        expect(jest.mocked(Alert.alert).mock.calls[0][1]).toBe('It stays in the Vault.')
    })

    it('offers nothing to remove without the right to change its apps, nor on an app shared with every coworker', async () => {
        await render(<CoworkerApps apps={[hubspot]} connectingKey={null} lock={{ locked: true, reason: BOX_MANAGE_REASON }} onConnect={() => {}} onRemove={() => {}} onAdd={() => {}} onBack={() => {}} />)
        expect(screen.queryByText('Remove', { includeHiddenElements: true })).toBeNull()
        await render(<CoworkerApps apps={[shared]} connectingKey={null} onConnect={() => {}} onRemove={() => {}} onAdd={() => {}} onBack={() => {}} />)
        expect(screen.queryByText('Remove', { includeHiddenElements: true })).toBeNull()
    })
})
