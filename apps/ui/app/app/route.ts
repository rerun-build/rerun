import { detectMobileOs } from '@rerun/contracts'

import { requestSite } from '@/lib/brand/request-site'
import { MOBILE_APP_QR_URL } from '@/lib/mobile-app'

// Opened by a phone from the QR code of an organization's apps, on its own address: the phone goes on to
// its store, anything else to the app. On Rerun's address, the landing's /app does the same for Rerun's.
export async function GET(request: Request) {
    const site = await requestSite()
    if (site.kind !== 'organization') return Response.redirect(MOBILE_APP_QR_URL, 302)
    const os = detectMobileOs(request.headers.get('user-agent') ?? '')
    const store = os ? site.brand.stores[os] : null
    return new Response(null, { status: 302, headers: { Location: store ?? '/', 'Cache-Control': 'no-store' } })
}
