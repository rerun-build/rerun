import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { SignInWindow } from '@/components/services/sign-in-window/SignInWindow'
import { readSignInSearch } from '@/lib/oauth/sign-in-window'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
    const { service, settled } = readSignInSearch(await searchParams)
    const t = await getTranslations('services.signInPopup')
    const title = settled === 'connected' ? t('connectedUnnamed') : settled === 'failed' ? t('failedUnnamed') : service ? t('title', { name: service.name }) : t('opening')
    return { title: { absolute: title }, robots: { index: false, follow: false } }
}

// What the window an app is connected in shows before the provider's page, and after it.
export default async function AppSignInPage({ searchParams }: Props) {
    return <SignInWindow {...readSignInSearch(await searchParams)} />
}
