import { ColorPicker, Host } from '@expo/ui/swift-ui'

import { useTheme } from '@/theme/theme'

// The system's colour well: a round swatch that opens the colour picker of iOS.
export function ColorWell({ value, onChange }: { value: string; onChange: (color: string) => void }) {
    const theme = useTheme()
    return (
        <Host matchContents colorScheme={theme.scheme}>
            <ColorPicker selection={value} supportsOpacity={false} onSelectionChange={color => onChange(color.slice(0, 7).toLowerCase())} />
        </Host>
    )
}
