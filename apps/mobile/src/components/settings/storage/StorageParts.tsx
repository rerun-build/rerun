import { agentKindOfEngineId, diskAlertLevel, OTHER_COWORKERS_PLACE_ID, splitStoragePath, STORAGE_GROWTH_SHOWN_BYTES, storageKindColor, storageKindTotals, type MachineStorage, type StorageItem, type StorageKind, type StorageKindTotal, type StoragePlace, type StorageTarget } from '@rerun/contracts'
import { formatBytes, formatNumber } from '@rerun/i18n/format'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { useLocale, useTranslations } from 'use-intl'

import { minutesSince } from '@/components/home/board'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const KIND_ICON: Record<StorageKind, IconName> = {
    coworker: 'users',
    shared: 'folder',
    brain: 'brain',
    uploads: 'paperclip',
    caches: 'archive',
    logs: 'file',
    home: 'package',
    system: 'cpu',
}

export type FreeProps = { onFree: (target: StorageTarget) => void; canFree: boolean }

// The app's own "5 min ago": Hermes has no Intl.RelativeTimeFormat, which timeAgo of @rerun/i18n needs.
export function useStorageFormat() {
    const locale = useLocale()
    const timeAgo = useTimeAgo()
    return {
        bytes: (bytes: number) => formatBytes(bytes, locale),
        ago: (iso: string) => timeAgo(minutesSince(iso) ?? 0),
        percent: (share: number) => formatNumber(share, locale, { style: 'percent', maximumFractionDigits: 0 }),
    }
}

export function usePlaceName() {
    const t = useTranslations('mobileSettings.storage')
    return (place: StoragePlace) => place.coworker?.name ?? (place.id === OTHER_COWORKERS_PLACE_ID ? t('otherCoworkers') : t(`kinds.${place.kind}`))
}

function Dot({ kind }: { kind: StorageKind }) {
    return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: storageKindColor(kind) }} />
}

// How full the disk is, a slice per kind, and the legend under it.
export function StorageHeadline({ storage, measuring }: { storage: MachineStorage; measuring: boolean }) {
    const theme = useTheme()
    const t = useTranslations('mobileSettings.storage')
    const format = useStorageFormat()
    const share = Math.min(1, storage.usedBytes / storage.diskBytes)
    const totals = storageKindTotals(storage)
    const level = diskAlertLevel(storage.usedBytes, storage.diskBytes)
    const percentTone = level === 'full' ? theme.destructive : level === 'warn' ? theme.warning : theme.foreground
    return (
        <View style={{ gap: spacing.md }}>
            <View style={{ gap: spacing.xs }}>
                <AppText variant="title">
                    {format.bytes(storage.usedBytes)}{' '}
                    <AppText variant="body" tone="muted">
                        {t('of', { total: format.bytes(storage.diskBytes) })}
                    </AppText>
                </AppText>
                <AppText variant="footnote" tone="muted">
                    <AppText variant="footnote" medium style={{ color: percentTone }}>
                        {t('free', { percent: format.percent(share), free: format.bytes(Math.max(0, storage.diskBytes - storage.usedBytes)) })}
                    </AppText>
                    {' · '}
                    {measuring ? t('measuring') : t('measured', { ago: format.ago(storage.measuredAt) })}
                </AppText>
            </View>
            <View accessibilityRole="image" style={{ flexDirection: 'row', height: 10, gap: 1, borderRadius: 5, overflow: 'hidden', backgroundColor: theme.muted }}>
                {totals.map(total => (
                    <View key={total.kind} style={{ width: `${(total.bytes / storage.diskBytes) * 100}%`, backgroundColor: storageKindColor(total.kind) }} />
                ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs }}>
                {totals.map(total => (
                    <View key={total.kind} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Dot kind={total.kind} />
                        <AppText variant="footnote" tone="muted">
                            {t(`kinds.${total.kind}`)}{' '}
                            <AppText variant="footnote">{format.bytes(total.bytes)}</AppText>
                        </AppText>
                    </View>
                ))}
            </View>
        </View>
    )
}

function Grew({ bytes }: { bytes: number }) {
    const t = useTranslations('mobileSettings.storage')
    const format = useStorageFormat()
    if (bytes < STORAGE_GROWTH_SHOWN_BYTES) return null
    return (
        <AppText variant="caption" tone="muted">
            {t('grew', { size: format.bytes(bytes) })}
        </AppText>
    )
}

// What can go right now without losing any work: the caches and the logs.
export function FreeNow({ storage, onFree, canFree }: { storage: MachineStorage } & FreeProps) {
    const t = useTranslations('mobileSettings.storage')
    const format = useStorageFormat()
    const freeable = storage.places.filter(place => place.clearable && place.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    if (freeable.length === 0) return null
    return (
        <View style={{ gap: spacing.sm }}>
            <AppText variant="footnote" tone="muted" medium style={{ paddingHorizontal: spacing.lg }}>
                {t('freeNow', { size: format.bytes(freeable.reduce((sum, place) => sum + place.bytes, 0)) })}
            </AppText>
            <Card>
                {freeable.map((place, index) => (
                    <View key={place.id}>
                        {index > 0 && <Separator />}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg }}>
                            <Icon name={KIND_ICON[place.kind]} size={18} color={storageKindColor(place.kind)} />
                            <View style={{ flex: 1, gap: 2 }}>
                                <AppText variant="body">{t(`kinds.${place.kind}`)}</AppText>
                                <AppText variant="footnote" tone="muted">
                                    {format.bytes(place.bytes)}
                                </AppText>
                                <Grew bytes={place.grewBytes} />
                            </View>
                            <Button label={t('clear')} size="sm" variant="outline" disabled={!canFree} onPress={() => onFree({ kind: 'place', place })} />
                        </View>
                    </View>
                ))}
            </Card>
        </View>
    )
}

