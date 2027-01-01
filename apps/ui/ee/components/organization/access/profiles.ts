import type { AccessProfile, WorkspaceAccessPreset, WorkspaceFeatures } from '@rerun/contracts'

import type { ConsoleAccess } from '@/ee/services/organization-access-profiles.service'

import type { ConsoleResult, ConsoleWorkspace } from '../types'

export type AccessClient = Pick<ConsoleWorkspace, 'id' | 'name' | 'iconUrl'>

// `from`: the starting point it was made on, or the profile it copies.
export type NewProfile = { name: string; features: WorkspaceFeatures; from: WorkspaceAccessPreset | 'copy' }

export type CreateProfile = (profile: NewProfile) => Promise<ConsoleResult<{ profile: AccessProfile }>>

export const clientsOf = (profile: AccessProfile, clients: AccessClient[]) => clients.filter(client => profile.workspaceIds.includes(client.id))

export function featuresOf({ profiles, custom }: ConsoleAccess, workspaceId: number): WorkspaceFeatures | undefined {
    return custom.find(own => own.workspaceId === workspaceId)?.features ?? profiles.find(profile => profile.workspaceIds.includes(workspaceId))?.settings.features
}
