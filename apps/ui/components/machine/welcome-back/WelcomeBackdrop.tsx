import { cn } from '@/lib/utils'

import phoneDark from './backdrop/phone-dark.webp'
import phoneLight from './backdrop/phone-light.webp'
import wideDark from './backdrop/wide-dark.webp'
import wideLight from './backdrop/wide-light.webp'

const STILLS = [
    { still: phoneLight, shown: '@2xl:hidden dark:hidden' },
    { still: phoneDark, shown: 'hidden dark:block @2xl:dark:hidden' },
    { still: wideLight, shown: 'hidden @2xl:block dark:hidden @2xl:dark:hidden' },
    { still: wideDark, shown: 'hidden @2xl:dark:block' },
]

// The app out of focus, on Northwind, the made-up workspace rerun.build shows in its hero: the person's
// own is not back yet. Pictures of `/demo/app` rather than the demo itself, a second app to load for a
// blur, strong enough that nobody reads someone else's words in it. Drawn a little larger than the
// window, whose right and bottom edges the blur would otherwise let through.
export function WelcomeBackdrop() {
    return (
        <div aria-hidden className="@container pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-background">
            {STILLS.map(({ still, shown }) => (
                <img key={still.src} src={still.src} alt="" loading="lazy" className={cn('size-full origin-top-left scale-105 object-cover object-top-left blur-[10px]', shown)} />
            ))}
            <div className="absolute inset-0 bg-background/30" />
        </div>
    )
}
