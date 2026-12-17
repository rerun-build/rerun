import { homedir } from 'node:os'

import type { DesktopAiPlans } from '@rerun/contracts'

import { resolveLoginEnv } from '../worker/login-env'
import { detectAiPlans, keychainItemExists, pathExists } from './ai-plans-detect'

// The login shell, read once a run: it runs the person's rc files, which may take seconds.
let loginEnv: Promise<NodeJS.ProcessEnv> | undefined

// The `aiPlans` capability's handler: the AI subscriptions signed in on this computer. The login
// shell is asked for its PATH (an app opened from the Dock gets a bare one), the rest is file and
// keychain presence, read again at every call since a CLI may sign in meanwhile. Nothing is kept.
export async function aiPlans(): Promise<DesktopAiPlans> {
    loginEnv ??= resolveLoginEnv()
    return detectAiPlans({
        home: homedir(),
        env: await loginEnv,
        platform: process.platform,
        exists: pathExists,
        hasKeychainItem: keychainItemExists(),
    })
}
