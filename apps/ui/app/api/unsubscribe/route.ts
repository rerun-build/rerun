import { NextResponse } from 'next/server'
import { verifyUnsubscribeToken } from '@/lib/email/unsubscribeToken'
import { EMAIL_CATEGORIES, type EmailCategory } from '@/lib/notifications/prefs'
import { patchNotificationPrefsEverywhere } from '@/app/api/_services/notification-prefs.service'
import { stopAlertEmails } from '@/app/api/_services/run-alert-settings.service'
import { createServiceRoleClient } from '@/supabase/serviceRole'

function isCategory(value: string | null): value is EmailCategory {
    return value !== null && (EMAIL_CATEGORIES as readonly string[]).includes(value)
}

// One-click unsubscribe endpoint for the RFC 8058 `List-Unsubscribe-Post` header. A token scoped to
// `runs` turns off the agent notification emails, which is what the link at the bottom of a run
// email promises; one scoped to `alerts` takes the email off every alert the person set; an unscoped
// one turns off the given account category, or all of them.
export async function POST(request: Request): Promise<NextResponse> {
    const url = new URL(request.url)
    const token = url.searchParams.get('token')
    if (!token) return NextResponse.json({ ok: false }, { status: 400 })

    const target = verifyUnsubscribeToken(token)
    if (!target) return NextResponse.json({ ok: false }, { status: 400 })

    const categoryParam = url.searchParams.get('category')
    const categories: EmailCategory[] = isCategory(categoryParam) ? [categoryParam] : [...EMAIL_CATEGORIES]

    if (target.scope === 'alerts') {
        const stopped = await stopAlertEmails(createServiceRoleClient(), target.userId).then(
            () => true,
            () => false
        )
        return NextResponse.json({ ok: stopped }, { status: stopped ? 200 : 500 })
    }
    const patch = target.scope === 'runs' ? { email: false } : { categories: Object.fromEntries(categories.map(category => [category, false])) }
    const saved = await patchNotificationPrefsEverywhere(target.userId, patch).then(
        () => true,
        () => false
    )
    if (!saved) return NextResponse.json({ ok: false }, { status: 500 })

    return NextResponse.json({ ok: true })
}
