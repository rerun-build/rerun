'use client'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/segmented'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { MAX_MODEL_ROUTES, type ModelRoute } from '@rerun/contracts'
import { AnimatedSize } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import type { RoutesProps } from './RouteFields'
import { RoutesTree } from './RoutesTree'

// How a Box switches between the workspace's routes and its own: a segmented control over the tree (the
// Box's dialog), or a button under it as on a coworker (AI providers).
type BoxRoutesControl = 'segmented' | 'customize'

export type BoxRoutesEditorProps = Omit<RoutesProps, 'routes' | 'onChange'> & {
    workspaceRoutes: ModelRoute[]
    // Null follows the workspace's routes.
    own: ModelRoute[] | null
    onChange: (next: ModelRoute[] | null) => void
    control?: BoxRoutesControl
    // Drawn at the end of the Smart routing row, such as the picker of whose routes these are.
    autoTrailing?: ReactNode
}

type Source = 'workspace' | 'own'

// The routes the coworkers of one Box pick from: the workspace's, or a list of its own that starts as a
// copy of them. A coworker with routes of its own keeps them either way.
export function BoxRoutesEditor({ workspaceRoutes, own, onChange, readOnlyReason, control = 'segmented', autoTrailing, ...props }: BoxRoutesEditorProps) {
    const t = useTranslations('connections.panel.boxRoutes')
    const tRoutes = useTranslations('connections.panel.routes')
    const [openId, setOpenId] = useState<string | null>(null)
    const [confirmingReset, setConfirmingReset] = useState(false)
    const follows = own === null
    // Going back to the workspace's routes deletes the Box's list: asked first once it holds changes of its own.
    const ownChanges = own !== null && JSON.stringify(own) !== JSON.stringify(workspaceRoutes)
    const list = own ?? workspaceRoutes
    const treeReadOnly = readOnlyReason ?? (follows ? t('followsReason') : undefined)
    const addDisabledReason = treeReadOnly ?? (list.length >= MAX_MODEL_ROUTES ? tRoutes('full', { max: MAX_MODEL_ROUTES }) : undefined)
    const setOwn = (next: boolean) => {
        if (readOnlyReason || next === !follows) return
        if (!next && ownChanges) return setConfirmingReset(true)
        onChange(next ? workspaceRoutes : null)
    }
    const sources = [
        { value: 'workspace' as const, label: t('follow') },
        { value: 'own' as const, label: t('ownLine') },
    ]

    return (
        <div className="flex flex-col gap-4">
            {control === 'segmented' && <Segmented<Source> options={sources} value={follows ? 'workspace' : 'own'} onChange={value => setOwn(value === 'own')} label={t('title')} disabled={!!readOnlyReason} />}
            <AnimatedSize>
                <RoutesTree {...props} routes={list} onChange={onChange} readOnlyReason={treeReadOnly} openId={openId} onOpen={setOpenId} addDisabledReason={addDisabledReason} autoTrailing={autoTrailing} />
            </AnimatedSize>
            {control === 'customize' && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">{follows ? t('followsLine') : t('ownLine')}</span>
                    <TooltipDisabledReason reason={readOnlyReason}>
                        {follows ? (
                            <Button size="xs" variant="secondary" disabled={!!readOnlyReason} onClick={() => setOwn(true)}>
                                {t('customize')}
                            </Button>
                        ) : (
                            <Button size="xs" variant="ghost" disabled={!!readOnlyReason} onClick={() => setOwn(false)}>
                                {t('reset')}
                            </Button>
                        )}
                    </TooltipDisabledReason>
                </div>
            )}
            <ConfirmDialog open={confirmingReset} onOpenChange={setConfirmingReset} title={t('resetTitle')} confirmLabel={t('reset')} onConfirm={() => onChange(null)} />
        </div>
    )
}
