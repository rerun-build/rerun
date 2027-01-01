'use client'

import type { ComponentProps, ReactNode } from 'react'
import { ChevronsUpDownIcon } from '../icons'
import { ChromePill } from './ChromeSurface'
import { Stripes } from '../primitives/stripes'
import { WorkspaceLogoImage } from './WorkspaceLogoImage'

export type WorkspacePillProps = ComponentProps<'button'> & {
    name: string
    iconUrl: string
    fallbackIconUrl?: string
    stripes?: boolean
    // A full logo worn in place of the icon and the name: the name then only names the button.
    logo?: ReactNode
    // Laid over the icon, inside the button: a hover reaches it and a click still opens the menu.
    iconOverlay?: ReactNode
}

// The children carry `relative`: the stripes are an absolute layer, which would otherwise paint above the
// content left in flow.
export function WorkspacePill({ name, iconUrl, fallbackIconUrl, stripes = false, logo, iconOverlay, className, ...props }: WorkspacePillProps) {
    return (
        <ChromePill start={logo ? 'text' : 'avatar'} end="icon" aria-label={logo ? name : undefined} className={className} {...props}>
            {stripes && <Stripes className="rounded-full" color="color-mix(in oklab, var(--foreground) 6%, transparent)" />}
            {logo ? (
                <span className="relative flex min-w-0 items-center">{logo}</span>
            ) : (
                <>
                    <span className="relative flex shrink-0">
                        <WorkspaceLogoImage src={iconUrl} fallbackSrc={fallbackIconUrl} className="size-6 rounded-full object-cover" />
                        {iconOverlay}
                    </span>
                    <span dir="auto" className="relative max-w-48 truncate">{name}</span>
                </>
            )}
            <ChevronsUpDownIcon className="relative size-4 text-muted-foreground shrink-0" />
        </ChromePill>
    )
}
