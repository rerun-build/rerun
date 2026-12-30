import { asDesktopApp, dialog, openWorkspaceMenu, visit } from '../steps.mjs'

// This computer, linked to the demo workspace: the page only counts a link to the workspace it shows.
const studioMac = ({ base, demo }) => ({
    links: [{ computerId: '5c2e8f14-7a3b-4d6e-9f01-2b3c4d5e6f70', name: 'Studio Mac', handle: 'studio-mac', workspaceId: demo.workspaceId, workspaceName: 'Acme Studio', hubOrigin: new URL(base).origin, linkedAt: '2026-11-09T09:30:00.000Z', status: 'online' }],
    screen: { enabled: true, permissions: { screenRecording: true, accessibility: true }, session: null },
    admin: { enabled: false, passwordSaved: false },
    macApps: ['reminders', 'notes', 'messages', 'mail', 'contacts', 'calendar'].map((app) => ({ app, enabled: app === 'reminders', granted: app === 'reminders' ? { reminders: true } : {} })),
})

const openComputers = async ({ page, base }) => {
    await openWorkspaceMenu(page, base)
    await page.getByRole('menuitem', { name: 'Computers', exact: true }).click()
}

export default {
    page: 'computers',
    watches: ['apps/ui/components/computers/', 'apps/ui/components/settings/SettingsHost.tsx', 'packages/i18n/messages/en/computers.json'],
    shots: [
        {
            name: 'computers-list',
            open: openComputers,
            ready: ({ page }) => dialog({ page }).getByText('Studio Mac', { exact: true }),
            frame: dialog,
            fit: true,
        },
        {
            name: 'computer-detail',
            open: async (ctx) => {
                await openComputers(ctx)
                await dialog(ctx).getByText('Studio Mac', { exact: true }).click()
            },
            ready: ({ page }) => dialog({ page }).getByText('Ask, then remember', { exact: true }),
            frame: dialog,
            fit: true,
        },
        {
            name: 'this-computer',
            height: 1200,
            open: async ({ page, base, demo }) => {
                await asDesktopApp(page, { remote: studioMac({ base, demo }) })
                await visit(page, base, '/?settings=this_computer')
            },
            ready: ({ page }) => dialog({ page }).getByText('Mac apps', { exact: true }),
            frame: dialog,
            fit: true,
        },
    ],
}
