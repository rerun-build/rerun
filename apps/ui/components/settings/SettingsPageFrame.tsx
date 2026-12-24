'use client'

import type { SettingsEntry } from '@/components/settings/settings-entry'
import { isSettingsStep, type SettingsSubPage } from '@/components/settings/settings-sub-page'
import { useSettingsText } from '@/components/settings/SettingsNav'
import { ArrowLeftIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { MOTION } from '@rerun/ui/motion'
import { Icon, ScrollFade } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { isValidElement, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'

// Where the page sits, above its title: "Workspace settings · Team", or "My account".
function useEyebrow(entry: SettingsEntry) {
    const { t, scopeTitle, groupTitle } = useSettingsText()
    if (entry.scope === 'account') return scopeTitle('account')
    const group = groupTitle(entry.group)
    return entry.group === 'workspace' || !group ? t('workspaceSettings') : t('eyebrow', { group })
}

function StepIcon({ icon }: { icon: NonNullable<SettingsSubPage['icon']> }) {
    return isValidElement(icon) ? icon : <Icon size="md" icon={icon as SettingsEntry['icon']} />
}

// One centred column for every page, title included: going from one page to the next moves nothing sideways.
const PAGE_COLUMN = 'mx-auto w-full max-w-5xl'

function PageHeader({ entry, subPage, compact }: { entry: SettingsEntry; subPage: SettingsSubPage | null; compact: boolean }) {
    const eyebrow = useEyebrow(entry)
    const step = isSettingsStep(subPage) ? subPage : null
    const title = step?.title ?? entry.label
    const description = step ? step.description : (subPage?.description ?? entry.description)
    const icon = step?.icon ?? entry.icon

    return (
        <header className={cn('flex shrink-0 flex-col gap-3', compact ? 'px-4 pt-2 pb-2' : 'px-6 pt-6 pb-3 lg:px-8 lg:pt-8', PAGE_COLUMN)}>
            {step?.onBack && (
                <button type="button" onClick={step.onBack} className="-ms-2 flex h-8 items-center gap-2 self-start rounded-lg px-2 text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:bg-accent hover:text-foreground">
                    <ArrowLeftIcon className="size-4 shrink-0 rtl:rotate-180" />
                    <span className="truncate">{step.backLabel ?? entry.label}</span>
                </button>
            )}
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                <AnimatePresence mode="popLayout" initial={false}>
                    <motion.div key={step ? `${entry.id}:${step.key}` : entry.id} {...MOTION.fade} className="flex min-w-0 flex-1 basis-64 items-start gap-3.5">
                        {!compact && <StepIcon icon={icon} />}
                        <span className="min-w-0 flex-1">
                            {!step && <span className="mb-0.5 block truncate text-xs font-medium text-muted-foreground">{eyebrow}</span>}
                            <h1 className={cn('font-semibold tracking-tight text-balance text-foreground', compact ? 'text-xl' : 'text-2xl')}>{title}</h1>
                            {description && <p className="mt-1 text-sm text-pretty text-muted-foreground">{description}</p>}
                        </span>
                    </motion.div>
                </AnimatePresence>
                {subPage?.actions && <div className="flex shrink-0 items-center gap-2">{subPage.actions}</div>}
            </div>
        </header>
    )
}

/**
 * A page of Settings: its icon, where it sits, its big title and line, its actions on the right, then
 * the page itself. A step inside the page (`subPage` with `onBack`) takes the title, with the way back
 * above it.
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
                    <ScrollFade scrollRef={scrollRef} className="min-h-0 flex-1">
                        <div className={cn('flex flex-col pb-[max(1.5rem,env(safe-area-inset-bottom))]', !compact && 'px-2 lg:px-4', PAGE_COLUMN)}>{children}</div>
                    </ScrollFade>
                </motion.div>
            </AnimatePresence>
        </div>
    )
}

// Several panels on one page (the profile and the ways to sign in), each across the page under its own title.
export function SettingsPageSection({ ref, title, tone = 'default', children }: { ref?: Ref<HTMLElement>; title?: string; tone?: 'default' | 'destructive'; children: ReactNode }) {
    return (
        <section ref={ref} className="border-b last:border-b-0">
            {title && <h3 className={cn('px-4 pt-5 text-sm font-medium', tone === 'destructive' ? 'text-destructive' : 'text-foreground')}>{title}</h3>}
            {children}
        </section>
    )
}
