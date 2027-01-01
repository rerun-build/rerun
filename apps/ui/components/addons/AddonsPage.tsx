'use client'

import { useSettingsSubPage } from '@/components/settings/settings-sub-page'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { PanelSteps } from '@/components/ui/panel-steps'
import { PuzzleIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { GLIDE, MOTION } from '@rerun/ui/motion'
import { Glide, StatusDot } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import type { AddonChange, AddonSlug, AddonView } from './addon'
import { RowChevron } from './AddonConnection'
import { AddonDetail } from './AddonDetail'
import { AddonIcon } from './AddonIcon'
import { useAddonText } from './useAddonText'

type AddonsPageProps = {
    addons: AddonView[]
    open: AddonSlug | null
    onOpen: (slug: AddonSlug | null) => void
    onChange: AddonChange
    // A phone has no room for the list beside the add-on.
    compact?: boolean
    // An add-on set up in the page itself draws its own detail.
    renderDetail?: (addon: AddonView) => ReactNode
}

type ListProps = { addons: AddonView[]; onOpen: (slug: AddonSlug) => void }

function SignedOut({ addon }: { addon: AddonView }) {
    const { t, signedOut } = useAddonText()
    const count = signedOut(addon)
    if (count === 0) return null
    return (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <StatusDot tone="destructive" />
            <span className="sr-only @md/addon:not-sr-only">{t('summary.signedOut', { count })}</span>
        </span>
    )
}

function AddonRows({ addons, onOpen }: ListProps) {
    const { name, summary, cost } = useAddonText()
    return (
        <PanelList className="@container/addon">
            {addons.map(addon => (
                <PanelRow
                    key={addon.slug}
                    onClick={() => onOpen(addon.slug)}
                    leading={<AddonIcon slug={addon.slug} on={addon.connected} />}
                    title={name(addon)}
                    description={
                        <>
                            {summary(addon)}
                            <span className="block @md/addon:hidden">{cost(addon.cost)}</span>
                        </>
                    }
                    actions={
                        <span className="flex items-center gap-3">
                            <SignedOut addon={addon} />
                            <span className="hidden text-xs text-muted-foreground tabular-nums @md/addon:inline">{cost(addon.cost)}</span>
                            <RowChevron />
                        </span>
                    }
                />
            ))}
        </PanelList>
    )
}

function AddonRail({ addons, open, onOpen }: ListProps & { open: AddonSlug }) {
    const { t, name, summary, signedOut } = useAddonText()
    return (
        <nav aria-label={t('title')} className="relative flex w-56 shrink-0 flex-col gap-0.5">
            <Glide className="bg-accent/60" />
            {addons.map(addon => {
                const selected = addon.slug === open
                return (
                    <button key={addon.slug} type="button" data-glide-row={selected ? undefined : ''} aria-current={selected ? 'page' : undefined} onClick={() => onOpen(addon.slug)} className="relative flex items-center gap-2.5 rounded-lg px-2 py-2 text-start">
                        {selected && <motion.span layoutId="addon-rail" aria-hidden transition={GLIDE} className="absolute inset-0 rounded-lg bg-accent" />}
                        <AddonIcon slug={addon.slug} on={addon.connected} size="sm" className="relative" />
                        <span className="relative flex min-w-0 flex-1 flex-col">
                            <span className={cn('truncate text-sm', selected ? 'font-medium text-foreground' : 'text-foreground/90')}>{name(addon)}</span>
                            <span className="truncate text-xs text-muted-foreground">{summary(addon)}</span>
                        </span>
                        {signedOut(addon) > 0 && <StatusDot tone="destructive" className="relative" />}
                    </button>
                )
            })}
        </nav>
    )
}

function SplitPage({ addons, open, onOpen, onChange, renderDetail }: AddonsPageProps) {
    const { name, cost } = useAddonText()
    const addon = addons.find(item => item.slug === open) ?? addons[0]
    return (
        <div className="flex items-start gap-6 px-4 pt-2 pb-8">
            <AddonRail addons={addons} open={addon.slug} onOpen={onOpen} />
            <AnimatePresence mode="wait" initial={false}>
                <motion.div key={addon.slug} {...MOTION.fade} className="flex min-w-0 flex-1 flex-col gap-6">
                    <header className="flex items-center gap-3">
                        <AddonIcon slug={addon.slug} on={addon.connected} />
                        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{name(addon)}</h2>
                        <span className="text-xs text-muted-foreground">{cost(addon.cost)}</span>
                    </header>
                    {renderDetail?.(addon) || <AddonDetail addon={addon} onChange={onChange} />}
                </motion.div>
            </AnimatePresence>
        </div>
    )
}

function DrillPage({ addons, open, onOpen, onChange, renderDetail }: AddonsPageProps) {
    const { name, summary } = useAddonText()
    const addon = addons.find(item => item.slug === open)
    useSettingsSubPage(addon ? { key: `addon:${addon.slug}`, icon: <AddonIcon slug={addon.slug} on={addon.connected} />, title: name(addon), description: addon.connected ? summary(addon) : undefined, onBack: () => onOpen(null) } : null)
    return (
        <PanelSteps stepKey={addon?.slug ?? 'list'} depth={addon ? 1 : 0}>
            <div className="px-4 pt-2 pb-8">{addon ? (renderDetail?.(addon) || <AddonDetail addon={addon} onChange={onChange} />) : <AddonRows addons={addons} onOpen={onOpen} />}</div>
        </PanelSteps>
    )
}

/** Settings › Add-ons: the add-ons with what is connected, for whom and at what cost, beside the one being set. */
export function AddonsPage(props: AddonsPageProps) {
    const { t } = useAddonText()
    if (props.addons.length === 0) return <EmptyState icon={PuzzleIcon} title={t('empty')} />
    return props.compact ? <DrillPage {...props} /> : <SplitPage {...props} />
}
