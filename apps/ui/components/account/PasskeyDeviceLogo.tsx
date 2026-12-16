import { AndroidLogo, WindowsLogo } from '@/components/brand/PlatformLogo'
import { Icon } from '@/components/ui/icon'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { KeyIcon } from '@/lib/icons'

type LogoProps = { className?: string }

// Brand mark from Simple Icons, in its own color.
function YubicoLogo({ className }: LogoProps) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="#84BD00" aria-hidden="true">
            <path d="m12.356 12.388 2.521-7.138h3.64l-6.135 15.093H8.539l1.755-4.136L6 5.25h3.717ZM12 0C5.381 0 0 5.381 0 12s5.381 12 12 12 12-5.381 12-12S18.619 0 12 0Zm0 1.5c5.808 0 10.5 4.692 10.5 10.5S17.808 22.5 12 22.5 1.5 17.808 1.5 12 6.192 1.5 12 1.5Z" />
        </svg>
    )
}

function AppleLogo({ className }: LogoProps) {
    return <ProviderIcon provider="apple" className={className} />
}

function GoogleLogo({ className }: LogoProps) {
    return <ProviderIcon provider="google" className={className} />
}

// A passkey keeps the name it got from its device (`passkeyNames`) unless the person renamed it, so
// the name is the only hint of where it lives.
function logoForPasskey(name: string) {
    if (/mac|iphone|ipad|apple|icloud/i.test(name)) return AppleLogo
    if (/windows/i.test(name)) return WindowsLogo
    if (/android|pixel|galaxy|samsung/i.test(name)) return AndroidLogo
    if (/chromebook|chrome|google/i.test(name)) return GoogleLogo
    if (/yubi/i.test(name)) return YubicoLogo
    return null
}

export function PasskeyDeviceLogo({ name }: { name: string }) {
    const logo = logoForPasskey(name)
    if (!logo) return <Icon icon={KeyIcon} size="sm" />
    return <Icon icon={logo} size="sm" glyphClassName="size-4" />
}
