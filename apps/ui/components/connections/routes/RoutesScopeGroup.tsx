'use client'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { PanelSection } from '@/components/ui/panel-list'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { MAX_MODEL_ROUTES, routableRoutes, type ModelRoute } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { BoxRoutesEditor } from './BoxRoutesEditor'
import type { RoutesProps } from './RouteFields'
import { RoutesTree } from './RoutesTree'

type BoxRoutesEntry = { id: string; name: string; routes: ModelRoute[] | null }

export type BoxRoutesScopeProps = Omit<RoutesProps, 'routes' | 'onChange'> & {
    enabled: boolean
    onEnabledChange: (enabled: boolean) => void
    routes: ModelRoute[]
    onChange: (next: ModelRoute[]) => void
    // Every Box of the workspace, with the routes of its own (null: it follows the workspace's).
    boxes: BoxRoutesEntry[]
    onBoxChange: (boxId: string, next: ModelRoute[] | null) => void
    onUseForAll?: () => Promise<void>
}

const WORKSPACE = 'workspace'

// The Smart routing section of AI providers, for the workspace or for one Box: a picker in the Smart
// routing row says whose routes are shown. Its switch off, the routes stay saved and every coworker
// runs on its own model as before.
export function RoutesScopeGroup({ enabled, onEnabledChange, routes, onChange, boxes, onBoxChange, onUseForAll, ...props }: BoxRoutesScopeProps) {
    const t = useTranslations('connections.panel')
    const [scope, setScope] = useState<string>(WORKSPACE)
    const [openId, setOpenId] = useState<string | null>(null)
    const scoped = enabled && boxes.length > 0
    // A Box deleted meanwhile, or the switch turned off, brings the workspace's routes back.
    const box = scoped ? boxes.find(entry => entry.id === scope) : undefined
    const addDisabledReason = props.readOnlyReason ?? (routes.length >= MAX_MODEL_ROUTES ? t('routes.full', { max: MAX_MODEL_ROUTES }) : undefined)
    const toggle = (
        <TooltipDisabledReason reason={props.readOnlyReason}>
            <Switch checked={enabled} disabled={!!props.readOnlyReason} onCheckedChange={onEnabledChange} aria-label={t('routes.toggle')} />
        </TooltipDisabledReason>
    )
    const picker = scoped && (
        <Select value={box?.id ?? WORKSPACE} onValueChange={setScope}>
            <SelectTrigger size="sm" variant="ghost" aria-label={t('boxRoutes.scope')} className="max-w-40">
                <SelectValue>
                    <span className="flex min-w-0 items-center gap-2">
                        <span className="truncate">{box?.name ?? t('boxRoutes.workspace')}</span>
                        {box?.routes && <OwnRoutesDot />}
                    </span>
                </SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
                <SelectItem value={WORKSPACE}>{t('boxRoutes.workspace')}</SelectItem>
                <SelectSeparator />
                {boxes.map(entry => (
                    <SelectItem key={entry.id} value={entry.id}>
                        {entry.name}
                        {entry.routes && <OwnRoutesDot />}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )

    const body = box ? (
        <BoxRoutesEditor {...props} workspaceRoutes={routes} own={box.routes} onChange={next => onBoxChange(box.id, next)} control="customize" autoTrailing={picker} />
    ) : (
        <RoutesTree
            {...props}
            routes={routes}
            onChange={onChange}
            openId={openId}
            onOpen={setOpenId}
            addDisabledReason={addDisabledReason}
            autoTrailing={
                <span className="flex items-center gap-2">
                    {picker}
                    {toggle}
                </span>
            }
            collapsed={!enabled}
        />
    )

    const forAll = enabled && onUseForAll && <UseForAllButton onConfirm={onUseForAll} disabledReason={props.readOnlyReason ?? (routableRoutes(routes).length === 0 ? t('routes.forAllNoRoute') : undefined)} />

    return (
        <PanelSection label={t('groups.routes')} aside={forAll}>
            <div className="flex flex-col gap-3">
                <AnimatedSize>
                    <AnimatePresence mode="wait" initial={false}>
                        <motion.div key={box?.id ?? WORKSPACE} {...MOTION.fade}>
                            {body}
                        </motion.div>
                    </AnimatePresence>
                </AnimatedSize>
            </div>
        </PanelSection>
    )
}

// A Box that has routes of its own, next to its name.
function OwnRoutesDot() {
    const t = useTranslations('connections.panel.boxRoutes')
    return <span role="img" aria-label={t('ownDot')} className="size-1.5 shrink-0 rounded-full bg-success" />
}

// Every coworker of the workspace on Smart routing at once; each keeps its model as its fallback.
function UseForAllButton({ onConfirm, disabledReason }: { onConfirm: () => Promise<void>; disabledReason?: string }) {
    const t = useTranslations('connections.panel.routes')
    const [open, setOpen] = useState(false)
    const [pending, setPending] = useState(false)
    const confirm = () => {
        setPending(true)
        void onConfirm().finally(() => {
            setPending(false)
            setOpen(false)
        })
    }
    return (
        <>
            <TooltipDisabledReason reason={disabledReason}>
                <Button variant="ghost" size="xs" disabled={!!disabledReason} onClick={() => setOpen(true)}>
                    {t('forAll')}
                </Button>
            </TooltipDisabledReason>
            <ConfirmDialog
                open={open}
                onOpenChange={next => !pending && setOpen(next)}
                title={t('forAllTitle')}
                description={t('forAllDescription')}
                confirmLabel={t('forAllConfirm')}
                confirmVariant="default"
                pending={pending}
                onConfirm={event => {
                    event.preventDefault()
                    confirm()
                }}
            />
        </>
    )
}
