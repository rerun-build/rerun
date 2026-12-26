import 'server-only'

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { requestSite } from '@/lib/brand/request-site'

export const DEMO_METADATA: Metadata = { robots: { index: false, follow: false } }

// The public demos exist for rerun.build alone: a self-hosted install (`shown` false) and any address
// that is not Rerun's own (an organization's, a published site's) answer that there is nothing here.
export async function demoOnRerunOnly(shown: boolean): Promise<void> {
    if (!shown || (await requestSite()).kind !== 'rerun') notFound()
}
