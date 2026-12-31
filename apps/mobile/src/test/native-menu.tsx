import type { ReactElement, ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'

import type { LongPressMenuProps, MenuItemProps, MenuSectionProps, MenuToggleProps, NativeMenuProps } from '@/components/ui/menu-types'

const Nothing = () => null
const Children = ({ children }: { children?: ReactNode }) => children ?? null

// The rows of a menu sit under `<trigger id>-items`, so a test reaches the menu of one row.
function OpenMenu({ trigger, children }: NativeMenuProps) {
    const { testID } = (trigger as ReactElement<{ testID?: string }>).props
    return (
        <>
            {trigger}
            <View testID={testID && `${testID}-items`}>{children}</View>
        </>
    )
}

// Its rows sit under `<label>-items`.
function OpenLongPressMenu({ label, onPress, items, children }: LongPressMenuProps) {
    return (
        <>
            <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
                {children}
            </Pressable>
            <View testID={`${label}-items`}>{items}</View>
        </>
    )
}

function Row({ label, subtitle, disabled, onPress, checked }: { label: string; subtitle?: string | null; disabled?: boolean; onPress: () => void; checked?: boolean }) {
    return (
        <Pressable accessibilityRole={checked === undefined ? 'menuitem' : 'checkbox'} accessibilityState={checked === undefined ? undefined : { checked }} disabled={disabled} onPress={onPress}>
            <Text>{subtitle ? `${label} · ${subtitle}` : label}</Text>
        </Pressable>
    )
}

const Section = ({ title, children }: MenuSectionProps) => (
    <>
        {title ? <Text>{title}</Text> : null}
        {children}
    </>
)

// The native menu drawn open in plain views: its real one needs the native ExpoUI module. A test takes it with
// jest.mock('@/components/ui/NativeMenu', () => jest.requireActual('@/test/native-menu').openNativeMenu())
export const openNativeMenu = () => ({
    NativeMenu: OpenMenu,
    LongPressMenu: OpenLongPressMenu,
    MenuItem: ({ label, subtitle, disabled, onPress }: MenuItemProps) => <Row label={label} subtitle={subtitle} disabled={disabled} onPress={onPress} />,
    MenuToggle: ({ label, subtitle, isOn, onChange }: MenuToggleProps) => <Row label={label} subtitle={subtitle} checked={isOn} onPress={onChange} />,
    MenuSection: Section,
    SubMenu: Children,
    ValueMenu: Nothing,
    CircleTrigger: Nothing,
})
