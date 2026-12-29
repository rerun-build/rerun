'use client'

import { cn } from '@/lib/utils'
import { MOTION } from '@rerun/ui/motion'
import { Skeleton } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect } from 'react'

import { useMermaidSvg } from './use-mermaid-svg'

type BrainDiagramPictureProps = {
    source: string
    theme?: 'light' | 'dark'
    className?: string
    // Told once the drawing settles, whether it drew or not: the mobile app sizes its web view on it.
    onSettled?: (drawn: boolean) => void
}

export function BrainDiagramPicture({ source, theme, className, onSettled }: BrainDiagramPictureProps) {
    const t = useTranslations('brain.editor.diagram')
    const state = useMermaidSvg(source, theme)

    useEffect(() => {
        if (!state.loading) onSettled?.(Boolean(state.svg) && !state.error)
    }, [state, onSettled])

    if (state.loading && !state.svg) return <Skeleton className="mx-auto my-6 h-40 w-3/4 rounded-lg" />
    if (!state.svg) return <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t('cannotDraw')}</p>
    return (
        <div className={cn('relative', className)}>
            {/* The fade writes its own inline opacity: the error dims a wrapper around it. */}
            <div className={cn('transition-opacity ease-standard duration-(--motion-fast)', state.error && 'opacity-50')}>
                <motion.div key={state.svg.length} {...MOTION.fade} data-diagram-picture dir="ltr" className="flex justify-center p-4 [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: state.svg }} />
            </div>
            {state.error && <p className="pb-3 text-center text-xs text-destructive">{t('syntaxError')}</p>}
        </div>
    )
}
