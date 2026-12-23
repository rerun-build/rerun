// @vitest-environment happy-dom
import type { DriveFolderPick, DriveFolderScope, VaultEntryView } from '@rerun/contracts'
import { act, createElement, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setVaultDriveScopeAction } from '@/app/api/_actions/vault.actions'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => () => 'failed' }))
vi.mock('@/app/api/_actions/vault.actions', () => ({ setVaultDriveScopeAction: vi.fn() }))
vi.mock('./drive-folders', () => ({ useVaultDriveSource: () => ({}) }))
// The tree and the naming form are stood in for: what is checked is what reaches the hub.
const group = vi.hoisted(() => ({ scope: undefined as DriveFolderScope | undefined, change: (() => {}) as (scope: DriveFolderScope) => void }))
vi.mock('./VaultFolderScopeGroup', () => ({
    VaultFolderScopeGroup: ({ scope, onChange }: { scope: DriveFolderScope; onChange: (scope: DriveFolderScope) => void }) => {
        group.scope = scope
        group.change = onChange
        return null
    },
}))
const naming = vi.hoisted(() => ({ save: (async () => {}) as (name: string) => Promise<void> }))
vi.mock('./VaultNameAccount', () => ({
    VaultNameAccount: ({ onSave, children }: { onSave: (name: string) => Promise<void>; children: ReactNode }) => {
        naming.save = onSave
        return children
    },
}))

const { VaultEntryDriveAccess, VaultNameDriveAccount } = await import('./VaultDriveAccess')

const folder = (id: string): DriveFolderPick => ({ folderId: id, path: [{ id, name: id }] })
const [A, B, C] = ['A', 'B', 'C'].map(folder)
const entry = (driveFolders: DriveFolderScope) => ({ id: 'vlt_1', driveFolders }) as unknown as VaultEntryView

function deferred() {
    let resolve: () => void = () => {}
    const promise = new Promise<{ ok: true; result: DriveFolderScope }>(done => (resolve = () => done({ ok: true, result: null })))
    return { promise, resolve }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    vi.clearAllMocks()
    container = document.createElement('div')
    root = createRoot(container)
})

afterEach(() => act(() => root.unmount()))

describe('the folders of a Google Drive account', () => {
    it('keeps every folder ticked in a row while the saves come back one by one', async () => {
        const saves = [deferred(), deferred(), deferred()]
        vi.mocked(setVaultDriveScopeAction).mockImplementation(() => saves[vi.mocked(setVaultDriveScopeAction).mock.calls.length - 1].promise as never)
        let reloaded: DriveFolderScope = null
        const render = () => root.render(createElement(VaultEntryDriveAccess, { entry: entry(reloaded), onChanged: async () => void (reloaded = vi.mocked(setVaultDriveScopeAction).mock.calls[0][1]) }))
        await act(async () => render())

        await act(async () => group.change([A]))
        await act(async () => group.change([A, B]))
        await act(async () => saves[0].resolve())
        await act(async () => render())
        expect(group.scope).toEqual([A, B])

        await act(async () => group.change([...(group.scope ?? []), C]))
        expect(vi.mocked(setVaultDriveScopeAction).mock.calls.map(([, scope]) => scope)).toEqual([[A], [A, B], [A, B, C]])
    })

    it('lifts a limit the naming page already wrote when the whole Drive is chosen again', async () => {
        vi.mocked(setVaultDriveScopeAction).mockResolvedValue({ ok: true, result: null } as never)
        const onSave = vi.fn().mockRejectedValueOnce(new Error('name taken')).mockResolvedValue(undefined)
        await act(async () => root.render(createElement(VaultNameDriveAccount, { entry: entry(null), onSave, app: 'Google Drive', icon: null, suggestion: 'Work', reported: undefined, others: [] } as unknown as ComponentProps<typeof VaultNameDriveAccount>)))

        await act(async () => group.change([A]))
        await act(async () => naming.save('Work').catch(() => {}))
        await act(async () => group.change(null))
        await act(async () => naming.save('Work'))
        expect(vi.mocked(setVaultDriveScopeAction).mock.calls.map(([, scope]) => scope)).toEqual([[A], null])
    })
})
