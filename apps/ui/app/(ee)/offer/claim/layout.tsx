import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations('auth.offer')
    return { title: t('metaTitle'), description: t('metaDescription') }
}

export default function OfferClaimLayout({ children }: { children: React.ReactNode }) {
    return <div className="h-dvh w-full">{children}</div>
}
