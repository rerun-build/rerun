import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode, SyntheticEvent } from 'react'

import { Button } from '@/components/ui/button'
import { BadgeCheck, LockIcon, PencilIcon, PlusIcon } from '@/lib/icons'
import type { ExpertPlan } from '@/ee/lib/organizations/expert-profile'
import { cn } from '@/lib/utils'

export type Press = (event: SyntheticEvent) => void

function PencilButton({ section, onEdit, className }: { section: string; onEdit: Press; className?: string }) {
    const t = useTranslations('organization.expert')
    return (
        <Button type="button" variant="outline" size="icon-sm" aria-label={t('edit', { section })} onClick={onEdit} className={cn('rounded-full', className)}>
            <PencilIcon />
        </Button>
    )
}

// A part of the profile with its pencil; without `onEdit`, as a client sees it.
export function Editable({ section, onEdit, className, children }: { section: string; onEdit?: Press; className?: string; children: ReactNode }) {
    if (!onEdit) return <div className={className}>{children}</div>
    return (
        <div className={cn('relative rounded-2xl ring-1 ring-transparent transition-[box-shadow,background-color] duration-(--motion-fast) ease-standard hover:bg-muted/30 hover:ring-border', className)}>
            {children}
            <PencilButton section={section} onEdit={onEdit} className="absolute end-2 top-2 bg-background shadow-xs" />
        </div>
    )
}

export function Block({ title, onEdit, action, children }: { title: string; onEdit?: Press; action?: ReactNode; children: ReactNode }) {
    return (
        <section className="flex min-w-0 flex-col gap-3">
            <div className="flex min-h-8 items-center justify-between gap-3">
                <h3 className="text-lg font-semibold tracking-[-0.02em]">{title}</h3>
                {action ?? (onEdit && <PencilButton section={title} onEdit={onEdit} />)}
            </div>
            {children}
        </section>
    )
}

export function EmptyLine({ onClick, children }: { onClick: Press; children: ReactNode }) {
    return (
        <button type="button" onClick={onClick} className="mt-1 flex w-full items-center gap-2 rounded-xl border border-dashed border-border px-3 py-2.5 text-start text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:border-foreground/30 hover:text-foreground">
            <PlusIcon className="size-4 shrink-0" />
            {children}
        </button>
    )
}

export function Chips({ items }: { items: string[] }) {
    return (
        <ul className="flex flex-wrap gap-1.5">
            {items.map(item => (
                <li key={item} className="rounded-full bg-foreground/5 px-2.5 py-1 text-xs text-foreground/80 ring-1 ring-foreground/10">
                    {item}
                </li>
            ))}
        </ul>
    )
}

// Worn by every profile on the page. Before that, the editor shows it greyed, locked while the plan has not started.
export function ExpertMark({ live, editing, plan }: { live: boolean; editing: boolean; plan: ExpertPlan }) {
    const t = useTranslations('organization.expert.badge')
    if (live)
        return (
            <Badge tone="brand" size="sm" leading={<BadgeCheck className="size-3.5" />} className={cn(editing && 'me-10')}>
                {t('name')}
            </Badge>
        )
    if (!editing) return null
    return (
        <span className="me-10 flex flex-wrap items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 py-1 text-xs text-muted-foreground">
            <BadgeCheck className="size-3.5" />
            {t('name')}
            {(plan === 'none' || plan === 'trial') && (
                <span className="flex items-center gap-1 opacity-70">
                    <LockIcon className="size-3" />
                    {t('locked')}
                </span>
            )}
        </span>
    )
}
