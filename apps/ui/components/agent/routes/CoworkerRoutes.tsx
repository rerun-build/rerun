'use client'

import { RoutesTree } from '@/components/connections/routes/RoutesTree'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { RerunCredit } from '@/lib/engine/ai-sources'
import type { BoxConnection, BoxDefault } from '@/lib/engine/types'
import { ChevronRightIcon } from '@/lib/icons'
import { MAX_MODEL_ROUTES, type ModelRoute } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

export type CoworkerRoutesProps = {
    connections: BoxConnection[]
    // The routes it follows without its own: its Box's when `ownerBox` names it, else the workspace's.
    inherited: ModelRoute[]
    ownerBox: string | null
    // `null` follows the inherited routes.
    own: ModelRoute[] | null
    main: BoxDefault
    credit: RerunCredit
    onChange: (next: ModelRoute[] | null) => void
    // Left out for whoever cannot edit the inherited routes.
    onOpenInherited?: () => void
    readOnlyReason?: string
}

export function CoworkerRoutes({ connections, inherited, ownerBox, own, main, credit, onChange, onOpenInherited, readOnlyReason }: CoworkerRoutesProps) {
    const t = useTranslations('agent.coworkerRoutes')
    const [openId, setOpenId] = useState<string | null>(null)
    const follows = own === null
    const list = own ?? inherited
    const treeReason = readOnlyReason ?? (follows ? t('followsReason') : undefined)
    const addDisabledReason = treeReason ?? (list.length >= MAX_MODEL_ROUTES ? t('full', { max: MAX_MODEL_ROUTES }) : undefined)

    return (
        <div className="flex flex-col gap-3">
            <RoutesTree routes={list} connections={connections} current={main} credit={credit} onChange={onChange} readOnlyReason={treeReason} openId={openId} onOpen={setOpenId} addDisabledReason={addDisabledReason} />
            <div className="flex flex-wrap items-center gap-2">
                <TooltipDisabledReason reason={readOnlyReason}>
                    <Button size="xs" variant={follows ? 'secondary' : 'ghost'} disabled={!!readOnlyReason} onClick={() => onChange(follows ? inherited : null)}>
                        {follows ? t('customize') : ownerBox ? t('resetToBox', { box: ownerBox }) : t('reset')}
                    </Button>
                </TooltipDisabledReason>
                {follows && onOpenInherited && (
                    <Button variant="link" size="xs" className="px-0" onClick={onOpenInherited}>
                        {ownerBox ? t('editBox', { box: ownerBox }) : t('editWorkspace')}
                        <ChevronRightIcon className="size-3" />
                    </Button>
                )}
            </div>
        </div>
    )
}
