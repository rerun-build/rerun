import { useState, type ReactNode } from 'react'
import { Pressable, View, type LayoutChangeEvent } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTheme } from '@/theme/theme'
import { brand, mix, radius, spacing } from '@/theme/tokens'

// The square every choice of the appearance sheet sits in, ringed when it is the one worn.
export function Cell({ selected, label, size, onPress, disabled, testID, children }: { selected: boolean; label: string; size: number; onPress: () => void; disabled?: boolean; testID?: string; children: ReactNode }) {
    const theme = useTheme()
    const ring = theme.scheme === 'dark' ? brand.soft : brand.base
    return (
        <Pressable
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected, disabled }}
            disabled={disabled}
            onPress={onPress}
            style={({ pressed }) => ({
                width: size,
                height: size,
                borderRadius: radius.md,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: selected ? mix(ring, theme.background, 0.88) : theme.muted,
                borderWidth: 2,
                borderColor: selected ? ring : 'transparent',
                opacity: pressed ? 0.7 : disabled ? 0.5 : 1,
            })}
        >
            {children}
        </Pressable>
    )
}

// Lays its cells out in `columns` columns of the width it is given.
export function Cells<T>({ items, columns, cellOf }: { items: readonly T[]; columns: number; cellOf: (item: T, size: number) => ReactNode }) {
    const [width, setWidth] = useState(0)
    const gap = spacing.sm
    const size = width > 0 ? Math.floor((width - gap * (columns - 1)) / columns) : 0
    return (
        <View onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
            {size > 0 && items.map(item => cellOf(item, size))}
        </View>
    )
}

// The grey squares a grid of choices shows while they are on their way.
export function SkeletonCells({ columns, count }: { columns: number; count: number }) {
    return <Cells items={Array.from({ length: count }, (_, index) => index)} columns={columns} cellOf={(index, size) => <Skeleton key={index} style={{ width: size, height: size, borderRadius: radius.md }} />} />
}

export function ChoicesTitle({ children }: { children: string }) {
    return (
        <AppText variant="footnote" tone="muted" medium>
            {children}
        </AppText>
    )
}
