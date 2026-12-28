import { storedChoice } from '@/lib/stored-choice'

// Where a link a coworker wrote opens: the phone's own browser, where the person is signed in to their
// services, or Rerun's browser, which keeps them in the app.
export type LinkTarget = 'browser' | 'app'

export function parseLinkTarget(stored: string | null): LinkTarget {
    return stored === 'app' ? 'app' : 'browser'
}

// Read once from the device, on the first link opened or the first look at the Preferences.
const linkTarget = storedChoice('rerun.link-target', parseLinkTarget)

export const loadLinkTarget = linkTarget.load
export const useLinkTarget = linkTarget.useChoice
