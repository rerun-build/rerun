'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { hubPath, mobileApi, ONEDRIVE_TOOLKIT, vaultDriveFoldersSchema, type DriveFolder, type DriveFolderHit, type VaultDriveFolders } from '@rerun/contracts'

// `null` is the top of the drive itself, which `top` names: My Drive on Google Drive, My files on OneDrive.
export type DriveFolderSource = {
    children: (parentId: string | null) => Promise<DriveFolder[]>
    search: (query: string) => Promise<DriveFolderHit[]>
    top: 'myDrive' | 'myFiles'
}

async function askDrive(itemId: string, query: { parent?: string; q?: string }): Promise<VaultDriveFolders> {
    const res = await fetch(hubPath(mobileApi.listVaultDriveFolders, { id: itemId }, query))
    if (!res.ok) throw new Error(`the Drive folders answered ${res.status}`)
    return vaultDriveFoldersSchema.parse(await res.json())
}

// The drive of a Vault entry's account, read through the hub.
export function useVaultDriveSource(itemId: string, toolkit: string | undefined): DriveFolderSource {
    return useMemo(
        () => ({
            children: async parentId => (await askDrive(itemId, parentId ? { parent: parentId } : {})).folders ?? [],
            search: async query => (await askDrive(itemId, { q: query })).hits ?? [],
            top: toolkit === ONEDRIVE_TOOLKIT ? 'myFiles' : 'myDrive',
        }),
        [itemId, toolkit],
    )
}

const ROOT = '__root__'

// A list is `undefined` while it loads, `null` once Drive failed to give it.
export function useDriveFolderChildren(source: DriveFolderSource) {
    const [byParent, setByParent] = useState<Record<string, DriveFolder[] | null | undefined>>({})
    const asked = useRef(new Set<string>())

    const load = useCallback(
        (parentId: string | null) => {
            const key = parentId ?? ROOT
            if (asked.current.has(key)) return
            asked.current.add(key)
            source.children(parentId).then(
                folders => setByParent(current => ({ ...current, [key]: folders })),
                () => {
                    asked.current.delete(key)
                    setByParent(current => ({ ...current, [key]: null }))
                },
            )
        },
        [source],
    )

    const childrenOf = (parentId: string | null) => byParent[parentId ?? ROOT]
    return { load, childrenOf }
}

const SEARCH_PAUSE_MS = 200

export function useDriveFolderSearch(source: DriveFolderSource, query: string) {
    const [hits, setHits] = useState<DriveFolderHit[] | null | undefined>(undefined)
    const trimmed = query.trim()

    useEffect(() => {
        if (!trimmed) return
        let live = true
        const timer = setTimeout(
            () =>
                source.search(trimmed).then(
                    found => live && setHits(found),
                    () => live && setHits(null),
                ),
            SEARCH_PAUSE_MS,
        )
        return () => {
            live = false
            clearTimeout(timer)
            setHits(undefined)
        }
    }, [source, trimmed])

    return trimmed ? hits : undefined
}
