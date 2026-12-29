'use client'

import { CopyIconButton } from '@/components/ui/copy-icon-button'
import { CodeIcon, WorkflowIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { Segmented } from '@rerun/ui/primitives'
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { BrainDiagramPicture } from './BrainDiagramPicture'
import { DIAGRAM_STARTER } from './extension'

type ViewMode = 'diagram' | 'source'

// Shown on hover or focus, always on a touch screen.
const REVEAL = 'opacity-0 transition-opacity ease-standard duration-(--motion-fast) group-hover/diagram:opacity-100 group-focus-within/diagram:opacity-100 [@media(hover:none)]:opacity-100'

// The source keeps the page's caret, undo and markdown: it is the node's own content, only hidden
// while the picture shows.
function DiagramSource({ className }: { className?: string }) {
    return (
        <pre dir="ltr" className={cn('!m-0 overflow-x-auto !rounded-none !border-0 !bg-transparent !p-4 font-mono text-[13px] leading-6 text-foreground/90', className)}>
            <NodeViewContent<'code'> as="code" className="block !whitespace-pre outline-none" />
        </pre>
    )
}

export function BrainDiagramView({ node, editor }: NodeViewProps) {
    const t = useTranslations('brain.editor.diagram')
    const source = node.textContent
    const editable = editor.isEditable
    const [mode, setMode] = useState<ViewMode>(() => (source.trim() === DIAGRAM_STARTER || source.trim() === '' ? 'source' : 'diagram'))
    return (
        <NodeViewWrapper data-diagram className="group/diagram relative my-3 overflow-hidden rounded-xl bg-muted/60">
            <div contentEditable={false} className={cn('absolute top-2 end-2 z-10 flex items-center gap-1 print:hidden', REVEAL, mode === 'source' && 'opacity-100')}>
                {editable && (
                    <Segmented
                        variant="compact"
                        value={mode}
                        onChange={setMode}
                        label={t('view')}
                        options={[
                            { value: 'diagram', label: t('diagram'), icon: WorkflowIcon },
                            { value: 'source', label: t('source'), icon: CodeIcon },
                        ]}
                    />
                )}
                <CopyIconButton value={source} label={t('copy')} />
            </div>
            <DiagramSource className={cn('pe-28', mode !== 'source' && 'hidden')} />
            {/* Kept mounted while the source shows, so a half-typed line only marks the last drawing. */}
            <div contentEditable={false} className={cn(mode !== 'diagram' && 'hidden')}>
                <BrainDiagramPicture source={source} className="pt-8" />
            </div>
        </NodeViewWrapper>
    )
}