function Chevron({ open }: { open: boolean }) {
    const theme = useTheme()
    return <Icon name={open ? 'chevron-down' : 'chevron-right'} size={13} color={theme.mutedForeground} />
}

// The kinds by size, each opening in place on what fills it: the coworkers, then their files.
export function KindList({ storage, onFree, canFree }: { storage: MachineStorage } & FreeProps) {
    const t = useTranslations('mobileSettings.storage')
    const [open, setOpen] = useState<StorageKind | null>(null)
    return (
        <View style={{ gap: spacing.sm }}>
            <AppText variant="footnote" tone="muted" medium style={{ paddingHorizontal: spacing.lg }}>
                {t('overview')}
            </AppText>
            <Card>
                {storageKindTotals(storage).map((total, index) => (
                    <View key={total.kind}>
                        {index > 0 && <Separator />}
                        <KindRow total={total} storage={storage} open={open === total.kind} onToggle={() => setOpen(open === total.kind ? null : total.kind)} onFree={onFree} canFree={canFree} />
                    </View>
                ))}
            </Card>
        </View>
    )
}

function KindRow({ total, storage, open, onToggle, onFree, canFree }: { total: StorageKindTotal; storage: MachineStorage; open: boolean; onToggle: () => void } & FreeProps) {
    const theme = useTheme()
    const t = useTranslations('mobileSettings.storage')
    const format = useStorageFormat()
    const home = total.kind === 'home'
    // The hub keeps the folders of the home from a member who does not reach every Box.
    const locked = total.kind === 'system' || (home && total.places.every(place => place.largest.length === 0))
    const rerun = total.places[0]?.rerunBytes
    return (
        <View>
            <Pressable disabled={locked} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                <Icon name={KIND_ICON[total.kind]} size={18} color={storageKindColor(total.kind)} />
                <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="body">{t(`kinds.${total.kind}`)}</AppText>
                    <AppText variant="footnote" tone="muted" numberOfLines={home || total.kind === 'system' ? undefined : 1}>
                        {rerun ? t('systemSplit', { os: format.bytes(total.bytes - rerun), rerun: format.bytes(rerun) }) : t(`hints.${total.kind}`)}
                    </AppText>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                    <AppText variant="body">{format.bytes(total.bytes)}</AppText>
                    <AppText variant="caption" tone="muted">
                        {format.percent(total.bytes / storage.diskBytes)}
                    </AppText>
                </View>
                {!locked && <Chevron open={open} />}
            </Pressable>
            {open && !locked && (
                <View style={{ backgroundColor: theme.background }}>
                    {total.places.map(place => (total.kind === 'coworker' ? <CoworkerLine key={place.id} place={place} onFree={onFree} canFree={canFree} /> : <PlaceItems key={place.id} place={place} onFree={onFree} canFree={canFree} />))}
                </View>
            )}
        </View>
    )
}

