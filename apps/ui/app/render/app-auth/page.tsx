import type { Metadata } from 'next'

import { AppAuthBoard } from '@/components/auth/AppAuthBoard'
import { getBrand } from '@/lib/brand/server'

// The backdrop of the iOS app's sign-in, which the app loads in a WebView above its sheet. Outside auth
// like all of /render: the screen that shows it is precisely the one where there is no session.
export async function generateMetadata(): Promise<Metadata> {
    return { title: (await getBrand()).name, robots: { index: false, follow: false } }
}

type Search = { theme?: string | string[] }

export default async function AppAuthBoardPage({ searchParams }: { searchParams: Promise<Search> }) {
    const { theme } = await searchParams
    const scheme = theme === 'light' ? 'light' : 'dark'

    return (
        <main className={`${scheme} fixed inset-0 overflow-hidden bg-background`}>
            <style>{'nextjs-portal{display:none}'}</style>
            <AppAuthBoard />
        </main>
    )
}
