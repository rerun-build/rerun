import { APP_URL } from '@/lib/app-url'

export const routes = {
    home: '/',
    auth: '/auth',
    authCallback: '/auth/callback',
    authCodeError: '/auth/auth-code-error',
    helpCenter: '/help',
    changelog: '/changelog',
    app: APP_URL,
} as const
