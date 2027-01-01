import { BRAND_BAND_COLORS, CODEX_BAND_COLORS } from '@rerun/ui/shader-band'

import type { OfferedPlan } from '@/components/foreman/widgets/SubscriptionOfferCard'

// The colours of a band (`ShaderBand`), its back first. Outside the components that draw them: the head of an
// alert email is also drawn on the server, which reads no value out of a client component.

// Each provider's own colours, the same in both themes: a brand, not a state.
export const PLAN_COLORS: Record<OfferedPlan, string[]> = {
    claude: ['#A9472A', '#E08A6C', '#F5C2AC', '#C8623F'],
    codex: CODEX_BAND_COLORS,
    grok: ['#0B0B0C', '#48484A', '#A1A1A6', '#1C1C1E'],
    antigravity: ['#0F3E8C', '#4285F4', '#A8C7FF', '#1A5DC8'],
    kimi: ['#111113', '#3C3C42', '#A7A7AE', '#24242A'],
    microsoft: ['#0B3F78', '#2B88D8', '#9FCBF2', '#0F5CA8'],
    opencode: ['#1F1C1B', '#4A4543', '#9A918C', '#2E2A28'],
}

// The colours of each category's grain: its explore tile, the head of its page and the head of its apps.
const CATEGORY_COLORS: Record<string, string[]> = {
    payments: ['#16123a', '#635bff', '#a960ee', '#3d2fb8'],
    ecommerce: ['#0d2416', '#2f9e5b', '#95d5a5', '#1f6e3e'],
    crm: ['#2a0f08', '#ff7a59', '#ffc1a8', '#b3462c'],
    marketing: ['#2b0a22', '#e1306c', '#ffb0cb', '#8f1d48'],
    seo: ['#0b1d2b', '#1f8ad6', '#9fd2f5', '#155c90'],
    analytics: ['#1d1407', '#f5a623', '#ffe0a3', '#a86b0c'],
    dev: ['#0e0e12', '#5e6ad2', '#b6bbf0', '#2c2f63'],
}

export const categoryColors = (category: string): string[] => CATEGORY_COLORS[category] ?? BRAND_BAND_COLORS
