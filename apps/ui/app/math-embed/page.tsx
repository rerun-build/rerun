import type { Metadata } from 'next'

import { EmbeddedMath } from '@/components/chat/EmbeddedMath'

// A formula the mobile app shows in a web view: KaTeX does not run on its JavaScript engine. It holds
// no data of its own and needs no session: the app hands it the source it read.
export const metadata: Metadata = {
    title: 'Formula',
    robots: { index: false, follow: false },
}

export default function MathEmbedPage() {
    return <EmbeddedMath />
}
