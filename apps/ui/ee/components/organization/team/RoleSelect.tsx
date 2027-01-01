'use client'

import { useTranslations } from 'next-intl'

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

import type { OrganizationRole } from '../types'

// The lighter role first: it is what most teammates get.
const OFFERED = ['admin', 'owner'] as const satisfies readonly OrganizationRole[]

type RoleSelectProps = { role: OrganizationRole; onRole: (role: OrganizationRole) => void; label: string; variant?: 'ghost' }

export function RoleSelect({ role, onRole, label, variant }: RoleSelectProps) {
    const t = useTranslations('organization.team.roles')
    return (
        <Select value={role} onValueChange={next => onRole(next as OrganizationRole)}>
            <SelectTrigger aria-label={label} variant={variant}>
                <SelectValue>{t(`${role}.label`)}</SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="end" className="max-w-72">
                {OFFERED.map(candidate => (
                    <SelectItem key={candidate} value={candidate}>
                        <span className="flex flex-col">
                            <span>{t(`${candidate}.label`)}</span>
                            <span className="text-xs text-pretty text-muted-foreground">{t(`${candidate}.line`)}</span>
                        </span>
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}
