'use client'

import { hasChiefOfStaff } from '@rerun/contracts'

import { useBrand } from '@/components/brand/BrandProvider'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'

// Whether the workspace has a Chief of Staff at all: Rerun's always do, an organization's once it gave
// one. Known from the first paint, so nothing of the Chief flashes in before it is read.
export function useHasChiefOfStaff(): boolean {
    return hasChiefOfStaff(useBrand(), useWorkspaceFeatures())
}
