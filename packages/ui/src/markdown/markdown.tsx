import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { cn } from '../cn'
import { richTextClassName } from '../rich-text-editor/rich-text-styles'
import { boundedRehypeOptions, boundReferences } from './bounded'

const defaultComponents: Components = {
    a: ({ children, href }) => (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow">
            {children}
        </a>
    ),
}

// `components` replaces how some elements are drawn (a link that stays in the page, a heading with its anchor).
export type MarkdownComponents = Components

// For a text anyone may write and anyone reads: an image in it would load from an address of its author's.
export const WITHOUT_IMAGES: MarkdownComponents = { img: () => null }

export function Markdown({ content, className, components }: { content: string; className?: string; components?: Components }) {
    return (
        <div className={cn(richTextClassName, className)}>
            <ReactMarkdown remarkPlugins={[remarkGfm, boundReferences]} remarkRehypeOptions={boundedRehypeOptions} components={components ? { ...defaultComponents, ...components } : defaultComponents}>
                {content}
            </ReactMarkdown>
        </div>
    )
}
