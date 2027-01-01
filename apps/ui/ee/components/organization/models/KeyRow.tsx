'use client'

import type { AiProfile, OrganizationModelKey } from '@rerun/contracts'
import { formatList } from '@rerun/i18n/format'
import { PanelRow } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { KeyIcon, PencilIcon, Trash2Icon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { LimitNote } from '../page/LimitNote'

type KeyRowProps = { modelKey: OrganizationModelKey; profiles: AiProfile[]; held: WriteGuard; onEdit: (key: OrganizationModelKey) => void; onDelete: (key: OrganizationModelKey) => void }

export function KeyRow({ modelKey, profiles, held, onEdit, onDelete }: KeyRowProps) {
    const t = useTranslations('organization.models.keys')
    const locale = useLocale()
    const [deleting, setDeleting] = useState(false)
    const [blocked, setBlocked] = useState(false)
    const { name, hint, error, profileIds } = modelKey
    const users = profiles.filter(profile => profileIds.includes(profile.id)).map(profile => profile.name)
    const inUse = profileIds.length > 0
    return (
        <>
            <PanelRow
                icon={KeyIcon}
                title={name}
                description={
                    <>
                        <span className="font-mono">sk-or-v1-••••{hint}</span>
                        <span> · {inUse ? t('usedBy', { profiles: formatList(users, locale) }) : t('unused')}</span>
                    </>
                }
                actions={
                    <>
                        <Button variant="ghost" size="icon-sm" aria-label={t('edit', { name })} className="text-muted-foreground" onClick={held.guard(() => onEdit(modelKey))}>
                            <PencilIcon />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={t('remove', { name })} className="text-muted-foreground" onClick={held.guard(() => (inUse ? setBlocked(true) : setDeleting(true)))}>
                            <Trash2Icon />
                        </Button>
                    </>
                }
            >
                {error && <span className="text-xs text-pretty text-warning">{t(error === 'out_of_funds' ? 'outOfFunds' : 'refused')}</span>}
            </PanelRow>
            <div className="px-3">
                <LimitNote shown={blocked && inUse} title={t('inUse.title')} line={t('inUse.line')} className="mb-3" />
            </div>
            <ConfirmDialog open={deleting} onOpenChange={setDeleting} title={t('removeConfirm.title', { name })} description={t('removeConfirm.line')} confirmLabel={t('removeConfirm.confirm')} onConfirm={() => onDelete(modelKey)} />
        </>
    )
}
