'use client'

import type { ReactElement } from 'react'

import { cn } from '../cn'
import { CalendarIcon, ExternalLinkIcon, GlobeIcon } from '../icons'
import { useKitTranslations } from '../locale'
import { SOCIAL_LINK_REL } from './expert-profile-parts'
import type { ExpertLink, ExpertLinkKind } from './profile'
import { FacebookIcon, GitHubIcon, InstagramIcon, LinkedInIcon, TikTokIcon, XIcon, YouTubeIcon } from './social-icons'

type Logo = { Icon: (props: { className?: string }) => ReactElement; className: string }

const LOGOS: Record<Exclude<ExpertLinkKind, 'website' | 'booking'>, Logo> = {
    youtube: { Icon: YouTubeIcon, className: 'text-[#ff0000]' },
    linkedin: { Icon: LinkedInIcon, className: 'text-[#0a66c2]' },
    x: { Icon: XIcon, className: 'text-foreground' },
    instagram: { Icon: InstagramIcon, className: 'text-[#ff0069]' },
    tiktok: { Icon: TikTokIcon, className: 'text-foreground' },
    github: { Icon: GitHubIcon, className: 'text-foreground' },
    facebook: { Icon: FacebookIcon, className: 'text-[#0866ff]' },
}

export function ExpertLinkLogo({ link, className }: { link: ExpertLink | null; className?: string }) {
    if (!link || link.kind === 'website') return <GlobeIcon className={cn('size-4 shrink-0 text-muted-foreground', className)} />
    if (link.kind === 'booking') return <CalendarIcon className={cn('size-4 shrink-0 text-muted-foreground', className)} />
    const { Icon, className: colour } = LOGOS[link.kind]
    return <Icon className={cn('size-4 shrink-0', colour, className)} />
}

const PLATFORM_NAMES: Record<Exclude<ExpertLinkKind, 'website' | 'booking'>, string> = {
    youtube: 'YouTube',
    linkedin: 'LinkedIn',
    x: 'X',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    github: 'GitHub',
    facebook: 'Facebook',
}

export function useExpertLinkLabel() {
    const t = useKitTranslations()
    return (link: ExpertLink) => {
        if (link.kind === 'website') return link.host
        return link.kind === 'booking' ? t('experts.profile.book') : PLATFORM_NAMES[link.kind]
    }
}

export function ExpertLinkButtons({ links, className }: { links: ExpertLink[]; className?: string }) {
    const labelOf = useExpertLinkLabel()
    return (
        <ul className={cn('flex flex-col gap-2', className)}>
            {links.map(link => (
                <li key={link.href}>
                    <a
                        href={link.href}
                        target="_blank"
                        rel={SOCIAL_LINK_REL}
                        className="flex h-10 items-center gap-2.5 rounded-full bg-background px-4 text-sm font-medium text-foreground ring-1 ring-border transition-shadow duration-(--motion-fast) ease-standard hover:ring-foreground/25 dark:bg-muted"
                    >
                        <ExpertLinkLogo link={link} />
                        <span className="min-w-0 flex-1 truncate">{labelOf(link)}</span>
                        <ExternalLinkIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    </a>
                </li>
            ))}
        </ul>
    )
}
