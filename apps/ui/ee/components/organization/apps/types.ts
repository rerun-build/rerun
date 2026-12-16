import type { AppPlatform, AppsSetupStepId, OrganizationAppStatus, SetupOwner, WhiteLabelAppsPack } from '@rerun/contracts'

export type AppsPack = WhiteLabelAppsPack

// A step of the setup as the console shows it: done or not, and the page of the guide to read.
export type AppsSetupStep = { id: AppsSetupStepId; owner: SetupOwner; platforms: readonly AppPlatform[]; doneAt: string | null; guideUrl: string | null }

export type OrganizationApp = { platform: AppPlatform; status: OrganizationAppStatus; version: string | null; url: string | null }

export type AppsUsage = { installs: number; active7d: number }

// `manual`: billed by hand, the agency asks and Rerun's team turns the pack on. `endsAt`: cancelled, the
// day it stops instead of `renewsAt`. `setupEmail`: the account the agency invites into its stores.
export type AppsState = { kind: 'offer'; manual: boolean } | { kind: 'owned'; pack: AppsPack; renewsAt: string | null; endsAt: string | null; steps: AppsSetupStep[]; apps: OrganizationApp[]; usage: AppsUsage; setupEmail: string | null }

export const APPS_PAGE_WIDTH = 'max-w-6xl'

export function isDone(step: AppsSetupStep): boolean {
    return step.doneAt !== null
}
