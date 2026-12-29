'use client'

import { testVaultEntryAction } from '@/app/api/_actions/vault.actions'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Dialog } from '@/components/ui/dialog'
import { RefusalError } from '@/hooks/useErrorText'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useVault } from './useVault'
import { VaultPanel } from './VaultPanel'

async function testEntry(id: string) {
    const res = await testVaultEntryAction(id)
    if (!res.ok) throw new RefusalError(res)
    return res.result
}

// The accounts and keys the workspace's coworkers share. Like the AI providers, they belong to the
// workspace and its one machine, never to a Box.
export function VaultDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { listing, paid, catalog, error, reload, loadCatalog } = useVault(open)
    // An entry the Chief of Staff opened the Vault on: the panel starts over on it.
    const entryId = useWorkspaceSettingsStore(state => state.focus?.entryId)
    const appSlug = useWorkspaceSettingsStore(state => state.focus?.appSlug)

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* The dialog hears Escape on the document before the field renaming an entry does: there,
                it cancels the rename and leaves the Vault open. */}
            <PanelDialogContent className="sm:max-w-4xl" onEscapeKeyDown={event => event.target instanceof HTMLElement && event.target.closest('[data-vault-entry-name]') && event.preventDefault()}>
                <VaultPanel key={entryId ?? (appSlug ? `app:${appSlug}` : 'list')} initialEntryId={entryId} initialAppSlug={appSlug} listing={listing} paid={paid} error={error} onChanged={reload} lastCatalog={catalog} loadCatalog={loadCatalog} testEntry={testEntry} />
            </PanelDialogContent>
        </Dialog>
    )
}
