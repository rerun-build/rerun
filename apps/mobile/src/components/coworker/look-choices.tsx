import { COWORKER_EYES, COWORKER_MATERIALS, COWORKER_MOUTHS, COWORKER_QUICK_COLORS, COWORKER_STATE_COLOR, COWORKER_SWATCH_NAMES, coworkerStateTooClose, type CoworkerLook } from '@rerun/contracts'
import { useId } from 'react'
import { Pressable, View } from 'react-native'
import Svg from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { BUDDY_FACE_CENTER, BuddyFace } from '@/components/buddy/BuddyFace'
import { BUDDY_GEOMETRY } from '@/components/buddy/geometry'
import { shade } from '@/components/buddy/look'
import { Cell, Cells } from '@/components/coworker/look-cells'
import { AppText } from '@/components/ui/AppText'
import { ColorWell } from '@/components/ui/ColorWell'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const QUICK = new Set<string>(COWORKER_QUICK_COLORS)
const SWATCH = 32
const MATERIAL_CELL = 56
const FACE_SIDE = 22

export type LookChoicesProps = { agentId: string; look: CoworkerLook; choose: (patch: Partial<CoworkerLook>) => void; disabled?: boolean }

// The face alone, cut out of the buddy's wall, under a band of the colour its top wears.
function FaceSwatch({ look, size }: { look: CoworkerLook; size: number }) {
    const theme = useTheme()
    const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
    const depth = BUDDY_GEOMETRY.depth
    return (
        <View style={{ width: size, height: size, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: theme.buddyBody }}>
            <View style={{ height: size * 0.18, backgroundColor: look.color }} />
            <Svg width={size} height={size * 0.82} viewBox={`${BUDDY_FACE_CENTER - FACE_SIDE / 2} ${depth / 2 - FACE_SIDE / 2} ${FACE_SIDE} ${FACE_SIDE}`}>
                <BuddyFace uid={uid} eyes={look.eyes} mouth={look.mouth} mood="idle" depth={depth} light={shade(look.color, 0.35)} lit tint={look.color} />
            </Svg>
        </View>
    )
}

function Swatch({ color, selected, label, onPress, disabled }: { color: string; selected: boolean; label: string; onPress: () => void; disabled?: boolean }) {
    const theme = useTheme()
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={{ width: SWATCH + 8, height: SWATCH + 8, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, borderWidth: 2, borderColor: selected ? theme.foreground : 'transparent' }}>
            <View style={{ width: SWATCH, height: SWATCH, borderRadius: radius.pill, backgroundColor: color }} />
        </Pressable>
    )
}

// Seven colours, one of each family, then the system's colour well for any other (none on Android).
export function QuickColorRow({ look, choose, disabled }: LookChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    const custom = !QUICK.has(look.color)
    const tooClose = coworkerStateTooClose(look.color)
    return (
        <View style={{ gap: spacing.sm }}>
            <View accessibilityRole="radiogroup" accessibilityLabel={t('color')} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                {COWORKER_QUICK_COLORS.map(color => (
                    <Swatch key={color} color={color} selected={look.color === color} label={t(`colors.${COWORKER_SWATCH_NAMES[color]}`)} disabled={disabled} onPress={() => choose({ color })} />
                ))}
                <ColorWell value={custom ? look.color : '#ffffff'} onChange={color => choose({ color })} />
            </View>
            {tooClose && (
                <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 4, backgroundColor: COWORKER_STATE_COLOR[tooClose] }} />
                    <AppText variant="footnote" tone="muted" style={{ flex: 1 }}>
                        {t(`tooClose.${tooClose}`)}
                    </AppText>
                </View>
            )}
        </View>
    )
}

// The nine materials, each one a small buddy wearing it, on centred rows.
export function MaterialRow({ agentId, look, choose, disabled }: LookChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <View accessibilityRole="radiogroup" accessibilityLabel={t('material')} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm }}>
            {COWORKER_MATERIALS.map(material => (
                <Cell key={material} size={MATERIAL_CELL} label={t(`materials.${material}`)} selected={(look.material ?? 'classic') === material} disabled={disabled} onPress={() => choose({ material })}>
                    <AgentBuddy agentId={agentId} look={{ ...look, material, sticker: undefined }} size={MATERIAL_CELL * 0.78} animated={false} />
                </Cell>
            ))}
        </View>
    )
}

export function EyesChoices({ look, choose, disabled }: LookChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <Cells
            items={COWORKER_EYES}
            columns={6}
            cellOf={(eyes, size) => (
                <Cell key={eyes} size={size} label={t(`eyesOptions.${eyes}`)} selected={look.eyes === eyes} disabled={disabled} onPress={() => choose({ eyes })}>
                    <FaceSwatch look={{ ...look, eyes }} size={size - 10} />
                </Cell>
            )}
        />
    )
}

export function MouthChoices({ look, choose, disabled }: LookChoicesProps) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <Cells
            items={COWORKER_MOUTHS}
            columns={6}
            cellOf={(mouth, size) => (
                <Cell key={mouth} size={size} label={t(`mouths.${mouth}`)} selected={look.mouth === mouth} disabled={disabled} onPress={() => choose({ mouth })}>
                    <FaceSwatch look={{ ...look, mouth }} size={size - 10} />
                </Cell>
            )}
        />
    )
}
