'use client'

import { Button } from '@/components/ui/button'
import { DRAFT_LANGUAGE, DraftBlock } from '@/components/chat/DraftBlock'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { MESSAGE_STREAM_ANIMATION } from '@/lib/chat/stream-animation'
import { cn } from '@/lib/utils'
import { useStreamdownPlugins } from '@/components/ai-elements/streamdown-plugins'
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

const draftRenderer = { renderers: [{ language: DRAFT_LANGUAGE, component: DraftBlock }] }
const linkSafetyOff = { enabled: false }

// Streamdown only installs the animation plugin while `isAnimating` is on, so the word spans
// exist for the answer being written and nowhere else: a read-only transcript stays plain DOM.
function Response({ className, isAnimating, animated, children, ...props }: MessageResponseProps) {
    const { plugins, key, markdown } = useStreamdownPlugins(children, draftRenderer)
    return (
        <div dir="auto" className="contents">
            <Streamdown
                key={key}
                className={cn('size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0', className)}
                plugins={plugins}
                linkSafety={linkSafetyOff}
                isAnimating={isAnimating}
                animated={animated ?? (isAnimating ? MESSAGE_STREAM_ANIMATION : undefined)}
                {...props}
            >
                {markdown}
            </Streamdown>
        </div>
    )
}

export const MessageResponse = memo(
    Response,
    // remarkPlugins counts: the skills a message mentions can arrive after it has rendered.
    (prevProps, nextProps) => prevProps.children === nextProps.children && nextProps.isAnimating === prevProps.isAnimating && prevProps.animated === nextProps.animated && prevProps.remarkPlugins === nextProps.remarkPlugins
)

MessageResponse.displayName = 'MessageResponse'
