import type { ComponentType, SVGProps } from 'react'

import { BadgeCheck, Building2, CodeIcon, CoinsIcon, CpuIcon, CreditCardIcon, GlobeIcon, LayersIcon, Palette, ShieldCheckIcon, SlidersHorizontalIcon, Smartphone, UsersIcon } from '@/lib/icons'

import type { ConsoleSection } from '../types'

type RailEntry = { id: ConsoleSection; icon: ComponentType<SVGProps<SVGSVGElement>> }
type RailGroup = { id: 'clients' | 'experience' | 'brand' | 'organization'; entries: RailEntry[] }

// Who the agency serves, what they are given, how it looks, and the agency itself.
export const RAIL_GROUPS: RailGroup[] = [
    {
        id: 'clients',
        entries: [
            { id: 'workspaces', icon: Building2 },
            { id: 'templates', icon: LayersIcon },
            { id: 'credit', icon: CoinsIcon },
        ],
    },
    {
        id: 'experience',
        entries: [
            { id: 'roles', icon: ShieldCheckIcon },
            { id: 'access', icon: SlidersHorizontalIcon },
            { id: 'models', icon: CpuIcon },
        ],
    },
    {
        id: 'brand',
        entries: [
            { id: 'brand', icon: Palette },
            { id: 'domains', icon: GlobeIcon },
            { id: 'apps', icon: Smartphone },
            { id: 'expert', icon: BadgeCheck },
        ],
    },
    {
        id: 'organization',
        entries: [
            { id: 'team', icon: UsersIcon },
            { id: 'api', icon: CodeIcon },
            { id: 'billing', icon: CreditCardIcon },
        ],
    },
]
