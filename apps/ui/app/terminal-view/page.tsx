import type { Metadata } from 'next'

import { EmbeddedTerminal } from '@/components/computers/terminal/EmbeddedTerminal'

// A terminal the mobile app shows in a web view. It holds no data of its own and needs no session: the
// app gets each socket with its own.
export const metadata: Metadata = {
    title: 'Terminal',
    robots: { index: false, follow: false },
}

type Search = { theme?: string | string[] }

export default async function TerminalViewPage({ searchParams }: { searchParams: Promise<Search> }) {
    const { theme } = await searchParams
    return <EmbeddedTerminal theme={theme === 'light' ? 'light' : 'dark'} />
}
