'use client'

import { diskAlertLevel, FOREMAN_AGENT_ID, OTHER_COWORKERS_PLACE_ID, splitStoragePath, STORAGE_GROWTH_SHOWN_BYTES, storageKindColor, targetBytes, type MachineStorage, type StorageItem, type StorageKind, type StoragePlace, type StorageTarget } from '@rerun/contracts'
import { formatBytes, formatNumber, timeAgo } from '@rerun/i18n/format'
import { CoworkerFace } from '@rerun/ui/inbox'
import { Skeleton } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { createContext, useContext, useState, type ComponentType, type ReactNode } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/ui/icon'
import { Progress } from '@/components/ui/progress'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ArchiveIcon, ArrowUpIcon, Box3Icon, BrainIcon, CpuIcon, FileIcon, FolderIcon, PaperclipIcon, PlusIcon, ScrollTextIcon, Trash2Icon, UsersIcon } from '@/lib/icons'
import { useForemanName } from '@/hooks/useForemanName'
import { cn } from '@/lib/utils'

// The way to a bigger disk: the billing of Rerun Cloud, absent on a self-hosted install.
export type ManageMachine = { onClick: () => void; disabledReason?: string } | null

export type StorageViewProps = {
    storage: MachineStorage | null
    manage: ManageMachine
    onFree: (target: StorageTarget) => void
    // Why nothing can be deleted nor cleared from here: only an admin frees the disk.
    freeDisabledReason?: string
    // Hands the question to the Chief of Staff: it can say who uses a folder and remove it. Absent without one.
    onAskChief?: () => void
}

const FreeDisabledReason = createContext<string | undefined>(undefined)
export const FreeDisabledReasonProvider = FreeDisabledReason.Provider
export const useFreeDisabledReason = () => useContext(FreeDisabledReason)

const KIND_ICON: Record<StorageKind, ComponentType<{ className?: string }>> = {
    coworker: UsersIcon,
    shared: FolderIcon,
    brain: BrainIcon,
    uploads: PaperclipIcon,
    caches: ArchiveIcon,
    logs: ScrollTextIcon,
    home: Box3Icon,
    system: CpuIcon,
}

export function useStorageFormat() {
    const locale = useLocale()
    return {
        bytes: (bytes: number) => formatBytes(bytes, locale),
        ago: (iso: string) => timeAgo(iso, locale),
        percent: (share: number) => formatNumber(share, locale, { style: 'percent', maximumFractionDigits: 0 }),
    }
}

export function KindDot({ kind, className }: { kind: StorageKind; className?: string }) {
    return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', className)} style={{ background: storageKindColor(kind) }} />
}

export function KindGlyph({ kind, size = 'sm' }: { kind: StorageKind; size?: 'xs' | 'sm' }) {
    return <Icon size={size} icon={KIND_ICON[kind]} />
}

export function PlaceFace({ place, size = 'sm' }: { place: StoragePlace; size?: 'xs' | 'sm' }) {
    if (place.coworker) return <CoworkerFace agentId={place.coworker.id} size={size === 'xs' ? 20 : 32} />
    return <KindGlyph kind={place.kind} size={size} />
}

export function usePlaceName() {
    const t = useTranslations('storage')
    return (place: StoragePlace) => place.coworker?.name ?? (place.id === OTHER_COWORKERS_PLACE_ID ? t('otherCoworkers') : t(`kinds.${place.kind}`))
}

// One bar for the whole disk, a slice per kind, what is free left empty.
export function StorageBar({ storage, segments, className }: { storage: MachineStorage; segments: { kind: StorageKind; bytes: number }[]; className?: string }) {
    return (
        <div className={cn('flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-muted-foreground/20', className)} role="img">
            {segments.map(segment => (
                <span key={segment.kind} className="h-full first:rounded-s-full" style={{ width: `${(segment.bytes / storage.diskBytes) * 100}%`, background: storageKindColor(segment.kind) }} />
            ))}
        </div>
    )
}

