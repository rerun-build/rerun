import { freedSettled, largestStorageItems, shownStorage, splitStoragePath, targetBytes, targetRefs, type MachineStorage, type MachineStorageView, type StorageRef, type StorageTarget } from '@rerun/contracts'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchMachineStorage, freeMachineStorage } from '@/api/storage'
import { useAuth } from '@/auth/AuthProvider'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { AppText } from '@/components/ui/AppText'
import { Card, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Skeleton } from '@/components/ui/Skeleton'
import { usePurchaseSheet } from '@/store/useStoreBilling'
import { spacing } from '@/theme/tokens'

import { FreeNow, ItemRow, KindList, StorageHeadline, usePlaceName, useStorageFormat, type FreeProps } from './StorageParts'

// Asks again this often while the engine measures: walking a full disk takes a few seconds.
const MEASURING_POLL_MS = 3000

type Tab = 'overview' | 'files'

function useMachineStorage() {
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [view, setView] = useState<MachineStorageView | null>(null)
    // What was freed stays off the screen until the engine has measured the disk again without it.
    const [pending, setPending] = useState<StorageRef[]>([])
    const freeing = useRef(0)
    const accept = useCallback((next: MachineStorageView) => {
        if (freedSettled(next, freeing.current)) setPending([])
        setView(next)
    }, [])

    const read = useCallback(
        async (fresh = false) => {
            if (!accessToken || !workspaceId) return
            accept(await fetchMachineStorage({ accessToken, workspaceId }, { fresh }).catch(() => ({ state: 'unreachable', storage: null, measuring: false, canFree: false, addStorage: null }) as MachineStorageView))
        },
        [accessToken, workspaceId, accept]
    )

    useFocusEffect(
        useCallback(() => {
            void read()
        }, [read])
    )

    const measuring = !!view?.measuring
    useEffect(() => {
        if (!measuring) return
        const timer = setInterval(() => void read(), MEASURING_POLL_MS)
        return () => clearInterval(timer)
    }, [measuring, read])

    const free = async (target: StorageTarget): Promise<boolean> => {
        const refs = targetRefs(target)
        if (!accessToken || !workspaceId || refs.length === 0) return true
        setPending(current => [...current, ...refs])
        freeing.current += 1
        try {
            const next = await freeMachineStorage({ accessToken, workspaceId }, refs)
            freeing.current -= 1
            accept(next)
            return true
        } catch {
            freeing.current -= 1
            await read(true)
            return false
        }
    }

    const shown = view?.storage ? { ...view, storage: shownStorage(view.storage, pending) } : view
    return { view: shown, free }
}

// The Storage page of the settings: what fills the disk of the machine, and freeing it. The way to a
// bigger disk only where the store sells it here (App Store guideline 3.1.1 keeps every other one out).
export function StorageScreen() {
    const t = useTranslations('mobileSettings.storage')
    const tMore = useTranslations('mobileBilling.sheet.storage')
    const moreStorage = usePurchaseSheet('storage')
    const format = useStorageFormat()
    const placeName = usePlaceName()
    const { view, free } = useMachineStorage()
    const [tab, setTab] = useState<Tab>('overview')

    const confirm = (target: StorageTarget) => {
        const size = format.bytes(targetBytes(target))
        const clears = target.kind === 'place' || (target.kind === 'item' && target.item.action === 'clear')
        const name = target.kind === 'item' ? splitStoragePath(target.item.path).name : target.kind === 'place' ? placeName(target.place) : ''
        const body = target.kind === 'place' && target.place.kind === 'logs' ? t('confirm.clearLogsBody', { size }) : clears ? t('confirm.clearBody', { size }) : target.kind === 'item' && target.item.folder ? t('confirm.deleteFolderBody', { size }) : t('confirm.deleteBody', { size })
        Alert.alert(clears ? t('confirm.clearTitle', { name }) : t('confirm.deleteTitle', { name }), body, [
            { text: t('cancel'), style: 'cancel' },
            {
                text: clears ? t('clear') : t('delete'),
                style: 'destructive',
                onPress: () => {
                    void free(target).then(done => {
                        if (!done) Alert.alert(t('freeFailed'))
                    })
                },
            },
        ])
    }

    return (
        <SettingsSheet title={t('title')}>
            {!view || (view.state === 'ready' && !view.storage) ? (
                <StorageSkeleton />
            ) : view.state !== 'ready' || !view.storage ? (
                <View style={{ gap: spacing.xs, paddingHorizontal: spacing.lg }}>
                    <AppText variant="headline">{t(`error.${view.state === 'ready' ? 'unreachable' : view.state}.title`)}</AppText>
                    <AppText variant="callout" tone="muted">
                        {t(`error.${view.state === 'ready' ? 'unreachable' : view.state}.description`)}
                    </AppText>
                </View>
            ) : (
                <>
                    <StorageHeadline storage={view.storage} measuring={view.measuring} />
                    {moreStorage && (
                        <Card>
                            <SettingsRow testID="row-more-storage" icon="plus" label={tMore('title')} accessory="chevron" onPress={moreStorage} />
                        </Card>
                    )}
                    {!view.canFree && (
                        <AppText variant="footnote" tone="muted">
                            {t('freeAdminOnly')}
                        </AppText>
                    )}
                    <SegmentedControl
                        options={[
                            { value: 'overview', label: t('tabs.overview') },
                            { value: 'files', label: t('tabs.files') },
                        ]}
                        value={tab}
                        onChange={setTab}
                    />
                    {tab === 'overview' ? (
                        <>
                            <FreeNow storage={view.storage} onFree={confirm} canFree={view.canFree} />
                            <KindList storage={view.storage} onFree={confirm} canFree={view.canFree} />
                        </>
                    ) : (
                        <LargestFiles storage={view.storage} onFree={confirm} canFree={view.canFree} />
                    )}
                </>
            )}
        </SettingsSheet>
    )
}

function LargestFiles({ storage, onFree, canFree }: { storage: MachineStorage } & FreeProps) {
    const t = useTranslations('mobileSettings.storage')
    const items = largestStorageItems(storage).filter(({ item }) => item.action === 'delete')
    if (items.length === 0)
        return (
            <AppText variant="callout" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                {t('empty')}
            </AppText>
        )
    return (
        <Card>
            {items.map(({ item, place }, index) => (
                <View key={`${place.id}:${item.path}`}>
                    {index > 0 && <Separator />}
                    <ItemRow item={item} place={place} showPlace onFree={onFree} canFree={canFree} />
                </View>
            ))}
        </Card>
    )
}

function StorageSkeleton() {
    return (
        <View style={{ gap: spacing.lg }}>
            <Skeleton style={{ width: 180, height: 28 }} />
            <Skeleton style={{ width: 240, height: 14 }} />
            <Skeleton style={{ height: 10, borderRadius: 5 }} />
            <Skeleton style={{ height: 220, borderRadius: 18 }} />
        </View>
    )
}
