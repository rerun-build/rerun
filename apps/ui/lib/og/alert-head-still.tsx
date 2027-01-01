import 'server-only'
import { cloneElement, type JSX, type ReactNode } from 'react'
import { readFile } from 'node:fs/promises'
import { brandIconToneFromUrl, isBrandIconSrc, isWhiteLabel, type Brand } from '@rerun/contracts'
import type { TextDirection } from '@rerun/i18n'
import { PROVIDER_ICONS } from '@rerun/ui/beams'
import { ImageResponse } from 'next/og'

import { glyphSvg, type ArtGlyph } from '@/app/email/art/banner-art'
import type { AlertHeadSubject } from '@/components/og/AlertEmailHead'
import { fetchImageDataUrl } from '@/lib/images/image-data-url'

import { ALERT_HEAD_SIZE, type AlertHeadState } from './alert-head'
import { alertHeadGround } from './alert-head-ground'
import { brandIconDataUrl } from './brand-icon'
import { compressPng } from './capture'
import { CARD_SCALE } from './size'

// `AlertEmailHead` drawn by the hub itself, for the alert that leaves before its capture comes back: the same
// tiles, dots and colours. Its grain is a still one, since the shader only runs in a browser.

const px = (size: number) => size * CARD_SCALE
const WIDTH = px(ALERT_HEAD_SIZE.width)
const HEIGHT = px(ALERT_HEAD_SIZE.height)
const BASE = '#171717'
const INK = '#0a0a0a'
const TILE = 64
const LOGO = 32

// The dark theme's `--destructive` and `--warning`, which satori cannot read.
const RED = '#ff6467'
const AMBER = '#ffb900'
const STATES: Record<AlertHeadState, { glyph: ArtGlyph; badge: string }> = {
    signedOut: { glyph: 'plugOff', badge: RED },
    failed: { glyph: 'warning', badge: RED },
    approval: { glyph: 'thumbsUp', badge: AMBER },
    notice: { glyph: 'bell', badge: AMBER },
}

// The trail of `LinkedPair` standing still, from the left: what goes out, then what comes back.
const TRAILS = [
    [0.36, 0.48, 0.63, 0.78, 0.89, 1],
    [1, 0.89, 0.78, 0.63, 0.48, 0.36],
]

let fontPromise: Promise<Buffer> | null = null
const semibold = () => (fontPromise ??= readFile(new URL('../../app/_fonts/Inter-SemiBold.ttf', import.meta.url)))

const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`

// How far the grain scatters a colour. The ground is drawn that much larger than the frame on every side: at the
// edge of its own picture the grain has nothing to take a colour from, and leaves holes.
const GRAIN = 190
const GROUND_WIDTH = WIDTH + 2 * GRAIN
const GROUND_HEIGHT = HEIGHT + 2 * GRAIN

// The band's arch of light between its two dark corners, scattered into grain and speckled.
function groundSvg([back, , light, deep]: string[]): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${GROUND_WIDTH}" height="${GROUND_HEIGHT}" viewBox="0 0 ${GROUND_WIDTH} ${GROUND_HEIGHT}">
  <defs>
    <radialGradient id="arch" gradientUnits="userSpaceOnUse" cx="${GROUND_WIDTH / 2}" cy="${GRAIN + 430}" r="690">
      <stop offset="0.15" stop-color="${deep}"/>
      <stop offset="0.52" stop-color="${light}"/>
      <stop offset="0.68" stop-color="${light}"/>
      <stop offset="0.96" stop-color="${back}"/>
    </radialGradient>
    <filter id="grain" x="0" y="0" width="1" height="1">
      <feTurbulence type="fractalNoise" baseFrequency="0.22" numOctaves="2" seed="4" result="noise"/>
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="${GRAIN}" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="speckles" x="0" y="0" width="1" height="1">
      <feTurbulence type="fractalNoise" baseFrequency="0.3" numOctaves="2" seed="9"/>
      <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  9 0 0 0 -5.2"/>
      <feComposite in="SourceGraphic" operator="in"/>
    </filter>
  </defs>
  <rect width="${GROUND_WIDTH}" height="${GROUND_HEIGHT}" fill="url(#arch)" filter="url(#grain)"/>
  <rect width="${GROUND_WIDTH}" height="${GROUND_HEIGHT}" fill="${deep}" fill-opacity="0.35" filter="url(#speckles)"/>
</svg>`
}

// Drawn by libvips, off the thread every request shares: satori's own renderer would hold that thread for the
// second it takes.
async function drawGround(colors: string[]): Promise<string> {
    const { default: sharp } = await import('sharp')
    const png = await sharp(Buffer.from(groundSvg(colors)))
        .extract({ left: GRAIN, top: GRAIN, width: WIDTH, height: HEIGHT })
        .png({ compressionLevel: 1 })
        .toBuffer()
    return `data:image/png;base64,${png.toString('base64')}`
}

// One per palette, and there are fewer than twenty: an alert about the same app is drawn on it again.
const grounds = new Map<string, Promise<string>>()

function groundDataUrl(colors: string[]): Promise<string> {
    const key = colors.join()
    const drawn = grounds.get(key) ?? drawGround(colors)
    grounds.set(key, drawn)
    drawn.catch(() => grounds.delete(key))
    return drawn
}