export function StorageLegend({ totals }: { totals: { kind: StorageKind; bytes: number }[] }) {
    const t = useTranslations('storage.kinds')
    const format = useStorageFormat()
    return (
        <ul className="-mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
            {totals.map(total => (
                <li key={total.kind} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <KindDot kind={total.kind} />
                    {t(total.kind)}
                    <span className="text-foreground tabular-nums">{format.bytes(total.bytes)}</span>
                </li>
            ))}
        </ul>
    )
}

const DISK_TONE = { full: 'destructive', warn: 'warning' } as const

// How full the disk is, when it was measured, and the way to more room.
export function StorageHeadline({ storage, manage, bar }: { storage: MachineStorage; manage: ManageMachine; bar?: ReactNode }) {
    const t = useTranslations('storage.headline')
    const format = useStorageFormat()
    const share = Math.min(1, storage.usedBytes / storage.diskBytes)
    const level = diskAlertLevel(storage.usedBytes, storage.diskBytes)
    const tone = level ? DISK_TONE[level] : 'brand'
    return (
        <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0">
                    <p className="text-2xl font-semibold tracking-tight tabular-nums">
                        {format.bytes(storage.usedBytes)} <span className="text-base font-normal text-muted-foreground">{t('of', { total: format.bytes(storage.diskBytes) })}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                        <span className={cn('font-medium', tone === 'destructive' ? 'text-destructive' : tone === 'warning' ? 'text-warning' : 'text-foreground')}>{format.percent(share)}</span>
                        {' · '}
                        {t('free', { free: format.bytes(Math.max(0, storage.diskBytes - storage.usedBytes)) })}
                        {' · '}
                        {t('measured', { ago: format.ago(storage.measuredAt) })}
                    </p>
                </div>
                {manage && (
                    <TooltipDisabledReason reason={manage.disabledReason}>
                        <Button size="sm" variant="outline" disabled={!!manage.disabledReason} onClick={manage.onClick}>
                            <PlusIcon />
                            {t('addStorage')}
                        </Button>
                    </TooltipDisabledReason>
                )}
            </div>
            {bar ?? <Progress value={share * 100} size="sm" tone={tone} label={t('label')} />}
        </div>
    )
}

export function Grew({ bytes, className }: { bytes: number; className?: string }) {
    const t = useTranslations('storage')
    const format = useStorageFormat()
    if (bytes < STORAGE_GROWTH_SHOWN_BYTES) return null
    return (
        <span className={cn('inline-flex items-center gap-0.5 text-xs text-muted-foreground tabular-nums', className)}>
            <ArrowUpIcon className="size-3" />
            {t('grew', { size: format.bytes(bytes) })}
        </span>
    )
}

// A file or a folder: its name, where it sits, its size and age, and the way to free it.
export function ItemRow({ item, place, showPlace, onFree, leading }: { item: StorageItem; place: StoragePlace; showPlace?: boolean; onFree: (target: StorageTarget) => void; leading?: ReactNode }) {
    const t = useTranslations('storage')
    const format = useStorageFormat()
    const placeName = usePlaceName()
    const disabledReason = useFreeDisabledReason()
    const { name, folder } = splitStoragePath(item.path)
    const Glyph = item.folder ? FolderIcon : FileIcon
    return (
        <div className="flex min-w-0 items-center gap-2.5 px-3 py-2">
            {leading}
            <Glyph className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate text-sm rtl:text-right">
                    {name}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                    {showPlace ? `${placeName(place)} · ` : ''}
                    {folder && <span dir="auto">{folder}</span>}
                    {folder && ' · '}
                    {format.ago(item.modifiedAt)}
                </p>
            </div>
            <span className="shrink-0 text-sm tabular-nums">{format.bytes(item.bytes)}</span>
            {item.action && item.ref ? (
                <TooltipDisabledReason reason={disabledReason}>
                    <Button size="icon-sm" variant="ghost" aria-label={t(`actions.${item.action}`)} disabled={!!disabledReason} onClick={() => onFree({ kind: 'item', item, place })}>
                        <Trash2Icon />
                    </Button>
                </TooltipDisabledReason>
            ) : (
                <span className="size-7 shrink-0" />
            )}
        </div>
    )
}

