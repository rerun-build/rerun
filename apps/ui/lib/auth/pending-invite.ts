export const PENDING_INVITE_COOKIE = 'pending_invite'

// On an invitation's page: the browser was chosen over the app on a phone, and the invitation is
// accepted there, as on a computer.
export const IN_BROWSER_PARAM = 'web'

export function writePendingInviteCookie(value: string): void {
    document.cookie = `${PENDING_INVITE_COOKIE}=${value}; path=/; max-age=1800; samesite=lax`
}
