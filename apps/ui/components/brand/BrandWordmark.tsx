import { wordmarkFor, type BrandWordmark as Wordmark } from '@rerun/contracts'

import { cn } from '@/lib/utils'

// The organization's lettering in the theme of the page: its dark version on a dark page, the one it
// gave in both themes when it gave only one. Its height comes from `className`, its width follows.
// `theme`: the version a surface needs whatever the page's theme (`dark` on a coloured band).
export function BrandWordmark({ wordmark, name, theme, className }: { wordmark: Wordmark; name: string; theme?: 'light' | 'dark'; className?: string }) {
    const light = wordmarkFor(wordmark, theme ?? 'light')
    const dark = wordmarkFor(wordmark, theme ?? 'dark')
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
