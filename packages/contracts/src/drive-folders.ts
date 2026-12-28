import { z } from 'zod'

// A Google Drive (RER-1616) or OneDrive (RER-1800) account of the Vault held to some folders: its
// coworkers read, write and search only in them and under them. The hub enforces it; the web and the
// phone choose it.

export const DRIVE_TOOLKIT = 'googledrive'
export const ONEDRIVE_TOOLKIT = 'one_drive'

export function isFolderScopedToolkit(toolkit: string | undefined): boolean {
    return toolkit === DRIVE_TOOLKIT || toolkit === ONEDRIVE_TOOLKIT
}

// A folder's id: letters, digits, `-`, `_`, and the `!` of a personal OneDrive (`D4648F06C91D9D3D!54927`).
// Anything else never reaches a query.
const DRIVE_FOLDER_ID_RE = /^[A-Za-z0-9_!-]{1,200}$/

const DRIVE_SCOPE_MAX_FOLDERS = 50

const driveFolderSchema = z.object({ id: z.string(), name: z.string(), hasChildren: z.boolean() })
export type DriveFolder = z.infer<typeof driveFolderSchema>

const driveFolderStepSchema = z.object({ id: z.string().regex(DRIVE_FOLDER_ID_RE), name: z.string().max(500) })

// From the first folder under My Drive down to the folder itself. A folder shared with the account
// whose parents it cannot read starts at itself.
const driveFolderPathSchema = z.array(driveFolderStepSchema).min(1).max(50)
export type DriveFolderPath = z.infer<typeof driveFolderPathSchema>

// `inMyDrive` is false for a folder shared with the account or in a shared drive.
const driveFolderHitSchema = z.object({ folder: driveFolderSchema, path: driveFolderPathSchema, inMyDrive: z.boolean() })
export type DriveFolderHit = z.infer<typeof driveFolderHitSchema>

export const driveFolderPickSchema = z.object({ folderId: z.string().regex(DRIVE_FOLDER_ID_RE), path: driveFolderPathSchema })
export type DriveFolderPick = z.infer<typeof driveFolderPickSchema>

export type DriveFolderPicks = DriveFolderPick[]

// The folders a Drive account is held to, each with what is under it; null for the whole Drive. An
// empty list reaches nothing: it is never stored, the folders are still to be chosen.
export const driveFolderScopeSchema = z.array(driveFolderPickSchema).min(1).max(DRIVE_SCOPE_MAX_FOLDERS).nullable()
export type DriveFolderScope = DriveFolderPicks | null

export const setVaultDriveScopeInputSchema = z.object({ folders: driveFolderScopeSchema })

// `parent` lists the folders under one (none: My Drive), `q` looks for folders by name.
export const vaultDriveFoldersQuerySchema = z.object({ parent: z.string().regex(DRIVE_FOLDER_ID_RE).optional(), q: z.string().trim().min(1).max(100).optional() })

export const vaultDriveFoldersSchema = z.object({ folders: z.array(driveFolderSchema).optional(), hits: z.array(driveFolderHitSchema).optional() })
export type VaultDriveFolders = z.infer<typeof vaultDriveFoldersSchema>

// A folder under one already chosen is reached through it.
export function coveringPick(picks: DriveFolderPicks, path: DriveFolderPath): DriveFolderPick | undefined {
    return picks.find(pick => path.slice(0, -1).some(step => step.id === pick.folderId))
}

// A folder that is not chosen itself, with a chosen one somewhere under it.
export function holdsChosen(picks: DriveFolderPicks, path: DriveFolderPath): boolean {
    const id = path.at(-1)?.id
    return picks.some(pick => pick.folderId !== id && pick.path.some(step => step.id === id))
}

// Choosing a folder drops the chosen ones under it, which it now covers.
export function withFolder(picks: DriveFolderPicks, pick: DriveFolderPick): DriveFolderPicks {
    if (picks.some(chosen => chosen.folderId === pick.folderId) || coveringPick(picks, pick.path)) return picks
    return [...picks.filter(chosen => !chosen.path.some(step => step.id === pick.folderId)), pick]
}

export function withoutFolder(picks: DriveFolderPicks, folderId: string): DriveFolderPicks {
    return picks.filter(pick => pick.folderId !== folderId)
}

// Where a folder found by name sits: under My Drive, or under the folders the account can read above it.
export function hitLocation(hit: DriveFolderHit, myDrive: string): string | undefined {
    const above = hit.path.slice(0, -1).map(step => step.name)
    if (hit.inMyDrive) return [myDrive, ...above].join(' / ')
    return above.length > 0 ? above.join(' / ') : undefined
}
