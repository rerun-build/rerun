import { DRIVE_TOOLKIT, ONEDRIVE_TOOLKIT, type DriveFolder, type DriveFolderHit } from '@rerun/contracts'

import { listDriveFolders, searchDriveFolders } from './drive-folders'
import { listOneDriveFolders, searchOneDriveFolders } from './drive-folders.onedrive'
import type { DriveScopeProvider, Execute } from './drive-scope'
import { GOOGLE_DRIVE_SCOPE } from './drive-scope.googledrive'
import { ONEDRIVE_SCOPE } from './drive-scope.onedrive'

// The drives whose accounts the Vault holds to some folders, by Composio toolkit: how the hub checks a
// call, and how it reads the folders to choose from.

type DriveProvider = {
    scope: DriveScopeProvider
    list: (execute: Execute, parentId: string | null) => Promise<DriveFolder[]>
    search: (execute: Execute, query: string) => Promise<DriveFolderHit[]>
}

const DRIVE_PROVIDERS: Record<string, DriveProvider> = {
    [DRIVE_TOOLKIT]: { scope: GOOGLE_DRIVE_SCOPE, list: listDriveFolders, search: searchDriveFolders },
    [ONEDRIVE_TOOLKIT]: { scope: ONEDRIVE_SCOPE, list: listOneDriveFolders, search: searchOneDriveFolders },
}

export function driveProviderOf(toolkit: string | undefined): DriveProvider | null {
    return (toolkit && DRIVE_PROVIDERS[toolkit]) || null
}
