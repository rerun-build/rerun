'use client'

import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/ui/spinner'
import { ChevronDownIcon } from '@/lib/icons'

type AllowSplitButtonProps = {
    label: string
    menuLabel: string
    disabled: boolean
    loading?: boolean
    onAllow: () => void
    // The longer yeses, behind the arrow.
    children: ReactNode
}

// The usual yes in one click, the longer ones behind its arrow (RER-1098).
export function AllowSplitButton({ label, menuLabel, disabled, loading, onAllow, children }: AllowSplitButtonProps) {
    return (
        <div className="flex items-stretch">
            <Button size="sm" disabled={disabled} className="rounded-e-none" onClick={onAllow} data-hitl="approve">
                {loading && <Spinner className="size-3.5" />}
                {label}
            </Button>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button size="sm" disabled={disabled} className="rounded-s-none border-s border-primary-foreground/20 px-1.5" aria-label={menuLabel}>
                        <ChevronDownIcon className="size-3.5" />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-max min-w-40">
                    {children}
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    )
}
