'use client'

import type { Brand, OrganizationTheme } from '@rerun/contracts'
import { useEffect, useState } from 'react'

import { BrandProvider } from '@/components/brand/BrandProvider'
import { BrandStyle } from '@/components/brand/BrandStyle'
import { GOOGLE_WEIGHTS, googleFontsCssUrl } from '@/lib/brand/google-fonts'
import { storageUrlCheck, themeCss } from '@/lib/brand/theme-css'
import type { PreviewSurface, PreviewTheme } from '@/ee/lib/organizations/console-routes'

import { PREVIEW_READY, readDraftMessage, type BrandDraft } from '../preview-message'
import { AppPreview } from './AppPreview'
import { AuthPreview } from './AuthPreview'
import { ComponentsPreview } from './ComponentsPreview'
import { DialogPreview } from './DialogPreview'
import { PhonePreview } from './PhonePreview'
import { useFrameTheme } from '@/lib/frame-theme'

// `data-organization-preview`: none of what the app runs around its pages (see AppChrome).
// The preview may show what the editor has not saved yet: a font picked from the agency's disk is a
// blob of this origin, a Google font not copied yet comes from Google, in the agency's browser only.
// A saved theme holds no blob: the server renders it without reading `window`.
const allowedStorageUrl = storageUrlCheck(process.env.NEXT_PUBLIC_SUPABASE_URL)
const allowedPreviewUrl = (url: string) => allowedStorageUrl(url) || (typeof window !== 'undefined' && url.startsWith(`blob:${window.location.origin}/`))

// `savedTheme` is the organization's theme as its clients see it, until the editor sends its draft, and
// `coworkerImageUrls` the first images of its library.
export function PreviewScreen({ surface, theme, brand: saved, savedTheme = null, coworkerImageUrls: savedImages = [] }: { surface: PreviewSurface; theme: PreviewTheme; brand: Brand; savedTheme?: OrganizationTheme | null; coworkerImageUrls?: string[] }) {
    useFrameTheme(theme)
    const [draft, setDraft] = useState<BrandDraft | null>(null)
    const { theme: draftTheme, coworkerImageUrls = savedImages, ...draftBrand } = draft ?? {}
    const brand = { ...saved, ...draftBrand }
    const worn = draftTheme ?? savedTheme

    useEffect(() => {
        const wear = (event: MessageEvent) => {
            if (event.origin !== window.location.origin || event.source !== window.parent) return
            const next = readDraftMessage(event.data)
            if (next) setDraft(next)
        }
        window.addEventListener('message', wear)
        if (window.parent !== window) window.parent.postMessage(PREVIEW_READY, window.location.origin)
        return () => window.removeEventListener('message', wear)
    }, [])

    return (
        <BrandProvider brand={brand}>
            <script dangerouslySetInnerHTML={{ __html: `document.documentElement.classList.remove('light','dark');document.documentElement.classList.add('${theme}')` }} />
            <BrandStyle brand={brand} />
            {worn && <style>{themeCss(worn, { allowedUrl: allowedPreviewUrl })}</style>}
            {worn && <GoogleFonts theme={worn} />}
            <div data-organization-preview="" className="h-dvh overflow-hidden">
                {surface === 'app' && <AppPreview brand={brand} coworkerImageUrls={coworkerImageUrls} />}
                {surface === 'auth' && <AuthPreview brand={brand} />}
                {surface === 'components' && <ComponentsPreview />}
                {surface === 'dialog' && <DialogPreview brand={brand} coworkerImageUrls={coworkerImageUrls} />}
                {surface === 'phone' && <PhonePreview brand={brand} coworkerImageUrls={coworkerImageUrls} />}
            </div>
        </BrandProvider>
    )
}

function GoogleFonts({ theme }: { theme: OrganizationTheme }) {
    const families = new Set(Object.values(theme.fonts).filter(font => font?.source === 'google' && !font.faces?.length).map(font => font!.family))
    return [...families].map(family => <GoogleFont key={family} family={family} />)
}

// The weights the save will ask for, in the same order: Google refuses a weight a family does not have.
function GoogleFont({ family }: { family: string }) {
    const [attempt, setAttempt] = useState(0)
    if (attempt >= GOOGLE_WEIGHTS.length) return null
    return <link rel="stylesheet" href={googleFontsCssUrl(family, GOOGLE_WEIGHTS[attempt])} onError={() => setAttempt(attempt + 1)} />
}
