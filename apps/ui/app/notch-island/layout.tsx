import { RouteMessages } from '@/components/i18n/RouteMessages'
import { PageAttentionWatcher } from '@/components/layout/PageAttentionWatcher'

export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <RouteMessages route="app">
            {children}
            <PageAttentionWatcher floating />
        </RouteMessages>
    )
}
