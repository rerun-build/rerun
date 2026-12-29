'use client'

import type { SettingsEntry } from '@/components/settings/settings-entry'
import { isSettingsStep, type SettingsSubPage } from '@/components/settings/settings-sub-page'
import { useSettingsText } from '@/components/settings/SettingsNav'
import { ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { MOTION } from '@rerun/ui/motion'
import { Icon, ScrollFade } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { isValidElement, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'

type Crumb = { label: string; onClick?: () => void }

// Where the page sits, above its title: "Workspace settings › Team", or "My account". On a step, the way
// back follows, each page of it answering a click: the page itself, or the `trail` of a deeper step. A step
// with no way back (the end of a flow) only says where the page sits. On a phone, a step drops the place:
// the bar above already goes back to the list, and the path has to fit.
function useCrumbs(entry: SettingsEntry, step: SettingsSubPage | null, compact: boolean): Crumb[] {
    const { t, scopeTitle, groupTitle } = useSettingsText()
    const group = groupTitle(entry.group)
    const place: Crumb[] = entry.scope === 'account' ? [{ label: scopeTitle('account') }] : [{ label: t('workspaceSettings') }, ...(entry.group === 'workspace' || !group ? [] : [{ label: group }])]
    if (!step?.onBack) return place
    const prefix = compact ? [] : place
    return step.trail ? [...prefix, ...step.trail] : [...prefix, { label: entry.label, onClick: step.onBack }]
}

function Breadcrumb({ crumbs, motionKey }: { crumbs: Crumb[]; motionKey: string }) {
    const { t } = useSettingsText()
    return (
        <AnimatePresence mode="popLayout" initial={false}>
            <motion.nav key={motionKey} {...MOTION.fade} aria-label={t('breadcrumb')} className="min-w-0">
                <ol className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    {crumbs.map((crumb, index) => (
                        <li key={`${index}:${crumb.label}`} className="flex min-w-0 items-center gap-1.5">
                            {index > 0 && <ChevronRightIcon className="size-3 shrink-0 opacity-60 rtl:rotate-180" />}
                            {crumb.onClick ? (
                                <button
                                    type="button"
                                    onClick={crumb.onClick}
                                    className="relative -mx-1.5 -my-0.5 truncate rounded-md px-1.5 py-0.5 transition-colors duration-(--motion-fast) ease-standard before:absolute before:inset-x-0 before:-inset-y-2 before:content-[''] hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground focus-visible:outline-none"
                                >
                                    {crumb.label}
                                </button>
                            ) : (
                                <span className="truncate">{crumb.label}</span>
                            )}
                        </li>
                    ))}
                </ol>
            </motion.nav>
        </AnimatePresence>
    )
}

// One centred column for every page, title included: going from one page to the next moves nothing sideways.
const PAGE_COLUMN = 'mx-auto w-full max-w-5xl'

function PageHeader({ entry, subPage, compact }: { entry: SettingsEntry; subPage: SettingsSubPage | null; compact: boolean }) {
    const step = isSettingsStep(subPage) ? subPage : null
    const crumbs = useCrumbs(entry, step, compact)
    const headerKey = step ? `${entry.id}:${step.key}` : entry.id
    const title = step?.title ?? entry.label
    const description = step ? step.description : (subPage?.description ?? entry.description)
    const icon = step?.icon ?? entry.icon

    return (
        <header className={cn('flex shrink-0 flex-col gap-3', compact ? 'px-4 pt-2 pb-2' : 'px-6 pt-6 pb-3 lg:px-8 lg:pt-8', PAGE_COLUMN)}>
            <Breadcrumb crumbs={crumbs} motionKey={headerKey} />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div key={headerKey} {...MOTION.fade} className="flex min-w-0 flex-1 basis-64 items-center gap-3.5">
                        {!compact && (isValidElement(icon) ? icon : <Icon size="md" icon={icon as SettingsEntry['icon']} />)}
                        <div className="flex min-w-0 flex-1 flex-col">
                            <h1 className={cn('font-semibold tracking-tight text-balance text-foreground', compact ? 'text-xl' : 'text-2xl leading-tight')}>{title}</h1>
                            {description && <p className="text-sm text-pretty text-muted-foreground">{description}</p>}
                        </div>
                    </motion.div>
                </AnimatePresence>
                {subPage?.actions && <div className="flex shrink-0 items-center gap-2">{subPage.actions}</div>}
            </div>
        </header>
    )
}

/**
 * A page of Settings: where it sits, its icon, its big title and line, its actions on the right, then
 * the page itself. A step inside the page (`subPage` with `onBack`) takes the title, and the path above
 * it goes back.
 */
export function SettingsPageFrame({ entry, subPage, compact = false, children }: { entry: SettingsEntry; subPage: SettingsSubPage | null; compact?: boolean; children: ReactNode }) {
    const scrollRef = useRef<HTMLDivElement>(null)
    const scrollKey = isSettingsStep(subPage) ? subPage.key : entry.id
    useLayoutEffect(() => {
        scrollRef.current?.scrollTo({ top: 0 })
    }, [scrollKey])

    return (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-settings-page={entry.id}>
            <PageHeader entry={entry} subPage={subPage} compact={compact} />
            {/* The page left goes before the next one comes: its cleanup clears what it told the header, which would wipe what the new page told it. */}
            <AnimatePresence mode="wait" initial={false}>
                <motion.div key={entry.id} {...MOTION.fade} className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <ScrollFade scrollRef={scrollRef} className="min-h-0 flex-1" contentClassName="flex min-h-full flex-col">
                        <div className={cn('flex flex-1 flex-col pb-[max(1.5rem,env(safe-area-inset-bottom))] [--page-end:max(0px,1.5rem-env(safe-area-inset-bottom))]', !compact && 'px-2 lg:px-4', PAGE_COLUMN)}>{children}</div>
                    </ScrollFade>
                </motion.div>
            </AnimatePresence>
        </div>
    )
}

// Several panels on one page (the profile and the ways to sign in), each across the page under its own title.
// A section is not the end of the page: the bar of its form has no page padding to cross.
export function SettingsPageSection({ ref, title, tone = 'default', children }: { ref?: Ref<HTMLElement>; title?: string; tone?: 'default' | 'destructive'; children: ReactNode }) {
    return (
        <section ref={ref} className="border-b [--page-end:0px] last:border-b-0">
            {title && <h3 className={cn('px-4 pt-5 text-sm font-medium', tone === 'destructive' ? 'text-destructive' : 'text-foreground')}>{title}</h3>}
            {children}
        </section>
    )
}
