import { RouteMessages } from '@/components/i18n/RouteMessages'
import { PUBLIC_DEMO_MARKER } from '@/lib/demo/paths'

export function PublicDemoLayout({ children }: { children: React.ReactNode }) {
    return (
        <RouteMessages route="app">
            <div {...{ [PUBLIC_DEMO_MARKER]: '' }} className="contents">
                {children}
            </div>
        </RouteMessages>
    )
}
