'use client'

import { FULL_ACCESS, type WorkspaceFeature, type WorkspaceFeatures } from '@rerun/contracts'
import { createContext, useContext } from 'react'

// Outside its provider (a test, a page with no workspace), every feature is open.
export const WorkspaceFeaturesContext = createContext<WorkspaceFeatures>(FULL_ACCESS)

export function useWorkspaceFeatures(): WorkspaceFeatures {
    return useContext(WorkspaceFeaturesContext)
}

export function useWorkspaceFeature(feature: WorkspaceFeature): boolean {
    return useWorkspaceFeatures()[feature]
}

// Whether the organization that runs the workspace pays its models with a key of its own.
export const ModelsOnOrganizationKeyContext = createContext(false)

export function useModelsOnOrganizationKey(): boolean {
    return useContext(ModelsOnOrganizationKeyContext)
}
