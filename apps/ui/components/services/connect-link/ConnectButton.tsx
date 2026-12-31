'use client'

import { ButtonGroup } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ChevronDownIcon, LinkIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useCopySignInLink, useSignInLinkOffered, type PendingLink } from './connect-link'

type ConnectButtonProps = {
    children: ReactNode
    size?: 'xs' | 'sm'
    variant?: 'default' | 'outline'
    wide?: boolean
    disabled?: boolean
    onConnect: () => void
    // Left out when the click does not lead straight to a sign-in: there is no link to copy yet.
    onCopyLink?: (link: PendingLink) => void
}

// Connect, with the way to sign in from another browser next to it in the desktop app.
export function ConnectButton({ children, size = 'sm', variant = 'default', wide, disabled, onConnect, onCopyLink }: ConnectButtonProps) {
    const t = useTranslations('services.connectLink')
    const offered = useSignInLinkOffered()
    const { copyLink } = useCopySignInLink()

    if (!offered || !onCopyLink) {
        return (
            <Button size={size} variant={variant} disabled={disabled} onClick={onConnect} className={cn(wide && 'w-full')}>
                {children}
            </Button>
        )
    }

    return (
        <ButtonGroup className={cn(wide && 'w-full')}>
            <Button size={size} variant={variant} disabled={disabled} onClick={onConnect} className={cn(wide && 'min-w-0 flex-1')}>
                {children}
            </Button>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button size={size === 'xs' ? 'icon-xs' : 'icon-sm'} variant={variant} disabled={disabled} aria-label={t('more')} className={cn(variant === 'default' && 'border-s border-s-primary-foreground/20!')}>
                        <ChevronDownIcon />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onSelect={() => onCopyLink(copyLink())}>
                        <LinkIcon />
                        {t('copy')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </ButtonGroup>
    )
}
