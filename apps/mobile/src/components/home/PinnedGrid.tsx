import { FOREMAN_AGENT_ID, type CoworkerRule } from '@rerun/contracts'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { moodStatus, waitsForYou, type HomeCoworker } from '@/components/home/board'
import { usePaneSize } from '@/components/layout/PaneSize'
import { columnsFor } from '@/components/layout/split'
import { HOME_GUTTER } from '@/components/home/CoworkerRow'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { LongPressMenu, MenuItem, MenuToggle } from '@/components/ui/NativeMenu'
import { UnreadDot } from '@/components/ui/UnreadDot'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

const FEWEST_COLUMNS = 3
const MIN_CELL = 108
const DISC_MAX = 88
const UNREAD_DOT = 14

export type PinnedCell = { width: number; disc: number; columns: number }

// The size of a cell of the grid in this pane: three across on an iPhone, more on a wider pane, the disc
// capped on a wide one.
export function usePinnedCell(): PinnedCell {
    const { width } = usePaneSize()
    const inner = width - 2 * HOME_GUTTER
    const columns = columnsFor(inner, MIN_CELL, FEWEST_COLUMNS)
    const cellWidth = Math.floor(inner / columns)
    return { width: cellWidth, disc: Math.min(DISC_MAX, cellWidth - 2 * spacing.md), columns }
}

export function PinnedAvatar({ coworker, cell, animated }: { coworker: HomeCoworker; cell: PinnedCell; animated?: boolean }) {
    const waiting = waitsForYou(coworker)
    const { id, name } = coworker
    return <PinnedFace coworker={id === FOREMAN_AGENT_ID ? { id, kind: 'foreman', name, status: coworker.status === 'working' ? 'working' : 'idle' } : { id, kind: 'coworker', name, status: moodStatus(coworker) }} waiting={waiting} unread={coworker.pending > 0 || waiting} cell={cell} animated={animated} />
}

// A coworker or a conversation of it as iMessage draws a pinned contact: a round disc, the name under it.
export function PinnedFace({ coworker, name = coworker.name, waiting, unread, cell, animated = true }: { coworker: Coworker; name?: string; waiting: boolean; unread: boolean; cell: PinnedCell; animated?: boolean }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome')
    const dotInset = Math.round((cell.disc / 2) * (1 - Math.SQRT1_2) - UNREAD_DOT / 2)
    return (
        <View style={{ width: cell.width, alignItems: 'center', gap: spacing.xs + 2, paddingVertical: spacing.sm }}>
            <View style={{ width: cell.disc, height: cell.disc, borderRadius: cell.disc / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                {coworker.kind === 'foreman' ? <CoworkerAvatar coworker={coworker} size={Math.round(cell.disc * 0.7)} animated={animated} /> : <CoworkerFace coworker={coworker} size={Math.round(cell.disc * 0.7)} animated={animated} />}
                {unread && <UnreadDot label={waiting ? t('line.waiting') : undefined} style={{ position: 'absolute', top: dotInset, left: dotInset, width: UNREAD_DOT, height: UNREAD_DOT, borderRadius: UNREAD_DOT / 2, borderWidth: 2, borderColor: theme.background }} />}
            </View>
            <AppText variant="footnote" tone={unread ? 'default' : 'muted'} medium={unread} numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ maxWidth: cell.width - spacing.sm, textAlign: 'center' }}>
                {name}
            </AppText>
        </View>
    )
}

type PinnedGridProps = {
    coworkers: HomeCoworker[]
    onOpen: (coworker: HomeCoworker) => void
    onUnpin: (coworker: HomeCoworker) => void
    onDetails: (coworker: HomeCoworker) => void
    // Absent with a single pin: there is nothing to reorder.
    onEdit?: () => void
    // What reaches the person from a coworker, switched from its menu: null while the settings load.
    notify?: { ruleOf: (agentId: string) => CoworkerRule | null; setRule: (agentId: string, rule: CoworkerRule) => void }
}

// The pinned coworkers in a grid at the top of the Home. A tap opens the chat, a long press the
// system's context menu.
export function PinnedGrid({ coworkers, onOpen, onUnpin, onDetails, onEdit, notify }: PinnedGridProps) {
    const cell = usePinnedCell()
    const t = useTranslations('mobileHome')
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: HOME_GUTTER }}>
            {coworkers.map(coworker => (
                <LongPressMenu
                    key={coworker.id}
                    onPress={() => onOpen(coworker)}
                    label={waitsForYou(coworker) ? t('pinned.waitingLabel', { name: coworker.name }) : coworker.pending > 0 ? t('pinned.unreadLabel', { name: coworker.name }) : coworker.name}
                    items={
                        <>
                            <MenuItem label={t('pinned.unpin')} icon="pin-off" onPress={() => onUnpin(coworker)} />
                            {coworker.id === FOREMAN_AGENT_ID ? null : <MenuItem label={t('pinned.details')} icon="info" onPress={() => onDetails(coworker)} />}
                            {onEdit ? <MenuItem label={t('pinned.edit')} icon="arrow-up-down" onPress={onEdit} /> : null}
                            {notify && coworker.id !== FOREMAN_AGENT_ID ? <NotifyToggles coworker={coworker} rule={notify.ruleOf(coworker.id)} setRule={rule => notify.setRule(coworker.id, rule)} /> : null}
                        </>
                    }
                >
                    <PinnedAvatar coworker={coworker} cell={cell} />
                </LongPressMenu>
            ))}
        </View>
    )
}

// The mode a muted coworker had before, for the second tap to give it back (Only mentions stays Only
// mentions). Lost when the app restarts: the second tap then unmutes it to Default.
const mutedFrom = new Map<string, CoworkerRule['mode']>()

// Muting it, or no longer following its scheduled tasks: a second tap switches it back. Following shows
// only once someone decided it, as on the web.
function NotifyToggles({ coworker, rule, setRule }: { coworker: HomeCoworker; rule: CoworkerRule | null; setRule: (rule: CoworkerRule) => void }) {
    const t = useTranslations('mobileHome.pinned')
    if (!rule) return null
    return (
        <>
            <MenuToggle label={t('mute', { name: coworker.name })} icon="bell-off" isOn={rule.mode === 'muted'} onChange={() => setRule({ ...rule, mode: toggleMute(coworker.id, rule.mode) })} />
            {rule.follow !== undefined && <MenuToggle label={t('unfollow')} icon="calendar-clock" isOn={!rule.follow} onChange={() => setRule({ ...rule, follow: !rule.follow })} />}
        </>
    )
}

function toggleMute(coworkerId: string, mode: CoworkerRule['mode']): CoworkerRule['mode'] {
    if (mode !== 'muted') {
        mutedFrom.set(coworkerId, mode)
        return 'muted'
    }
    const before = mutedFrom.get(coworkerId) ?? 'default'
    mutedFrom.delete(coworkerId)
    return before
}
