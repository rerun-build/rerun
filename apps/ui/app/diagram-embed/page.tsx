import type { Metadata } from 'next'

import { EmbeddedDiagram } from '@/components/brain/editor/diagram/EmbeddedDiagram'

// A diagram the mobile app shows in a web view: Mermaid does not run on its JavaScript engine. It holds
// no data of its own and needs no session: the app hands it the source it read.
export const metadata: Metadata = {
    title: 'Diagram',
    robots: { index: false, follow: false },
}

export default function DiagramEmbedPage() {
    return <EmbeddedDiagram />
}
