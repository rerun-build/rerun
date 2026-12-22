import { wordmarkFor, type BrandWordmark as Wordmark } from '@rerun/contracts'

import { cn } from '@/lib/utils'

// The organization's lettering in the theme of the page: its dark version on a dark page, the one it
// gave in both themes when it gave only one. Its height comes from `className`, its width follows.
export function BrandWordmark({ wordmark, name, className }: { wordmark: Wordmark; name: string; className?: string }) {
    const light = wordmarkFor(wordmark, 'light')
    const dark = wordmarkFor(wordmark, 'dark')
    if (!light || !dark) return null
    const image = 'h-full w-auto max-w-full min-w-0 object-contain object-left'
    return (
        <span data-slot="wordmark" className={cn('inline-flex h-6 max-w-48 min-w-0 items-center', className)}>
            {light === dark ? (
                <img src={light} alt={name} className={image} />
            ) : (
                <>
                    <img src={light} alt={name} className={cn(image, 'dark:hidden')} />
                    <img src={dark} alt={name} className={cn(image, 'hidden dark:block')} />
                </>
            )}
        </span>
    )
}
