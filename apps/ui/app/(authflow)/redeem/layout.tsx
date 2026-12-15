import { RouteMessages } from '@/components/i18n/RouteMessages'
import { RedeemLayout, redeemMetadata } from '@rerun/cloud/redeem'

export const metadata = redeemMetadata

export default function Layout({ children }: { children: React.ReactNode }) {
    return (
        <RouteMessages route="app">
            <RedeemLayout>{children}</RedeemLayout>
        </RouteMessages>
    )
}
