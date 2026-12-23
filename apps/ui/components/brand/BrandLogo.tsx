'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { BrandWordmark } from '@/components/brand/BrandWordmark'
import { cn } from '@/lib/utils'
import { hasWordmark, isWhiteLabel, type Brand } from '@rerun/contracts'
import { AnimatedLogo, Logo, logoVariants } from '@rerun/ui/logo'
import type { ComponentProps } from 'react'

// `wordmark`: the place has room for a line, where an organization's full logo replaces its icon.
// `wordmarkTheme`: that logo's version for a surface whose shade does not follow the page's theme.
type BrandLogoProps = Omit<ComponentProps<typeof Logo>, 'children'> & { wordmark?: boolean; wordmarkTheme?: 'light' | 'dark' }

const WORDMARK_HEIGHT = { sm: 'h-6 max-w-40', md: 'h-8 max-w-48', lg: 'h-10 max-w-56', xl: 'h-12 max-w-64' } as const

// The logo of the brand the page is shown under: Rerun's mark, or the icon of the organization.
export function BrandLogo({ size, compact, wordmark = false, wordmarkTheme, className, ...rest }: BrandLogoProps) {
    const brand = useBrand()
    if (!isWhiteLabel(brand)) return <Logo size={size} compact={compact} className={className} {...rest} />
    if (wordmark && hasWordmark(brand)) return <BrandWordmark wordmark={brand.wordmark} name={brand.name} theme={wordmarkTheme} className={cn(WORDMARK_HEIGHT[size ?? 'md'], className)} />
    return (
        <span data-slot="logo" className={cn(logoVariants({ size }), className)} {...rest}>
            <BrandIcon brand={brand} />
        </span>
    )
}

function BrandIcon({ brand }: { brand: Brand }) {
    if (brand.iconUrl) return <img src={brand.iconUrl} alt="" className="size-full object-cover" />
    return (
        <span aria-hidden className="flex size-full items-center justify-center bg-foreground text-sm font-semibold text-background">
            {brand.name.trim().charAt(0).toUpperCase()}
        </span>
    )
}

// What a screen that is still loading shows in its middle.
export function BrandLoadingLogo() {
    const brand = useBrand()
    if (!isWhiteLabel(brand)) return <AnimatedLogo size="3xl" frame={false} />
    return <BrandLogo size="xl" className="animate-pulse motion-reduce:animate-none" />
}