function Tile({ background, radius, children }: { background: string; radius: number; children: ReactNode }) {
    return (
        <div style={{ display: 'flex', width: px(TILE), height: px(TILE), alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: px(radius), background, boxShadow: '0 40px 50px -10px rgba(0,0,0,0.25)' }}>
            {children}
        </div>
    )
}

function Initial({ of, color, size }: { of: string; color: string; size: number }) {
    return <div style={{ display: 'flex', color, fontSize: px(size), fontWeight: 600 }}>{of.trim().charAt(0).toUpperCase()}</div>
}

const Picture = ({ src, side }: { src: string; side: number }) => <img src={src} width={px(side)} height={px(side)} alt="" />

const providerMark = (provider: string) => (provider in PROVIDER_ICONS ? PROVIDER_ICONS[provider as keyof typeof PROVIDER_ICONS] : undefined)

type AlertHeadStill = { subject: AlertHeadSubject; state: AlertHeadState; label: string; brand: Brand; dir: TextDirection }

/** The PNG, and whether every logo it should carry was there to draw. */
export async function alertHeadStill({ subject, state, label, brand, dir }: AlertHeadStill): Promise<{ png: Buffer; complete: boolean }> {
    let complete = true
    // A logo that cannot be read leaves an initial in its place: the alert is about the app, not about its picture.
    const logo = async (src: string, side: number, blackened = false) => {
        try {
            return await fetchImageDataUrl(src, { side: px(side), blackened })
        } catch (error) {
            console.error('[email] alert head logo unreadable', src, error)
            complete = false
            return null
        }
    }

    const ownIcon = isWhiteLabel(brand) ? brand.iconUrl : null
    const [ground, brandPicture, appLogo, font] = await Promise.all([
        groundDataUrl(alertHeadGround(subject, state)),
        isWhiteLabel(brand) ? ownIcon && logo(ownIcon, TILE) : brandIconDataUrl(),
        // The tile is white: a white mark is darkened, as in `AlertEmailHead`.
        subject.kind === 'app' && isBrandIconSrc(subject.icon) ? logo(subject.icon, LOGO, brandIconToneFromUrl(subject.icon) === 'light') : null,
        semibold(),
    ])

    const brandMark = (side: number) => (brandPicture ? <Picture src={brandPicture} side={side} /> : <Initial of={brand.name} color={INK} size={side * 0.4} />)

    const subjectMark = (): JSX.Element => {
        if (subject.kind === 'state') return <Picture src={svgDataUrl(glyphSvg(STATES[state].glyph, INK))} side={28} />
        if (subject.kind === 'app') return appLogo ? <Picture src={appLogo} side={LOGO} /> : <Initial of={label} color={INK} size={24} />
        if (subject.provider === 'rerun') return brandMark(LOGO)
        const mark = providerMark(subject.provider)
        return mark ? cloneElement(mark({}), { width: px(LOGO), height: px(LOGO), className: undefined, style: { color: INK } }) : <Picture src={svgDataUrl(glyphSvg('server', INK))} side={LOGO} />
    }

    const response = new ImageResponse(
        (
            <div style={{ display: 'flex', flexDirection: dir === 'rtl' ? 'row-reverse' : 'row', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', gap: px(10), position: 'relative', backgroundColor: BASE, fontFamily: 'Inter' }}>
                <img src={ground} width={WIDTH} height={HEIGHT} style={{ position: 'absolute', top: 0, left: 0 }} alt="" />
                <div style={{ position: 'absolute', top: 0, left: 0, width: WIDTH, height: HEIGHT, backgroundImage: `linear-gradient(to bottom, rgba(23,23,23,0) 45%, ${BASE})` }} />
                <div style={{ display: 'flex', position: 'relative' }}>
                    <Tile background="#fff" radius={18}>
                        {subjectMark()}
                    </Tile>
                    {subject.kind !== 'state' && (
                        <div
                            style={{
                                display: 'flex',
                                position: 'absolute',
                                bottom: px(-12),
                                [dir === 'rtl' ? 'left' : 'right']: px(-12),
                                width: px(36),
                                height: px(36),
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: px(18),
                                border: `${px(4)}px solid ${BASE}`,
                                backgroundColor: STATES[state].badge,
                            }}
                        >
                            <Picture src={svgDataUrl(glyphSvg(STATES[state].glyph, '#fff'))} side={14} />
                        </div>
                    )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', width: px(64), gap: px(10) }}>
                    {TRAILS.map((trail, row) => (
                        <div key={row} style={{ display: 'flex', flexDirection: dir === 'rtl' ? 'row-reverse' : 'row', justifyContent: 'space-between' }}>
                            {trail.map((light, dot) => (
                                <div key={dot} style={{ width: px(4), height: px(4), borderRadius: px(2), backgroundColor: `rgba(255,255,255,${light})` }} />
                            ))}
                        </div>
                    ))}
                </div>
                <Tile background="#fafafa" radius={14}>
                    {brandMark(TILE)}
                </Tile>
            </div>
        ),
        { width: WIDTH, height: HEIGHT, fonts: [{ name: 'Inter', data: font, weight: 600, style: 'normal' }] },
    )
    return { png: await compressPng(Buffer.from(await response.arrayBuffer()), { palette: true }), complete }
}
