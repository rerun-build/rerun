'use client'

import type { Brand, OrganizationTheme } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { createContext, useCallback, useContext, useEffect, useState } from 'react'

import { consolePreviewPath, type PreviewSurface, type PreviewTheme } from '@/ee/lib/organizations/console-routes'

import { ScaledFrame } from './Browser'
import { draftMessage, isPreviewReady, PREVIEW_COWORKER_IMAGES } from './preview-message'

export type PreviewPath = (surface: PreviewSurface, theme: PreviewTheme) => string

// Where every frame below it loads its screen: the console's own route, or the public demo's, which has
// no organization behind it to read.
export const PreviewPathContext = createContext<PreviewPath>(consolePreviewPath)

// A screen of the product in a frame of its own, which wears the brand it is handed, saved or not.
// `draftTheme` is the theme being edited; `coworkerImageUrls` are the library being edited; left out, the
// frame shows the saved one.
export function PreviewFrame({ surface, theme, brand, draftTheme, coworkerImageUrls, width, className }: { surface: PreviewSurface; theme: PreviewTheme; brand: Brand; draftTheme?: OrganizationTheme; coworkerImageUrls?: string[]; width: number; className?: string }) {
    const t = useTranslations('organization.preview')
    const path = useContext(PreviewPathContext)
    const [frame, setFrame] = useState<HTMLIFrameElement | null>(null)
    const { name, iconUrl, wordmark, signInPanel, color, supportEmail, chiefOfStaffImageUrl } = brand
    const imagesKey = coworkerImageUrls?.slice(0, PREVIEW_COWORKER_IMAGES).join(' ')
    // Values, not the objects a page builds again on every render: the frames are told only of a change.
    const { light, dark } = wordmark
    const panelKind = signInPanel.kind
    const panelUrl = signInPanel.kind === 'image' ? signInPanel.url : null

    const send = useCallback(
        () =>
            frame?.contentWindow?.postMessage(
                draftMessage({
                    name,
                    iconUrl,
                    wordmark: { light, dark },
                    signInPanel: panelKind === 'image' ? { kind: 'image', url: panelUrl } : { kind: panelKind },
                    color,
                    supportEmail,
                    chiefOfStaffImageUrl,
                    theme: draftTheme,
                    coworkerImageUrls: imagesKey === undefined ? undefined : imagesKey.split(' ').filter(Boolean),
                }),
                window.location.origin,
            ),
        [frame, name, iconUrl, light, dark, panelKind, panelUrl, color, supportEmail, chiefOfStaffImageUrl, draftTheme, imagesKey],
    )

    useEffect(() => {
        send()
        const answer = (event: MessageEvent) => {
            if (event.origin === window.location.origin && event.source === frame?.contentWindow && isPreviewReady(event.data)) send()
        }
        window.addEventListener('message', answer)
        return () => window.removeEventListener('message', answer)
    }, [send, frame])

    return <ScaledFrame key={`${surface}-${theme}`} onFrame={setFrame} title={t(`titles.${surface}`)} src={path(surface, theme)} width={width} className={className} />
}
