import type { GlassStatusSize, GlassStatusTone } from '@rerun/contracts'
import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'

import { GlassStatus } from '@/components/ui/GlassStatus'
import { ThemeScope } from '@/theme/theme'
import { brand, palette, type ColorScheme } from '@/theme/tokens'

async function disc(scheme: ColorScheme, tone: GlassStatusTone, size?: GlassStatusSize) {
    const { unmount } = await render(
        <ThemeScope scheme={scheme}>
            <GlassStatus tone={tone} size={size} label="status" />
        </ThemeScope>
    )
    const style = StyleSheet.flatten(screen.getByLabelText('status').props.style)
    await unmount()
    return style
}

describe('GlassStatus', () => {
    it.each<[GlassStatusTone, string]>([
        ['brand', brand.base],
        ['success', palette.light.success],
        ['info', palette.light.info],
        ['warning', palette.light.warning],
        ['attention', '#f54900'],
        ['destructive', palette.light.destructive],
        ['neutral', palette.light.mutedForeground],
    ])('fills %s with a colour deep enough for its white glyph in both themes', async (tone, color) => {
        expect((await disc('light', tone)).backgroundColor).toBe(color)
        expect((await disc('dark', tone)).backgroundColor).toBe(color)
    })

    it.each<[GlassStatusSize, number]>([
        ['xs', 16],
        ['sm', 20],
        ['md', 24],
    ])('draws %s at %i points on a phone', async (size, points) => {
        expect(await disc('light', 'brand', size)).toMatchObject({ width: points, height: points })
    })
})
