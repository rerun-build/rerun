'use client'

import { useRef, useState, type ComponentProps } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import type { DriveFolderScope, VaultEntryView } from '@rerun/contracts'

import { setVaultDriveScopeAction } from '@/app/api/_actions/vault.actions'
import { useErrorText } from '@/hooks/useErrorText'

import { useVaultDriveSource } from './drive-folders'
import { VaultFolderScopeGroup } from './VaultFolderScopeGroup'
import { VaultNameAccount } from './VaultNameAccount'

// "Some folders" with none ticked yet reaches nothing: it is never saved.
const savable = (scope: DriveFolderScope) => scope === null || scope.length > 0

// The page that names a Google Drive account just after its sign-in, with the folders it reaches under
// its name: both are saved by its one button.
export function VaultNameDriveAccount({ entry, onSave, ...naming }: ComponentProps<typeof VaultNameAccount> & { entry: VaultEntryView }) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const source = useVaultDriveSource(entry.id, entry.composio?.toolkit)
    const [scope, setScope] = useState<DriveFolderScope>(entry.driveFolders ?? null)
    // What the hub holds: a save whose naming then failed already wrote it.
    const written = useRef<DriveFolderScope>(entry.driveFolders ?? null)

    const save = async (name: string) => {
        if (scope !== written.current) {
            const res = await setVaultDriveScopeAction(entry.id, scope)
            if (!res.ok) {
                toast.error(errorText(res, t('errors.changeFailed')))
                return
            }
            written.current = scope
        }
        await onSave(name)
    }

    return (
        <VaultNameAccount {...naming} onSave={save} blockedReason={savable(scope) ? undefined : t('folderScope.pickOne')}>
            <VaultFolderScopeGroup scope={scope} source={source} onChange={setScope} />
        </VaultNameAccount>
    )
}

// The same choice on the account's page, saved as soon as it can be. The choice on screen stays the
// person's until the last of their saves is back: the reload after an earlier one would undo a later tick.
export function VaultEntryDriveAccess({ entry, changeReason, onChanged }: { entry: VaultEntryView; changeReason?: string; onChanged: () => Promise<void> }) {
    const t = useTranslations('vault')
    const errorText = useErrorText()
    const source = useVaultDriveSource(entry.id, entry.composio?.toolkit)
    const [draft, setDraft] = useState<{ scope: DriveFolderScope } | null>(null)
    const saving = useRef(0)
    if (entry.driveFolders === undefined) return null
    const scope = draft ? draft.scope : entry.driveFolders

    const change = async (next: DriveFolderScope) => {
        setDraft({ scope: next })
        if (!savable(next)) return
        saving.current += 1
        try {
            const res = await setVaultDriveScopeAction(entry.id, next)
            if (res.ok) await onChanged()
            else toast.error(errorText(res, t('errors.changeFailed')))
        } finally {
            saving.current -= 1
        }
        if (saving.current === 0) setDraft(current => (current && !savable(current.scope) ? current : null))
    }

    return <VaultFolderScopeGroup scope={scope} source={source} onChange={next => void change(next)} disabledReason={changeReason} />
}
