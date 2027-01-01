import { OPENCODE_LOGO } from '@rerun/contracts'

// OpenCode's own mark is white on near-black; `currentColor` keeps it readable in both themes.
export function OpenCodeMark({ className = 'size-3.5' }: { className?: string }) {
    return (
        <svg className={className} viewBox={OPENCODE_LOGO.viewBox} fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d={OPENCODE_LOGO.core} opacity={OPENCODE_LOGO.coreOpacity} />
            <path fillRule="evenodd" clipRule="evenodd" d={OPENCODE_LOGO.frame} />
        </svg>
    )
}
