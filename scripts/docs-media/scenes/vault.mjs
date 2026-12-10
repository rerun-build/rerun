import { dialog, openWorkspaceMenu } from '../steps.mjs'


const invoiceChaserSwitch = ({ page }) =>
    dialog({ page }).getByText('Invoice Chaser', { exact: true }).locator('xpath=ancestor::*[.//button[@role="switch"]][1]').getByRole('switch')

// The side column lists each account on two lines, its name then its app and who holds it.
const gmailInColumn = ({ page }) => dialog({ page }).getByRole('navigation').getByRole('button', { name: /Gmail/ }).first()

const openVault = async ({ page, base }) => {
    await openWorkspaceMenu(page, base)
    await page.getByRole('menuitem', { name: 'Vault', exact: true }).click()
}

export default {
    page: 'vault',
    watches: ['apps/ui/components/vault/', 'packages/i18n/messages/en/vault.json'],
    shots: [
        {
            name: 'vault-list',
            open: openVault,
            ready: gmailInColumn,
            frame: dialog,
            fit: true,
        },
    ],
    loops: [
        {
            name: 'vault-share-entry',
            // The light pass leaves Invoice Chaser switched on: the dark pass starts from off again.
            open: async (ctx) => {
                await openVault(ctx)
                await gmailInColumn(ctx).click()
                const toggle = invoiceChaserSwitch(ctx)
                await toggle.waitFor()
                if ((await toggle.getAttribute('aria-checked')) === 'true') {
                    await toggle.click()
                    await ctx.page.waitForTimeout(1500)
                }
            },
            ready: ({ page }) => dialog({ page }).getByText('Invoice Chaser', { exact: true }),
            frame: dialog,
            fit: true,
            play: async (ctx) => {
                await ctx.page.waitForTimeout(700)
                await invoiceChaserSwitch(ctx).click()
                await ctx.page.waitForTimeout(1200)
            },
        },
    ],
}
