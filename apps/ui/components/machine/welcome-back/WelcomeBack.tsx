'use client'

import type { WelcomeStage } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useId } from 'react'

import { WelcomeBackCard } from './WelcomeBackCard'
import { WelcomeBackdrop } from './WelcomeBackdrop'
import type { WelcomeBackProps } from './welcome-stage'

type Props = Omit<WelcomeBackProps, 'stage'> & { stage: WelcomeStage | null }

// The browser's own modal: above the settings and the dialogs, which are portals of the body, with all
// of them out of reach.
function showOverEverything(dialog: HTMLDialogElement | null) {
    if (dialog && !dialog.open) dialog.showModal()
}

// Over the whole app while a workspace nobody used for a while gets its machine back; `stage` null
// once it is there, and the app shows as it was left.
export function WelcomeBack({ stage, ...props }: Props) {
    const titleId = useId()
    return (
        <AnimatePresence>
            {stage && (
                <motion.dialog
                    ref={showOverEverything}
                    {...MOTION.fade}
                    aria-labelledby={titleId}
                    onCancel={event => event.preventDefault()}
                    className="fixed inset-x-0 top-(--shell-titlebar-h) bottom-0 isolate m-0 h-auto max-h-none w-auto max-w-none bg-transparent text-foreground outline-none backdrop:bg-transparent"
                >
                    <div role="status" className="flex h-full items-center justify-center overflow-y-auto p-4">
                        <WelcomeBackdrop />
                        <WelcomeBackCard {...props} titleId={titleId} stage={stage} />
                    </div>
                </motion.dialog>
            )}
        </AnimatePresence>
    )
}
