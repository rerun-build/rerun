'use client'

import { Group } from '@/components/connections/AiProvidersPanel'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { MAX_MODEL_ROUTES, routableRoutes } from '@rerun/contracts'
import type { RoutesProps } from './RouteFields'
import { RoutesTree } from './RoutesTree'

export type RoutesGroupProps = RoutesProps & { enabled: boolean; onEnabledChange: (enabled: boolean) => void; onUseForAll?: () => Promise<void> }

// The kinds of task a coworker on Smart routing tells apart, each with the model it runs on. It picks one per
// conversation, from its first message. Its switch off, the routes stay saved and every coworker runs on
// its own model as before.
export function RoutesGroup({ enabled, onEnabledChange, onUseForAll, ...props }: RoutesGroupProps) {
    const t = useTranslations('connections.panel')
    const [openId, setOpenId] = useState<string | null>(null)
    const addDisabledReason = props.readOnlyReason ?? (props.routes.length >= MAX_MODEL_ROUTES ? t('routes.full', { max: MAX_MODEL_ROUTES }) : undefined)
    const toggle = (
        <TooltipDisabledReason reason={props.readOnlyReason}>
            <Switch checked={enabled} disabled={!!props.readOnlyReason} onCheckedChange={onEnabledChange} aria-label={t('routes.toggle')} />
        </TooltipDisabledReason>
    )
    const forAll = enabled && onUseForAll && <UseForAllButton onConfirm={onUseForAll} disabledReason={props.readOnlyReason ?? (routableRoutes(props.routes).length === 0 ? t('routes.forAllNoRoute') : undefined)} />
    return (
        <Group title={t('groups.routes')} addMenu={forAll}>
            <RoutesTree {...props} openId={openId} onOpen={setOpenId} addDisabledReason={addDisabledReason} autoTrailing={toggle} collapsed={!enabled} />
        </Group>
    )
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
