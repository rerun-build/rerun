// No 'server-only', see lib/email/client.ts: the lifecycle sweeper builds its banners from a
// Trigger.dev task.
import type { SupabaseClient } from '@supabase/supabase-js'
import { FOREMAN_AGENT_ID, isWhiteLabel, RERUN_BRAND, type Brand, type CoworkerLook } from '@rerun/contracts'
import { DEFAULT_LOCALE, localeDirection, type Locale, type TextDirection } from '@rerun/i18n'
import { SCENE_HEIGHT, SCENE_WIDTH } from '@rerun/emails'
import type { Database } from '@/app/api/database.types'
import { brandAppUrl } from '@/lib/brand/urls'
import { emailPictureUrl } from '@/lib/email/coworker-picture'
import type { AlertHead } from '@/lib/og/alert-head'
import { alertHeadStillUrl, alertHeadUrl } from '@/lib/og/alert-head-image'
import type { AlertBoard } from '@/lib/og/alert-board'
import { alertBoardUrl, boardImageUrl } from '@/lib/og/board-image'
import { bareCoworkerPortraitUrl, whiteLabelPortraitUrl } from '@/lib/og/coworker-portrait'
import { loadTeam, teamBoardScene, type TeamStatus } from '@/lib/og/team-board'
import { warmImage } from '@/lib/og/warm'

// A sweep can afford to wait for a cold capture. A request someone is waiting on (an engine
// webhook, an invitation, a Stripe event) cannot, and sends the usual banner instead: the next
// email with the same board finds it in rerun-shot's cache.
export const BANNER_WARM_BACKGROUND_MS = 25_000
export const BANNER_WARM_INLINE_MS = 6_000

/**
 * The workspace's own board, framed like the scene of an email, or undefined when it could not be
 * captured in time: the message then opens on its usual picture. Never throws, a missing banner
 * costs the message its illustration and never its delivery. A white label workspace has none: its
 * coworkers are never drawn as Rerun's buddies.
 */
export async function emailBoardBanner(supabase: SupabaseClient<Database>, workspaceId: number, status: TeamStatus, timeoutMs: number, brand: Brand = RERUN_BRAND): Promise<string | undefined> {
    if (isWhiteLabel(brand)) return undefined
    try {
        const team = await loadTeam(supabase, workspaceId, typeof status === 'string' ? [] : Object.keys(status))
        const url = boardImageUrl(teamBoardScene(team, status), { width: SCENE_WIDTH, height: SCENE_HEIGHT }, brandAppUrl(brand))
        return (await warmImage(url, timeoutMs)) ? url : undefined
    } catch (error) {
        console.error('[email] board banner failed', workspaceId, error)
        return undefined
    }
}

/** The close-up an alert email opens on, or undefined when it could not be captured in time, and in a white label workspace. Never throws. */
export async function alertBanner(board: AlertBoard | null | Promise<AlertBoard | null>, timeoutMs: number, brand: Brand = RERUN_BRAND): Promise<string | undefined> {
    if (isWhiteLabel(brand)) return undefined
    try {
        const scene = await board
        if (!scene) return undefined
        const url = alertBoardUrl(scene, brandAppUrl(brand))
        return (await warmImage(url, timeoutMs)) ? url : undefined
    } catch (error) {
        console.error('[email] alert banner failed', error)
        return undefined
    }
}

/**
 * The account or the app an alert is about, linked to the brand: what the email opens on when no close-up came back.
 * A capture that is late or fails leaves the same head, drawn without a browser when the email is opened. A white
 * label workspace gets its organization's icon instead of Rerun's, and its own address. Undefined only when nothing
 * can be signed. Never throws.
 */
export async function alertHeadBanner(head: AlertHead, { brand, workspaceId, locale }: { brand: Brand; workspaceId: number; locale: Locale }, timeoutMs: number): Promise<string | undefined> {
    try {
        const frame = { dir: localeDirection(locale), workspaceId: isWhiteLabel(brand) ? workspaceId : undefined }
        const appUrl = brandAppUrl(brand)
        const captured = alertHeadUrl(head, frame, appUrl)
        return (await warmImage(captured, timeoutMs)) ? captured : alertHeadStillUrl(head, frame, appUrl)
    } catch (error) {
        console.error('[email] alert head failed', error)
        return undefined
    }
}

/**
 * The head of one alert for each of its recipients: one capture per reading direction, shared by all of them.
 * The left-to-right one, which nearly everyone reads, starts at once, before the first email is opened.
 */
export function alertHeadBannerByLocale(head: AlertHead, { brand, workspaceId }: { brand: Brand; workspaceId: number }, timeoutMs: number): (locale: Locale) => Promise<string | undefined> {
    const byDirection = new Map<TextDirection, Promise<string | undefined>>()
    const headFor = (locale: Locale) => {
        const direction = localeDirection(locale)
        let banner = byDirection.get(direction)
        if (!banner) {
            banner = alertHeadBanner(head, { brand, workspaceId, locale }, timeoutMs)
            byDirection.set(direction, banner)
        }
        return banner
    }
    void headFor(DEFAULT_LOCALE)
    return headFor
}

/**
 * A coworker's portrait, turned towards the bubble beside it, or undefined when it could not be captured.
 * In a white label workspace, its picture or its initials. Never throws.
 */
export async function emailPortrait(coworker: { agentId: string; name: string; look: CoworkerLook | null }, locale: Locale, timeoutMs: number, brand: Brand = RERUN_BRAND): Promise<string | undefined> {
    const facing = localeDirection(locale) === 'rtl' ? 'left' : 'right'
    const origin = brandAppUrl(brand)
    const picture = coworker.agentId === FOREMAN_AGENT_ID ? brand.chiefOfStaffImageUrl : (coworker.look?.image?.url ?? null)
    const url = !isWhiteLabel(brand)
        ? bareCoworkerPortraitUrl(coworker.agentId, coworker.look, facing, origin)
        : picture
          ? emailPictureUrl(picture, origin)
          : whiteLabelPortraitUrl({ imageUrl: null, name: coworker.name, color: brand.color }, origin, facing)
    return (await warmImage(url, timeoutMs)) ? url : undefined
}
