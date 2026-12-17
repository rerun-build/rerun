import { execFile } from 'node:child_process'
import { access } from 'node:fs/promises'
import { join } from 'node:path'

import type { DesktopAiPlan, DesktopAiPlanProvider, DesktopAiPlans } from '@rerun/contracts'

import { findOnPath } from '../worker/facts'

// Finds which AI subscriptions are signed in on this computer, by their official CLI, so the app can
// offer to connect one. It reads only that a marker exists (a file, a keychain item), never a token's
// value: `signedIn` is presence, nothing is opened or sent. Connecting still goes through the
// provider's own sign-in. Everything the function touches is injected, so it is pure and testable.

export type AiPlansEnv = {
    home: string
    env: NodeJS.ProcessEnv
    platform: NodeJS.Platform
    // Resolves to true when the path exists.
    exists: (path: string) => Promise<boolean>
    // Resolves to true when a login keychain item with this service name exists (macOS only). It must
    // never return the secret, so the caller runs `security find-generic-password -s <service>` without
    // `-w`: the item is found or not, its password is not read.
    hasKeychainItem: (service: string) => Promise<boolean>
}

type PlanProbe = {
    provider: DesktopAiPlanProvider
    // The CLI as it is called on the PATH, to tell "installed" from "signed in".
    binary: string
    // True when a sign-in marker is present. Presence only.
    signedIn: (dirs: AiPlansEnv) => Promise<boolean>
}

const PROBES: PlanProbe[] = [
    {
        provider: 'claude',
        binary: 'claude',
        // Claude Code keeps its OAuth credentials in the login keychain on macOS, and in a file elsewhere.
        signedIn: async ({ home, platform, exists, hasKeychainItem }) =>
            platform === 'darwin' ? hasKeychainItem('Claude Code-credentials') : exists(join(home, '.claude', '.credentials.json')),
    },
    {
        provider: 'codex',
        binary: 'codex',
        signedIn: ({ home, exists }) => exists(join(home, '.codex', 'auth.json')),
    },
]

export async function detectAiPlans(dirs: AiPlansEnv): Promise<DesktopAiPlans> {
    return Promise.all(
        PROBES.map(async (probe): Promise<DesktopAiPlan> => {
            const [installed, signedIn] = await Promise.all([findOnPath(probe.binary, dirs.env, dirs.platform), probe.signedIn(dirs)])
            return { provider: probe.provider, installed, signedIn }
        }),
    )
}

export async function pathExists(path: string): Promise<boolean> {
    try {
        await access(path)
        return true
    } catch {
        return false
    }
}

// `security find-generic-password -s <service>` without `-w`: exit 0 when the item exists, and it
// prints no password. Anything but macOS has no such store, so there is nothing to find.
export function keychainItemExists(platform: NodeJS.Platform = process.platform): (service: string) => Promise<boolean> {
    if (platform !== 'darwin') return () => Promise.resolve(false)
    return service =>
        new Promise(resolve => {
            execFile('/usr/bin/security', ['find-generic-password', '-s', service], { timeout: 4_000, windowsHide: true }, err => resolve(!err))
        })
}
