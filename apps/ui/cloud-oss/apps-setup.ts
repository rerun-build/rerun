import type { AppsSetupStepDefinition } from '@rerun/contracts'

// No apps of its own for an organization in this build: no setup to follow, no guide to link to.
export function appsSetupHref(_slug: string): string | null {
    return null
}

export const APPS_SETUP_EMAIL: string | null = null

export const APPS_SETUP_STEPS: readonly AppsSetupStepDefinition[] = []
