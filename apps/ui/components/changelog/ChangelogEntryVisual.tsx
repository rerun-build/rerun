'use client'

import { StepTransition } from '@rerun/ui/steps'

import type { ChangelogEntryView } from '@/app/api/_actions/changelog.actions'
import { cn } from '@/lib/utils'

// Under `sm` the frame is a single-column bottom sheet: the visual goes above the text instead of
// disappearing like the aside of the other dialogs, since an announcement without an image says
// nothing.
export function ChangelogEntryVisual({ entry, direction }: { entry: ChangelogEntryView; direction: number }) {
    // The popup visual is composed at the column's ratio and fills it. An entry without one falls back
    // to a 16:9 (capture, GIF): cropped, it would lose the bit of UI it is there to show.
    const fit = entry.imageFill ? 'object-cover' : 'object-contain'
    return (
        <div className="relative order-first aspect-[4/3] shrink-0 overflow-hidden border-b bg-muted/30 sm:order-none sm:aspect-auto sm:border-b-0 sm:border-s">
            <StepTransition stepKey={entry.id} direction={direction} className="absolute inset-0">
                {entry.imageUrl ? <img src={entry.imageUrl} alt={entry.imageAlt ?? ''} className={cn('size-full', fit, entry.imageDarkUrl && 'dark:hidden')} /> : null}
                {entry.imageDarkUrl ? <img src={entry.imageDarkUrl} alt={entry.imageAlt ?? ''} className={cn('hidden size-full dark:block', fit)} /> : null}
            </StepTransition>
        </div>
    )
}
