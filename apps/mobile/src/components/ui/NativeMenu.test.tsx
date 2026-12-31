import { render, screen } from '@testing-library/react-native'
import { Platform, Text } from 'react-native'

import { LongPressMenu } from '@/components/ui/NativeMenu'

jest.mock('@expo/ui/swift-ui', () => {
    const { View } = jest.requireActual('react-native')
    const Passthrough = (props: object) => <View {...props} />
    return {
        Host: (props: object) => <View testID="host" {...props} />,
        ContextMenu: Object.assign(Passthrough, { Items: Passthrough, Trigger: Passthrough }),
        Button: Passthrough,
        RNHostView: Passthrough,
    }
})
jest.mock('@expo/ui/swift-ui/modifiers', () => ({ buttonStyle: jest.fn(), accessibilityLabel: jest.fn() }))

const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

describeOnIos('LongPressMenu on iOS', () => {
    it('ignores the safe area of the window, so a cell mounted during a scroll stays in its place', async () => {
        await render(
            <LongPressMenu label="Ada" onPress={jest.fn()} items={null}>
                <Text>Ada</Text>
            </LongPressMenu>,
        )
        expect(screen.getByTestId('host').props.ignoreSafeArea).toBe('all')
    })
})
