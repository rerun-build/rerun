import { NextResponse, type NextRequest } from 'next/server'
import { getTranslations } from 'next-intl/server'

import { REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE } from '@/ee/lib/billing/referral'
import { codeOwner, referrerOfCode } from '@/ee/services/referral-attach.service'
import { referralCardSigned } from '@/lib/account/year-card'
import { publicUrl } from '@/lib/auth/public-url'
import { workspaceAppUrl, workspaceBrand } from '@/lib/brand/workspace'
import { escapeHtml } from '@/lib/escape-html'
import { routes } from '@/lib/routes'
import { isPreviewAgent } from '@/lib/triggers/passive-visit'
import { BILLING_ENABLED } from '@rerun/cloud/billing'

export const dynamic = 'force-dynamic'

// A friend's referral link: the code waits in a cookie until the account is born, and the sign-in
// names who invited them. An unknown code is a plain visit to the app. A link preview (X, LinkedIn,
// a chat) gets a page of its own instead, whose picture is the card of the year of who shares it when
// the card itself shared the link (`?c=`), the app's own card otherwise.
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }): Promise<Response> {
    if (!BILLING_ENABLED) return new Response(null, { status: 404 })

    const code = (await params).code.toLowerCase()
    const owner = await codeOwner(code)
    if (!owner) return NextResponse.redirect(publicUrl(request, routes.home))

    const signIn = publicUrl(request, routes.auth)
    const card = request.nextUrl.searchParams.get('c')
    const response = isPreviewAgent(request.headers.get('user-agent'))
        ? await previewPage(code, owner.workspace_id, signIn, referralCardSigned(code, card) ? card : null)
        : NextResponse.redirect(signIn)
    response.cookies.set(REFERRAL_COOKIE, code, { httpOnly: true, sameSite: 'lax', secure: signIn.startsWith('https:'), maxAge: REFERRAL_COOKIE_MAX_AGE, path: '/' })
    return response
}

// A phone taken for a robot lands here too: the page links on to the sign-in, the code already kept.
async function previewPage(code: string, workspaceId: number, signIn: string, card: string | null): Promise<NextResponse> {
    const [t, brand, origin, referrer] = await Promise.all([getTranslations('billing.referralPreview'), workspaceBrand(workspaceId), workspaceAppUrl(workspaceId), referrerOfCode(code)])
    const title = escapeHtml(referrer?.firstName ? t('titleNamed', { name: referrer.firstName, brand: brand.name }) : t('title', { brand: brand.name }))
    const description = escapeHtml(t('description', { brand: brand.name }))
    const url = escapeHtml(`${origin}/i/${code}`)
    const image = escapeHtml(`${origin}/og/referral/${code}${card ? `?c=${encodeURIComponent(card)}` : ''}`)
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><meta name="description" content="${description}"><meta name="robots" content="noindex"><meta property="og:type" content="website"><meta property="og:site_name" content="${escapeHtml(brand.name)}"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${url}"><meta property="og:image" content="${image}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${image}"></head><body><a href="${escapeHtml(signIn)}">${title}</a></body></html>`
    return new NextResponse(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, max-age=3600' } })
}
