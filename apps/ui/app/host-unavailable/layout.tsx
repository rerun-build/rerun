import { RouteMessages } from '@/components/i18n/RouteMessages'

export default function Layout({ children }: { children: React.ReactNode }) {
    return <RouteMessages route="hostUnavailable">{children}</RouteMessages>
}
