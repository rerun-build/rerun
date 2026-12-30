'use client'

import { Markdown } from '@rerun/ui/markdown'
import { VIEWER_DOCUMENT_READY } from '@/lib/published/marker'
import { DOCUMENT_CLASS } from './document-class'

export function ViewerDocument({ content }: { content: string }) {
    return (
        <div {...{ [VIEWER_DOCUMENT_READY]: '' }}>
            <Markdown content={content} className={DOCUMENT_CLASS} />
        </div>
    )
}
