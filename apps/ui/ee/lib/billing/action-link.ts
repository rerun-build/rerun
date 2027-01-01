// A link an email carries to do one billing step without signing in first: pay for a workspace
// (`checkout`), start its trial without a card (`trial`), take the three more days its last day
// offers (`more_time`), or buy Rerun credit (`credit`, the mobile app's way to the web's packs in the
// United States). It names the workspace and the person
// it was written to, and stops working after a week. Following it only opens a page; the step runs
// when that person clicks its button, so a mail scanner that fetches every link starts nothing.
//
// No 'server-only': the lifecycle emails that write these links are sent from Trigger.dev tasks.
import { createHmac, timingSafeEqual } from 'node:crypto'

const ACTION_LINK_ACTIONS = ['checkout', 'trial', 'more_time', 'credit'] as const
export type ActionLinkAction = (typeof ACTION_LINK_ACTIONS)[number]

export type ActionLink = { action: ActionLinkAction; userId: string; workspaceId: number; expiresAt: number }

export const ACTION_LINK_TTL_MS = 7 * 24 * 60 * 60_000
const ACTION_LINK_PATH = '/go'

// Marks the subscription the link of an email opens, read back by `trial_started`.
export const ACTION_LINK_SOURCE = 'action_link'

const VERSION = 1

// Derived from the secret that already signs the unsubscribe links, under its own label: a token of
// one kind can never pass for the other.
function signingKey(): Buffer {
    const secret = process.env.UNSUBSCRIBE_SECRET
    if (!secret) throw new Error('UNSUBSCRIBE_SECRET is not set')
    return createHmac('sha256', secret).update('rerun:action-link').digest()
}

function sign(payload: string): string {
    return createHmac('sha256', signingKey()).update(payload).digest('base64url')
}

export function createActionLinkToken(link: ActionLink): string {
    const payload = Buffer.from(JSON.stringify([VERSION, link.action, link.userId, link.workspaceId, link.expiresAt]), 'utf8').toString('base64url')
    return `${payload}.${sign(payload)}`
}

function isAction(value: unknown): value is ActionLinkAction {
    return typeof value === 'string' && (ACTION_LINK_ACTIONS as readonly string[]).includes(value)
}

// Null for anything but an intact, unexpired link of this version.
export function verifyActionLinkToken(token: string, now: Date = new Date()): ActionLink | null {
    const parts = token.split('.')
    if (parts.length !== 2) return null
    const [payload, signature] = parts
    const expected = Buffer.from(sign(payload))
    const given = Buffer.from(signature)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null

    let fields: unknown
    try {
        fields = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    } catch {
        return null
    }
    if (!Array.isArray(fields) || fields.length !== 5) return null
    const [version, action, userId, workspaceId, expiresAt] = fields
    if (version !== VERSION || !isAction(action) || typeof userId !== 'string' || !userId) return null
    if (!Number.isInteger(workspaceId) || workspaceId <= 0 || !Number.isInteger(expiresAt)) return null
    if (expiresAt <= now.getTime()) return null
    return { action, userId, workspaceId, expiresAt }
}

export function actionLinkUrl(appUrl: string, action: ActionLinkAction, userId: string, workspaceId: number, now: Date = new Date()): string {
    return `${appUrl}${actionLinkPath(createActionLinkToken({ action, userId, workspaceId, expiresAt: now.getTime() + ACTION_LINK_TTL_MS }))}`
}

// The page of a link. On the way back to it, after a failure or a payment page left, `em` keeps naming the
// email for the next click, without the `ref=email` that would count a second visit from it.
export function actionLinkPath(token: string, { em, error }: { em?: string; error?: string } = {}): string {
    const query = new URLSearchParams({ ...(em && { em }), ...(error && { error }) }).toString()
    return `${ACTION_LINK_PATH}/${encodeURIComponent(token)}${query && `?${query}`}`
}
