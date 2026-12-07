'use client'

import { Button } from '@/components/ui/button'
import { DRAFT_LANGUAGE, DraftBlock } from '@/components/chat/DraftBlock'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { MESSAGE_STREAM_ANIMATION } from '@/lib/chat/stream-animation'
import { cn } from '@/lib/utils'
import { cjk } from '@streamdown/cjk'
import { code } from '@streamdown/code'
import { math } from '@streamdown/math'
import { mermaid } from '@streamdown/mermaid'
import type { ComponentProps } from 'react'
import { memo } from 'react'
import { Streamdown } from 'streamdown'

export { Message, MessageContent } from '@rerun/ui/chat'

export type MessageActionsProps = ComponentProps<'div'>

export const MessageActions = ({ className, children, ...props }: MessageActionsProps) => (
    <div className={cn('flex items-center gap-1', className)} {...props}>
        {children}
    </div>
)

export type MessageActionProps = ComponentProps<typeof Button> & {
    tooltip?: string
    label?: string
}

export const MessageAction = ({ tooltip, children, label, variant = 'ghost', size = 'icon-sm', ...props }: MessageActionProps) => {
    const button = (
        <Button size={size} type="button" variant={variant} {...props}>
            {children}
            <span className="sr-only">{label || tooltip}</span>
        </Button>
    )

    if (tooltip) {
        return (
            <TooltipProvider>
                <Tooltip>
                    <TooltipTrigger asChild>{button}</TooltipTrigger>
                    <TooltipContent>
                        <p>{tooltip}</p>
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>
        )
    }

    return button
}

export type MessageResponseProps = ComponentProps<typeof Streamdown>

const streamdownPlugins = { cjk, code, math, mermaid, renderers: [{ language: DRAFT_LANGUAGE, component: DraftBlock }] }
const linkSafetyOff = { enabled: false }

// Streamdown only installs the animation plugin while `isAnimating` is on, so the word spans
// exist for the answer being written and nowhere else: a read-only transcript stays plain DOM.
export const MessageResponse = memo(
    ({ className, isAnimating, animated, ...props }: MessageResponseProps) => (
        <div dir="auto" className="contents">
            <Streamdown
                className={cn('size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0', className)}
                plugins={streamdownPlugins}
                linkSafety={linkSafetyOff}
                isAnimating={isAnimating}
                animated={animated ?? (isAnimating ? MESSAGE_STREAM_ANIMATION : undefined)}
                {...props}
            />
        </div>
    ),
    // remarkPlugins counts: the skills a message mentions can arrive after it has rendered.
    (prevProps, nextProps) => prevProps.children === nextProps.children && nextProps.isAnimating === prevProps.isAnimating && prevProps.animated === nextProps.animated && prevProps.remarkPlugins === nextProps.remarkPlugins
)

MessageResponse.displayName = 'MessageResponse'
