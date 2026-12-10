import { normalizeNotificationPrefs, type EmailCategory, type NotificationPrefs } from '@rerun/contracts'

export {
    COWORKER_MODES,
    DEFAULT_COWORKER_RULE,
    DEFAULT_NOTIFICATION_PREFS,
    EMAIL_CATEGORIES,
    NOTIFICATION_SCOPES,
    coworkerRuleOf,
    hasOwnRule,
    isScheduledSource,
    mergeNotificationPrefs,
    normalizeNotificationPrefs,
    notificationPrefsPatchSchema,
    resetRule,
    taskKey,
    taskNotifies,
    taskRuleOf,
    type CoworkerMode,
    type CoworkerRule,
    type EmailCategory,
    type NotificationPrefs,
    type NotificationPrefsPatch,
    type NotificationScope,
} from '@rerun/contracts'

// The settings that apply in one workspace: the member's own there once they changed one, the account's
// until then. The account emails (billing, product) are the account's in every workspace.
export function prefsInWorkspace(account: unknown, member: unknown): NotificationPrefs {
    const prefs = normalizeNotificationPrefs(member ?? account)
    return member == null ? prefs : { ...prefs, categories: normalizeNotificationPrefs(account).categories }
}

export function wantsCategoryEmail(prefs: unknown, category: EmailCategory): boolean {
    return normalizeNotificationPrefs(prefs).categories[category]
}

// What the unsubscribe page edits: the run email switch and the account categories.
export type EmailPrefs = { email: boolean; categories: Record<EmailCategory, boolean> }
