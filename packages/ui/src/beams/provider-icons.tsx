import { CLAUDE_ORANGE, GOOGLE_LOGO, PROVIDER_LOGO_PATHS } from '@rerun/contracts'
import type { JSX } from 'react'

import { MODEL_LOGOS, type ModelLogo } from './model-logos'
import { OpenCodeMark } from './OpenCodeMark'

type GlyphProps = { className?: string }

const APPLE_PATH = 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701'
const CURSOR_PATH = 'M11.503.131 1.891 5.678a.84.84 0 0 0-.42.726v11.188c0 .3.162.575.42.724l9.609 5.55a1 1 0 0 0 .998 0l9.61-5.55a.84.84 0 0 0 .42-.724V6.404a.84.84 0 0 0-.42-.726L12.497.131a1.01 1.01 0 0 0-.996 0M2.657 6.338h18.55c.263 0 .43.287.297.515L12.23 22.918c-.062.107-.229.064-.229-.06V12.335a.59.59 0 0 0-.295-.51l-9.11-5.257c-.109-.063-.064-.23.061-.23'

// Built once at module load: a glyph made in a render would remount on every one. In `currentColor` unless
// told otherwise, so a near-black mark stays visible in both themes.
function mark({ paths, evenodd }: ModelLogo, fill = 'currentColor') {
    return function ProviderMark({ className = 'size-3.5' }: GlyphProps) {
        return (
            <svg className={className} viewBox="0 0 24 24" fill={fill} fillRule={evenodd ? 'evenodd' : undefined} xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                {paths.map(d => (
                    <path key={d} d={d} />
                ))}
            </svg>
        )
    }
}

function GoogleIcon({ className = 'size-3.5' }: GlyphProps) {
    return (
        <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            {GOOGLE_LOGO.map(({ fill, d }) => (
                <path key={fill} fill={fill} d={d} />
            ))}
        </svg>
    )
}

const openai = mark({ paths: PROVIDER_LOGO_PATHS.openai })

// The marks of the AI providers, by the provider ids of the app's catalog, and of the clients we tell people
// how to connect. The subscription and the API are two different marks: `claude` is the plan people chat with
// and wears the Claude burst, `anthropic` is the developer console and keeps the Anthropic wordmark.
// `antigravity` is a Google AI plan (Gemini's mark), `kimi` a Kimi Code plan (Moonshot's), `azure` a Foundry
// resource, `microsoft` Microsoft 365 Copilot.
export const PROVIDER_ICONS = {
    anthropic: mark({ paths: PROVIDER_LOGO_PATHS.anthropic }, CLAUDE_ORANGE),
    claude: mark({ paths: PROVIDER_LOGO_PATHS.claude }, CLAUDE_ORANGE),
    openai,
    codex: openai,
    cursor: mark({ paths: [CURSOR_PATH] }),
    google: GoogleIcon,
    apple: mark({ paths: [APPLE_PATH] }),
    openrouter: mark(MODEL_LOGOS.openrouter),
    opencode: OpenCodeMark,
    grok: mark(MODEL_LOGOS.grok),
    antigravity: mark(MODEL_LOGOS.googlegemini),
    kimi: mark(MODEL_LOGOS.moonshotai),
    azure: mark(MODEL_LOGOS.azure),
    microsoft: mark(MODEL_LOGOS.microsoft),
} satisfies Record<string, (props: GlyphProps) => JSX.Element>
