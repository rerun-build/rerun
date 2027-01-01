import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('organization.join')
    return { title: t('metaTitle') }
}

export default function TeamInviteLayout({ children }: { children: ReactNode }) {
    return (
        <div className="flex min-h-screen w-full items-center justify-center bg-background px-6 py-12 text-foreground">
            <div className="w-full max-w-lg">{children}</div>
        </div>
    )
}
