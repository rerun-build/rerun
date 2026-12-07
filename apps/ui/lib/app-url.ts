import { site } from '@/lib/site'

// The public address of the app, as configured. An empty variable counts as unset and a trailing slash is
// dropped, so an email link, a webhook and a Slack manifest all start with the same origin. Read at call
// time for the callers that run outside a request (jobs, webhooks), which tests point elsewhere.
export function appUrl(): string {
    return (process.env.NEXT_PUBLIC_APP_URL || site.url).replace(/\/+$/, '')
}

export const APP_URL = appUrl()

// The board reads it once hydrated and opens the conversation the notification is about.
export function notificationUrl(notificationId: string, appUrl: string = APP_URL): string {
    return `${appUrl}/?notification=${encodeURIComponent(notificationId)}`
}