// Who to ask before removing what the coworkers left outside their own folders.
export function AskChiefButton({ onAsk }: { onAsk: () => void }) {
    const t = useTranslations('storage.home')
    const foremanName = useForemanName()
    return (
        <Button size="sm" variant="outline" className="ms-auto" onClick={onAsk}>
            <CoworkerFace agentId={FOREMAN_AGENT_ID} size={16} />
            {t('ask', foremanName)}
        </Button>
    )
}

export function ClearButton({ place, onFree, size = 'sm' }: { place: StoragePlace; onFree: (target: StorageTarget) => void; size?: 'xs' | 'sm' }) {
    const t = useTranslations('storage.actions')
    const disabledReason = useFreeDisabledReason()
    if (!place.clearable) return null
    return (
        <TooltipDisabledReason reason={disabledReason}>
            <Button size={size} variant="outline" disabled={!!disabledReason} onClick={() => onFree({ kind: 'place', place })}>
                {t('clear')}
            </Button>
        </TooltipDisabledReason>
    )
}

// Asks before anything leaves the disk, with what it frees.
export function useFreeConfirm(onFree: (target: StorageTarget) => void) {
    const t = useTranslations('storage.confirm')
    const format = useStorageFormat()
    const placeName = usePlaceName()
    const [target, setTarget] = useState<StorageTarget | null>(null)
    const size = target ? format.bytes(targetBytes(target)) : ''
    const text = (): { title: string; body: string; cta: string } => {
        if (!target) return { title: '', body: '', cta: '' }
        if (target.kind === 'place') return { title: t('clearTitle', { name: placeName(target.place) }), body: t(target.place.kind === 'logs' ? 'clearLogsBody' : 'clearBody', { size }), cta: t('clearCta') }
        if (target.kind === 'items') return { title: t('deleteManyTitle', { count: target.items.length }), body: t('deleteManyBody', { size }), cta: t('deleteCta') }
        const { name } = splitStoragePath(target.item.path)
        if (target.item.action === 'clear') return { title: t('clearTitle', { name }), body: t('clearBody', { size }), cta: t('clearCta') }
        return { title: t('deleteTitle', { name }), body: t(target.item.folder ? 'deleteFolderBody' : 'deleteBody', { size }), cta: t('deleteCta') }
    }
    const { title, body, cta } = text()
    const dialog = (
        <ConfirmDialog
            open={target !== null}
            onOpenChange={open => !open && setTarget(null)}
            title={title}
            description={body}
            confirmLabel={cta}
            onConfirm={() => {
                if (target) onFree(target)
                setTarget(null)
            }}
        />
    )
    return { ask: setTarget, dialog }
}

export function StorageSkeleton() {
    return (
        <div className="flex flex-col gap-8 px-4 pt-2 pb-8">
            <div className="flex flex-col gap-3 rounded-xl bg-muted/50 p-4">
                <Skeleton className="h-7 w-48" />
                <Skeleton className="h-3 w-64 max-w-full" />
                <Skeleton className="h-2.5 w-full rounded-full" />
            </div>
            <div className="flex flex-col gap-2">
                {Array.from({ length: 6 }, (_, index) => (
                    <div key={index} className="flex items-center gap-3">
                        <Skeleton className="size-8 rounded-lg" />
                        <div className="flex flex-1 flex-col gap-1.5">
                            <Skeleton className="h-3.5 w-1/3" />
                            <Skeleton className="h-3 w-1/2" />
                        </div>
                        <Skeleton className="h-3.5 w-14" />
                    </div>
                ))}
            </div>
        </div>
    )
}
