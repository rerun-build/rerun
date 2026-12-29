'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useRoleCan } from '@/hooks/useCan'
import { useErrorText } from '@/hooks/useErrorText'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { effectiveDefault } from '@/lib/engine/ai-sources'
import { ZapIcon } from '@/lib/icons'
import type { ModelRoute } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { BoxRoutesEditor, type BoxRoutesEditorProps } from './BoxRoutesEditor'

type BoxRoutesDialogBodyProps = BoxRoutesEditorProps & { boxName: string; onDone: () => void }

type SpaceRoutesDialogProps = { spaceId: string | null; boxName: string; open: boolean; onOpenChange: (open: boolean) => void }

// The routes of a Box, opened from its menu on the board (right click › Smart routing) or from one of its
// coworkers: the workspace's routes, or a list of its own.
export function SpaceRoutesDialog({ spaceId, boxName, open, onOpenChange }: SpaceRoutesDialogProps) {
    const t = useTranslations('connections')
    const errorText = useErrorText()
    const credit = useRerunCredit()
    const { connections, boxDefault, routes, spaceRoutes, setSpaceRoutes } = useWorkspaceConnections()
    const routesByRole = useRoleCan('ai.routing')
    const providersOpen = useWorkspaceFeature('aiProviders')
    const save = (next: ModelRoute[] | null) => {
        if (!spaceId) return
        void setSpaceRoutes(spaceId, next).then(result => {
            if (!result.success) toast.error(errorText(result, t('errors.routesFailed')))
        })
    }
    return (
        <BoxRoutesDialog
            open={open && !!spaceId}
            onOpenChange={onOpenChange}
            boxName={boxName}
            workspaceRoutes={routes.routes}
            own={spaceId ? (spaceRoutes[spaceId] ?? null) : null}
            onChange={save}
            connections={connections}
            current={effectiveDefault(boxDefault)}
            credit={credit}
            readOnlyReason={routesByRole && providersOpen ? undefined : t('panel.adminOnly')}
        />
    )
}

function BoxRoutesDialog({ open, onOpenChange, ...props }: Omit<BoxRoutesDialogBodyProps, 'onDone'> & { open: boolean; onOpenChange: (open: boolean) => void }) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <BoxRoutesDialogBody {...props} control="segmented" onDone={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    )
}

function BoxRoutesDialogBody({ boxName, onDone, ...props }: BoxRoutesDialogBodyProps) {
    const t = useTranslations('connections.panel.boxRoutes')
    return (
        <div className="flex flex-col gap-4">
            <DialogHeaderBar icon={ZapIcon} title={t('title')} description={boxName} />
            <BoxRoutesEditor {...props} />
            <DialogFooter>
                <Button onClick={onDone}>{t('done')}</Button>
            </DialogFooter>
        </div>
    )
}