function CoworkerLine({ place, onFree, canFree }: { place: StoragePlace } & FreeProps) {
    const theme = useTheme()
    const t = useTranslations('mobileSettings.storage')
    const format = useStorageFormat()
    const placeName = usePlaceName()
    const [open, setOpen] = useState(false)
    const parts = (place.parts ?? []).filter(part => part.bytes > 0).sort((a, b) => b.bytes - a.bytes)
    return (
        <View>
            <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                {place.coworker ? <CoworkerAvatar coworker={{ id: place.coworker.id, kind: agentKindOfEngineId(place.coworker.id), status: 'idle' }} size={28} animated={false} /> : <Icon name="users" size={18} color={theme.mutedForeground} />}
                <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="callout" numberOfLines={1}>
                        {placeName(place)}
                    </AppText>
                    {parts.length > 0 && (
                        <AppText variant="caption" tone="muted" numberOfLines={1}>
                            {parts.map(part => `${t(`parts.${part.part}`)} ${format.bytes(part.bytes)}`).join(' · ')}
                        </AppText>
                    )}
                    <Grew bytes={place.grewBytes} />
                </View>
                <AppText variant="callout">{format.bytes(place.bytes)}</AppText>
                {place.largest.length > 0 && <Chevron open={open} />}
            </Pressable>
            {open && <PlaceItems place={place} onFree={onFree} canFree={canFree} />}
        </View>
    )
}

function PlaceItems({ place, onFree, canFree }: { place: StoragePlace } & FreeProps) {
    const t = useTranslations('mobileSettings.storage')
    if (place.largest.length === 0)
        return (
            <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
                {t('empty')}
            </AppText>
        )
    return (
        <View>
            {place.largest.map(item => (
                <ItemRow key={item.path} item={item} place={place} onFree={onFree} canFree={canFree} />
            ))}
        </View>
    )
}

// A file or a folder: its name, where it sits, its size and age, and the way to free it.
export function ItemRow({ item, place, showPlace, onFree, canFree }: { item: StorageItem; place: StoragePlace; showPlace?: boolean } & FreeProps) {
    const theme = useTheme()
    const t = useTranslations('mobileSettings.storage')
    const format = useStorageFormat()
    const placeName = usePlaceName()
    const { name, folder } = splitStoragePath(item.path)
    const label = item.action === 'clear' ? t('clear') : t('delete')
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.lg }}>
            <Icon name={item.folder ? 'folder' : 'file'} size={16} color={theme.mutedForeground} />
            <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="callout" numberOfLines={1}>
                    {name}
                </AppText>
                <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {[showPlace ? placeName(place) : null, folder || null, format.ago(item.modifiedAt)].filter(Boolean).join(' · ')}
                </AppText>
            </View>
            <AppText variant="callout">{format.bytes(item.bytes)}</AppText>
            {item.action && item.ref ? (
                <Pressable disabled={!canFree} onPress={() => onFree({ kind: 'item', item, place })} accessibilityRole="button" accessibilityLabel={`${label} ${name}`} accessibilityState={{ disabled: !canFree }} hitSlop={6} style={({ pressed }) => ({ width: 36, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', opacity: !canFree ? 0.35 : pressed ? 0.5 : 1 })}>
                    <Icon name="trash" size={16} color={theme.mutedForeground} />
                </Pressable>
            ) : (
                <View style={{ width: 36 }} />
            )}
        </View>
    )
}
