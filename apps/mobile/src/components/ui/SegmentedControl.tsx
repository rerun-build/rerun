import { Host, Image, Picker, Text } from '@expo/ui/swift-ui'
import { accessibilityLabel, pickerStyle, tag } from '@expo/ui/swift-ui/modifiers'

import type { SegmentedControlProps } from '@/components/ui/segmented-types'
import { systemSymbolOf } from '@/components/ui/system-symbols'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'

// The system's segmented picker, stretched to its container. It ignores the window's safe area: in a page
// that scrolls, the status bar's inset could stick to it after a fast scroll and push it under the content below.
export function SegmentedControl<Value extends string>({ options, value, onChange }: SegmentedControlProps<Value>) {
    const theme = useTheme()
    const choose = (next: Value) => {
        if (next !== value) Haptics.selectionAsync()
        onChange(next)
    }
    return (
        <Host matchContents={{ vertical: true }} ignoreSafeArea="all" colorScheme={theme.scheme} style={{ alignSelf: 'stretch' }}>
            <Picker selection={value} onSelectionChange={selection => choose(selection as Value)} modifiers={[pickerStyle('segmented')]}>
                {options.map(option =>
                    option.icon ? (
                        <Image key={option.value} systemName={systemSymbolOf(option.icon)} modifiers={[tag(option.value), accessibilityLabel(option.label)]} />
                    ) : (
                        <Text key={option.value} modifiers={[tag(option.value)]}>
                            {option.label}
                        </Text>
                    )
                )}
            </Picker>
        </Host>
    )
}
