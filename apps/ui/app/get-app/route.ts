import { MOBILE_APP_QR_URL } from '@/lib/mobile-app'

// The button of the WhatsApp that offers the mobile app can only point at the app's own domain: a
// tap lands here, and goes on to the landing's redirect, which picks the store of the phone.
export function GET() {
    return Response.redirect(MOBILE_APP_QR_URL, 302)
}
