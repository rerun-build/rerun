import type { WhiteLabelAppsPack } from './white-label-pricing.js'

// An agency's own apps under its brand (RER-1254): one per platform of the pack it pays for.
export const APP_PLATFORMS = ['ios', 'android', 'mac', 'windows', 'linux'] as const
export type AppPlatform = (typeof APP_PLATFORMS)[number]

export const MOBILE_APP_PLATFORMS: readonly AppPlatform[] = ['ios', 'android']

export const PACK_PLATFORMS: Record<WhiteLabelAppsPack, readonly AppPlatform[]> = { mobile: ['ios', 'android'], desktop: ['mac', 'windows', 'linux'], pack: APP_PLATFORMS }

export const ORGANIZATION_APP_STATUSES = ['preparing', 'review', 'live'] as const
export type OrganizationAppStatus = (typeof ORGANIZATION_APP_STATUSES)[number]

// The setup of the apps, step by step. Who moves a step forward: the agency, or Rerun's team once the
// agency did its part.
export const APPS_SETUP_STEP_IDS = ['duns', 'icon', 'apple', 'holder', 'google', 'invite', 'azure', 'build', 'test', 'submit'] as const
export type AppsSetupStepId = (typeof APPS_SETUP_STEP_IDS)[number]
export type SetupOwner = 'you' | 'us'

// One step as the guide describes it: the platforms it serves, and the page of the guide that explains
// it (null when there is nothing to read).
export type AppsSetupStepDefinition = { id: AppsSetupStepId; owner: SetupOwner; platforms: readonly AppPlatform[]; guide: string | null }

export function stepsOfPack<T extends { platforms: readonly AppPlatform[] }>(steps: readonly T[], pack: WhiteLabelAppsPack): T[] {
    const platforms = PACK_PLATFORMS[pack]
    return steps.filter(step => step.platforms.some(platform => platforms.includes(platform)))
}
