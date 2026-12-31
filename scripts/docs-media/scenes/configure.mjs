import { openCoworker, panelAround } from '../steps.mjs'

export default {
    page: 'agents/configure',
    watches: ['apps/ui/components/agent/AgentPanelSettings.tsx', 'apps/ui/components/agent/settings/', 'apps/ui/components/agent/AgentPanelTools.tsx', 'apps/ui/components/agent/capabilities/', 'packages/i18n/messages/en/agent.json'],
    shots: [
        {
            name: 'settings',
            open: async ({ page, base, demo }) => openCoworker(page, base, demo.coworkers.leadScout, 'settings'),
            ready: ({ page }) => page.getByText('Backup models', { exact: true }),
            frame: ({ page }) => panelAround(page, page.getByText('Backup models', { exact: true })),
        },
    ],
}
