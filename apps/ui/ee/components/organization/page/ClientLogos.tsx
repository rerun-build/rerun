import { cn } from '@/lib/utils'

import { SquareLogo } from '../SquareLogo'

const SHOWN = 4

type LogoClient = { id: number; name: string; iconUrl: string | null }

export function ClientLogos({ clients, className }: { clients: LogoClient[]; className?: string }) {
    return (
        <span aria-hidden className={cn('flex -space-x-1.5', className)}>
            {clients.slice(0, SHOWN).map(client => (
                <SquareLogo key={client.id} name={client.name} iconUrl={client.iconUrl} className="size-6 rounded-md text-[10px] ring-2 ring-background" />
            ))}
        </span>
    )
}
