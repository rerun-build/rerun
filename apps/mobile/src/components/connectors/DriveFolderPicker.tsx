import { coveringPick, hitLocation, holdsChosen, type DriveFolder, type DriveFolderHit, type DriveFolderPath, type DriveFolderPick, type DriveFolderPicks } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { readDriveFolders } from '@/api/vault'
import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

export type DriveFolderToggle = (pick: DriveFolderPick, on: boolean) => void

const ROOT = '__root__'
const INDENT = 16
const SEARCH_PAUSE_MS = 200

function useFolderLevels(caller: Caller, itemId: string) {
    const [byParent, setByParent] = useState<Record<string, DriveFolder[] | null | undefined>>({})
    const asked = useRef(new Set<string>())
    const load = useCallback(
        (parentId: string | null) => {
            const key = parentId ?? ROOT
            if (asked.current.has(key)) return
            asked.current.add(key)
            readDriveFolders(caller, itemId, parentId ? { parent: parentId } : {}).then(
                answer => setByParent(current => ({ ...current, [key]: answer.folders ?? [] })),
                () => {
                    asked.current.delete(key)
                    setByParent(current => ({ ...current, [key]: null }))
                },
            )
        },
        [caller, itemId],
    )
    return { load, childrenOf: (parentId: string | null) => byParent[parentId ?? ROOT] }
}

function useFolderSearch(caller: Caller, itemId: string, query: string): DriveFolderHit[] | null | undefined {
    const [hits, setHits] = useState<DriveFolderHit[] | null | undefined>(undefined)
    const trimmed = query.trim()
    useEffect(() => {
        if (!trimmed) return
        let live = true
        const timer = setTimeout(
            () =>
                readDriveFolders(caller, itemId, { q: trimmed }).then(
                    answer => live && setHits(answer.hits ?? []),
                    () => live && setHits(null),
                ),
            SEARCH_PAUSE_MS,
        )
        return () => {
            live = false
            clearTimeout(timer)
            setHits(undefined)
        }
    }, [caller, itemId, trimmed])
    return trimmed ? hits : undefined
}

type RowState = { checked: boolean; covered: boolean; partial: boolean }

function rowState(picks: DriveFolderPicks, path: DriveFolderPath): RowState {
    const id = path[path.length - 1]?.id
    return { checked: picks.some(pick => pick.folderId === id), covered: !!coveringPick(picks, path), partial: holdsChosen(picks, path) }
}

function boxIcon(state: RowState): IconName {
    if (state.checked || state.covered) return 'square-check-fill'
    return state.partial ? 'square-dashed' : 'square'
}

function FolderRow({ name, detail, depth = 0, state, onToggle, expand, open }: { name: string; detail?: string; depth?: number; state: RowState; onToggle: (on: boolean) => void; expand?: () => void; open?: boolean }) {
    const theme = useTheme()
    const on = state.checked || state.covered
    const strong = on || state.partial
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingStart: depth * INDENT }}>
            <View style={{ width: 36, alignItems: 'center' }}>
                {expand && (
                    <Pressable onPress={expand} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: !!open }} accessibilityLabel={name}>
                        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={15} color={theme.mutedForeground} />
                    </Pressable>
                )}
            </View>
            <Pressable
                onPress={() => onToggle(!state.checked)}
                disabled={state.covered}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on ? true : state.partial ? 'mixed' : false, disabled: state.covered }}
                style={({ pressed }) => ({ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingHorizontal: spacing.sm, borderRadius: radius.md, backgroundColor: pressed ? theme.muted : 'transparent', opacity: state.covered ? 0.55 : 1 })}
            >
                <Icon name={boxIcon(state)} size={18} color={strong ? theme.foreground : theme.mutedForeground} />
                <Icon name="folder" size={17} color={strong ? theme.foreground : theme.mutedForeground} />
                <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText variant="body" tone={strong ? undefined : 'muted'} numberOfLines={1}>
                        {name}
                    </AppText>
                    {detail && (
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {detail}
                        </AppText>
                    )}
                </View>
            </Pressable>
        </View>
    )
}

function Loading() {
    return (
        <View style={{ gap: spacing.sm, paddingVertical: spacing.xs }} accessibilityState={{ busy: true }}>
            {[0, 1, 2].map(row => (
                <Skeleton key={row} style={{ height: 40, borderRadius: radius.md }} />
            ))}
        </View>
    )
}

function Empty({ children }: { children: ReactNode }) {
    return (
        <AppText variant="body" tone="muted" style={{ textAlign: 'center', paddingVertical: spacing.xl }}>
            {children}
        </AppText>
    )
}

function FolderTree({ caller, itemId, picks, onToggle }: { caller: Caller; itemId: string; picks: DriveFolderPicks; onToggle: DriveFolderToggle }) {
    const t = useTranslations('mobileConnectors.driveAccess')
    const { load, childrenOf } = useFolderLevels(caller, itemId)
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
    useEffect(() => load(null), [load])

    const expand = (id: string) => {
        load(id)
        setOpen(current => {
            const next = new Set(current)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }

    const branch = (parentId: string | null, parentPath: DriveFolderPath): ReactNode => {
        const folders = childrenOf(parentId)
        if (folders === undefined) return <Loading />
        if (folders === null) return <Empty>{t('loadFailed')}</Empty>
        if (folders.length === 0 && parentId === null) return <Empty>{t('empty')}</Empty>
        return folders.map(folder => {
            const path = [...parentPath, { id: folder.id, name: folder.name }]
            const expanded = open.has(folder.id)
            return (
                <View key={folder.id}>
                    <FolderRow name={folder.name} depth={parentPath.length} state={rowState(picks, path)} onToggle={on => onToggle({ folderId: folder.id, path }, on)} expand={folder.hasChildren ? () => expand(folder.id) : undefined} open={expanded} />
                    {expanded && branch(folder.id, path)}
                </View>
            )
        })
    }

    return <>{branch(null, [])}</>
}

function SearchResults({ caller, itemId, top, query, picks, onToggle }: { caller: Caller; itemId: string; top: DriveTop; query: string; picks: DriveFolderPicks; onToggle: DriveFolderToggle }) {
    const t = useTranslations('mobileConnectors.driveAccess')
    const hits = useFolderSearch(caller, itemId, query)
    if (hits === undefined) return <Loading />
    if (hits === null) return <Empty>{t('loadFailed')}</Empty>
    if (hits.length === 0) return <Empty>{t('noResults')}</Empty>
    return (
        <>
            {hits.map(hit => (
                <FolderRow key={hit.folder.id} name={hit.folder.name} detail={hitLocation(hit, t(top))} state={rowState(picks, hit.path)} onToggle={on => onToggle({ folderId: hit.folder.id, path: hit.path }, on)} />
            ))}
        </>
    )
}

// The tree of My Drive, each folder ticked on its own, or the folders found by name while a search is typed.
// What the top of the drive is called: My Drive on Google Drive, My files on OneDrive.
export type DriveTop = 'myDrive' | 'myFiles'

export function DriveFolderPicker({ caller, itemId, top, query, picks, onToggle }: { caller: Caller; itemId: string; top: DriveTop; query: string; picks: DriveFolderPicks; onToggle: DriveFolderToggle }) {
    return <View>{query.trim() ? <SearchResults caller={caller} itemId={itemId} top={top} query={query} picks={picks} onToggle={onToggle} /> : <FolderTree caller={caller} itemId={itemId} picks={picks} onToggle={onToggle} />}</View>
}
