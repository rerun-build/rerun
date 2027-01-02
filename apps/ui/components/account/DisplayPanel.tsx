'use client'

import { ThemeToggle } from '@rerun/ui/theme'
import { PanelList, PanelSection, useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { DesktopAnimationFields } from '@/components/account/DesktopAnimationFields'
import { SidebarListField } from '@/components/account/SidebarListField'
import { LinkTargetField } from '@/components/desktop-shell/browser/LinkTargetField'
import { HolidayThemeField } from '@/components/settings/HolidayThemeField'
import { ReduceMotionField } from '@/components/settings/ReduceMotionField'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { Segmented } from '@/components/ui/segmented'
import { useModKeyLabel } from '@/hooks/useModKeyLabel'
import { setAppFont, useAppFont } from '@/lib/app-font'
import { APP_FONTS } from '@/lib/app-font-keys'
import { setLinkTarget, useLinkTarget } from '@/lib/browser/link-target'
import { setAnswerBubbles, useAnswerBubbles } from '@/lib/chat/answer-bubbles'
import { setChatTextSize, useChatTextSize } from '@/lib/chat/chat-text-size'
import { setChatWidth, useChatWidth } from '@/lib/chat/chat-width'
import { CHAT_WIDTHS } from '@/lib/chat/chat-width-keys'
import { setContextGauge, useContextGauge } from '@/lib/chat/context-gauge'
import { isDesktopShell } from '@/lib/desktop-shell/client'
import { CHAT_TEXT_SIZES } from '@/lib/chat/chat-text-size-keys'
import { ENTER_KEY_MODES, setEnterKey, useEnterKey } from '@/lib/chat/enter-key'
import { AudioWaveformIcon, CornerDownLeftIcon, ExternalLinkIcon, GaugeIcon, Maximize2Icon, MessageSquareIcon, SunMoonIcon, TextSizeIcon, TypeIcon } from '@/lib/icons'
import { setReadAloud, useReadAloud } from '@/lib/voice/read-aloud'

const OPTION_LABEL = { small: 'small', default: 'default', large: 'large', wide: 'wide', full: 'full' } as const
const ENTER_KEY_LABEL = { send: 'enterKeySend', newline: 'enterKeyNewLine' } as const
const FONT_LABEL = { default: 'fontDefault', system: 'fontSystem', serif: 'fontSerif' } as const
// Each option is written in the font it picks.
const FONT_PREVIEW = { default: 'font-default', system: 'font-[system-ui]', serif: 'font-serif' } as const

// Every row applies at once and stays on this device: there is nothing to save.
export function DisplayPanel() {
    const t = useTranslations('account.display')
    const size = useChatTextSize()
    const width = useChatWidth()
    const font = useAppFont()
    const enterKey = useEnterKey()
    const answerBubbles = useAnswerBubbles()
    const contextGauge = useContextGauge()
    const mod = useModKeyLabel()
    const linkTarget = useLinkTarget()
    const readAloud = useReadAloud()
    // The desktop app keeps its own choice, under Desktop app.
    const desktop = useClientValue(isDesktopShell, false)
    return (
        <>
            <PanelSection label={t('title')} description={t('thisDevice')}>
                <PanelList>
                    <PanelRow icon={SunMoonIcon} title={t('theme')} description={t('themeHint')} actions={<ThemeToggle className="shrink-0 shadow-none" />} />
                    <PanelRow
                        icon={TypeIcon}
                        title={t('font')}
                        actions={
                            <Segmented
                                variant="compact"
                                label={t('font')}
                                value={font}
                                onChange={setAppFont}
                                options={APP_FONTS.map(value => ({ value, label: t(FONT_LABEL[value]), content: <span className={FONT_PREVIEW[value]}>{t(FONT_LABEL[value])}</span> }))}
                            />
                        }
                    />
                    <PanelRow
                        icon={TextSizeIcon}
                        title={t('chatTextSize')}
                        description={t('chatTextSizeHint')}
                        actions={<Segmented variant="compact" label={t('chatTextSize')} value={size} onChange={setChatTextSize} options={CHAT_TEXT_SIZES.map(value => ({ value, label: t(OPTION_LABEL[value]) }))} />}
                    />
                    <SidebarListField />
                    {/* Under md the chat already takes the whole screen. */}
                    <PanelRow
                        icon={Maximize2Icon}
                        title={t('chatWidth')}
                        className="max-md:hidden"
                        actions={<Segmented variant="compact" label={t('chatWidth')} value={width} onChange={setChatWidth} options={CHAT_WIDTHS.map(value => ({ value, label: t(OPTION_LABEL[value]) }))} />}
                    />
                    <PanelToggle icon={MessageSquareIcon} title={t('answerBubbles')} description={t('answerBubblesHint')} checked={answerBubbles} onCheckedChange={setAnswerBubbles} />
                    <PanelRow
                        icon={CornerDownLeftIcon}
                        title={t('enterKey')}
                        description={enterKey === 'newline' ? t('enterKeyNewLineHint', { mod }) : t('enterKeySendHint')}
                        actions={<Segmented variant="compact" label={t('enterKey')} value={enterKey} onChange={setEnterKey} options={ENTER_KEY_MODES.map(value => ({ value, label: t(ENTER_KEY_LABEL[value]) }))} />}
                    />
                    <PanelToggle icon={GaugeIcon} title={t('contextGauge')} description={t('contextGaugeHint')} checked={contextGauge} onCheckedChange={setContextGauge} />
                    {!desktop && <LinkTargetField icon={ExternalLinkIcon} description={t('linksHint')} value={linkTarget} onChange={setLinkTarget} />}
                </PanelList>
            </PanelSection>
            <PanelSection label={t('voice')}>
                <PanelList>
                    <PanelToggle icon={AudioWaveformIcon} title={t('readAloud')} description={t('readAloudHint')} checked={readAloud} onCheckedChange={setReadAloud} />
                </PanelList>
            </PanelSection>
            <PanelSection label={t('animations')}>
                <PanelList>
                    <ReduceMotionField />
                    {desktop && <DesktopAnimationFields />}
                    <HolidayThemeField />
                </PanelList>
            </PanelSection>
        </>
    )
}
