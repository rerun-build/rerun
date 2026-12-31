import { asDesktopApp, body, dialog, visit } from '../steps.mjs'

export default {
    page: 'desktop-app',
    watches: ['apps/ui/components/account/DesktopAppPanel.tsx', 'apps/ui/components/settings/AccountSettingsPages.tsx', 'apps/ui/app/quick-ask/', 'packages/i18n/messages/en/desktopShell.json'],
    shots: [
        {
            name: 'desktop-settings',
            height: 1200,
            open: async ({ page, base }) => {
                await asDesktopApp(page)
                await visit(page, base, '/?settings=desktop_app')
            },
            ready: ({ page }) => dialog({ page }).getByText('Island sounds', { exact: true }),
            frame: dialog,
            fit: true,
        },
        {
            name: 'quick-ask',
            width: 680,
            height: 200,
            open: async ({ page, base }) => {
                await asDesktopApp(page)
                await visit(page, base, '/quick-ask')
                await page.getByRole('textbox').first().fill('Which invoices are still unpaid this month?')
            },
            ready: ({ page }) => page.locator('[data-quick-ask]'),
            frame: body,
        },
    ],
}
