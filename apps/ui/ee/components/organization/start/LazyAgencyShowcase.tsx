'use client'

import dynamic from 'next/dynamic'

// Like the showcase of every sign-in: a screen too narrow for the panel never loads it.
export const LazyAgencyShowcase = dynamic(() => import('./AgencyShowcase').then(module => module.AgencyShowcase), { ssr: false })
