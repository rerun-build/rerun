// What PostHog sends on its own, without the visitor doing anything: none of them opens a visit.
export const PASSIVE_EVENTS = new Set(['$pageleave', '$web_vitals', '$exception', '$feature_flag_called'])

export type VisitSource = 'meta' | 'youtube' | 'x' | 'linkedin' | 'google' | 'direct' | 'other'
type VisitTemperature = 'cold' | 'warm'

type Network = Exclude<VisitSource, 'direct'>

// The ad click ids a network appends to the link of an ad, in the order they are looked for.
const CLICK_ID_PARAMS: Record<string, Network> = {
    gclid: 'google',
    gbraid: 'google',
    wbraid: 'google',
    dclid: 'google',
    fbclid: 'meta',
    twclid: 'x',
    li_fat_id: 'linkedin',
    msclkid: 'other',
    ttclid: 'other',
    rdt_cid: 'other',
    sccid: 'other',
    epik: 'other',
    qclid: 'other',
}

// Facebook and Instagram append `fbclid` to every outbound link, organic posts included: on its own it
// proves the visitor came from Meta, not from an ad.
const ORGANIC_CLICK_IDS = new Set(['fbclid'])

// The other campaign parameters PostHog used to send, kept on the event but never read as an ad click.
const OTHER_CAMPAIGN_PARAMS = new Set(['gad_source', 'mc_cid', 'gclsrc', 'igshid', 'irclid', '_kx'])

const PAID_MEDIUMS = new Set(['cpc', 'ppc', 'paid', 'paid_social', 'paidsocial', 'paid-social', 'cpm', 'display', 'ads'])

const UTM_SOURCES: Record<string, Network> = {
    facebook: 'meta',
    fb: 'meta',
    instagram: 'meta',
    ig: 'meta',
    meta: 'meta',
    youtube: 'youtube',
    yt: 'youtube',
    x: 'x',
    twitter: 'x',
    linkedin: 'linkedin',
    google: 'google',
    adwords: 'google',
}

const REFERRER_NETWORKS: [RegExp, Network][] = [
    [/(^|\.)(facebook\.com|fb\.com|instagram\.com)$/, 'meta'],
    [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
    [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'x'],
    [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'linkedin'],
    [/(^|\.)google\.[a-z.]+$/, 'google'],
]

const CAMPAIGN_PARAM = /^utm_/

function clickNetwork(param: string | undefined): Network | undefined {
    return param && Object.hasOwn(CLICK_ID_PARAMS, param) ? CLICK_ID_PARAMS[param] : undefined
}

function utmNetwork(source: string | undefined): Network | undefined {
    const key = source?.trim().toLowerCase()
    return key && Object.hasOwn(UTM_SOURCES, key) ? UTM_SOURCES[key] : undefined
}

function referrerNetwork(domain: string | undefined): Network | undefined {
    if (!domain) return undefined
    const host = domain.toLowerCase()
    return REFERRER_NETWORKS.find(([pattern]) => pattern.test(host))?.[1]
}

export function isCampaignParam(name: string): boolean {
    return CAMPAIGN_PARAM.test(name) || clickNetwork(name) !== undefined || OTHER_CAMPAIGN_PARAMS.has(name)
}

// The `utm_*` and ad click ids a URL carries, nothing it does not.
export function campaignPropertiesOf(url: string | undefined): Record<string, string> {
    if (!url) return {}
    let params: URLSearchParams
    try {
        params = new URL(url).searchParams
    } catch {
        return {}
    }
    const properties: Record<string, string> = {}
    for (const [name, value] of params) {
        if (value && isCampaignParam(name)) properties[name] = value
    }
    return properties
}

export function firstClickId(params: URLSearchParams): { param: string; value: string } | undefined {
    for (const param of Object.keys(CLICK_ID_PARAMS)) {
        const value = params.get(param)
        if (value) return { param, value }
    }
    return undefined
}

export type VisitSignal = {
    utmSource?: string
    utmMedium?: string
    clickParam?: string
    referrerDomain?: string
}

// The campaign wins when it names a network we know; a source we do not know (`an`, `google_ads`) falls
// back on the click id, then the referrer.
export function visitSource({ utmSource, clickParam, referrerDomain }: VisitSignal): VisitSource {
    const network = utmNetwork(utmSource) ?? clickNetwork(clickParam) ?? referrerNetwork(referrerDomain)
    if (network) return network
    return utmSource || clickParam || referrerDomain ? 'other' : 'direct'
}

export function isPaidVisit({ utmMedium, clickParam }: VisitSignal): boolean {
    if (PAID_MEDIUMS.has(utmMedium?.trim().toLowerCase() ?? '')) return true
    return Boolean(clickParam && clickNetwork(clickParam) && !ORGANIC_CLICK_IDS.has(clickParam))
}

const RETARGETING_CAMPAIGN = /retarget|remarket/i

// Proposed rule, awaiting the growth team's confirmation: a first visit from a paid ad is cold, unless
// the campaign retargets. A bare `fbclid` is not an ad (`isPaidVisit`). Everything else (a return, retargeting, our own content, a direct visit, a
// first organic visit) is warm.
export function visitTemperature({ number, paid, campaign }: { number: number; paid: boolean; campaign?: string }): VisitTemperature {
    const retargeting = campaign ? RETARGETING_CAMPAIGN.test(campaign) : false
    return number === 1 && paid && !retargeting ? 'cold' : 'warm'
}
