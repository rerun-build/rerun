'use client'

import { ChoiceCards } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { WriteGuard } from '../frame/WriteGuard'
import { WHITE_CARD } from '../page/ConsolePage'
import { ROLE_STARTS, type RoleStart } from './roles'

const STARTS = Object.keys(ROLE_STARTS) as RoleStart[]

// Before the first role: where it starts from.
export function RoleStarts({ held, onStart }: { held: WriteGuard; onStart: (start: RoleStart) => void }) {
    const t = useTranslations('organization.consoleRoles')
    const [picked, setPicked] = useState<RoleStart>(STARTS[0])
    return (
        <div className={cn(WHITE_CARD, 'flex flex-col gap-4 p-5 sm:p-6')}>
            <div className="space-y-1">
                <h3 className="text-base font-medium">{t('empty.title')}</h3>
                <p className="text-sm text-muted-foreground">{t('empty.description')}</p>
            </div>
            <ChoiceCards label={t('empty.title')} value={picked} onChange={setPicked} className="sm:grid-flow-row sm:grid-cols-2" options={STARTS.map(start => ({ value: start, label: t(`starts.${start}.name`), summary: t(`starts.${start}.line`) }))} />
            <Button onClick={held.guard(() => onStart(picked))} className="self-start max-sm:w-full">
                {t('create')}
            </Button>
        </div>
    )
}
