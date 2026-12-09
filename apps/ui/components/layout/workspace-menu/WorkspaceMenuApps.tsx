'use client'

import { AppsMenuSection } from '@rerun/cloud/apps.client'
import type { AppSlug } from '@rerun/cloud/apps'

// Every paid app offered to the workspace, account or not: before the first one, its dialog presents the
// app and connects it.
export function WorkspaceMenuApps({ apps, onOpen }: { apps: AppSlug[]; onOpen: (slug: AppSlug) => void }) {
    return apps.length > 0 ? <AppsMenuSection apps={apps} onOpen={onOpen} /> : null
}
