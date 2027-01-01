import type { Metadata } from 'next'
import { RouteMessages } from '@/components/i18n/RouteMessages'
import { getTranslations } from 'next-intl/server'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('auth.teamsConnect')
    return { title: t('metaTitle'), robots: { index: false } }
}

export default function TeamsConnectLayout({ children }: { children: React.ReactNode }) {
    return (
        <RouteMessages route="teamsConnect">
            <main className="flex min-h-dvh w-full items-center justify-center bg-background px-6 py-12 text-foreground">
                <div className="w-full max-w-md">{children}</div>
            </main>
        </RouteMessages>
    )
}
