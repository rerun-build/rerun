'use client'

import type { ClientPerson } from '@/ee/services/organization-people.service'
import { cn } from '@/lib/utils'

import { Face } from '../parts'

type RoleFacesProps = { people: ClientPerson[]; max: number; className?: string; faceClassName?: string }

export function RoleFaces({ people, max, className, faceClassName }: RoleFacesProps) {
    if (people.length === 0) return null
    return (
        <span aria-hidden className={cn('flex items-center -space-x-1.5', className)}>
            {people.slice(0, max).map(person => (
                <Face key={`${person.workspaceId}:${person.id}`} name={person.name} photo={person.photo} className={cn('size-6 text-[9px] ring-2 ring-muted', faceClassName)} />
            ))}
        </span>
    )
}
