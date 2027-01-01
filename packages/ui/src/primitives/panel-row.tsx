'use client'

import { cloneElement, createContext, useContext, useId, type ComponentType, type KeyboardEvent, type ReactElement, type ReactNode } from 'react'

import { cn } from '../cn'
import { AnimatedSize } from '../steps/AnimatedSize'
import { Icon } from './icon'
import { RadioDot } from './radio-dot'
import { Switch } from './switch'
import { TooltipDisabledReason } from './tooltip'

// The surface of a list: one grey block, no border. A card that is not a row (a tile, a panel of
// detail) takes it too, so every list of the app reads the same. A field at rest is about as grey as the
// block: on it, it takes a lighter fill.
export const PANEL_CARD = 'rounded-xl bg-muted/50 [--field-rest:var(--field-on-panel)] [--field-rest-hover:var(--field-on-panel-hover)]'
// A surface you can click fades in from its top-left corner.
export const PANEL_CARD_INTERACTIVE = 'bg-linear-to-br from-transparent to-transparent transition-colors ease-standard duration-(--motion-fast) hover:from-accent'

// Where a row sits: in a `PanelList` it is one line of the block, in a `PanelGrid` a tile, alone
// it carries the block itself.
export type PanelLayout = 'alone' | 'list' | 'grid'

export const PanelLayoutContext = createContext<PanelLayout>('alone')

const COLOR_MOTION = 'transition-colors ease-standard duration-(--motion-fast)'
// A row you can click fades in from its left edge.
export const PANEL_ROW_HOVER = 'bg-linear-to-r from-transparent to-transparent transition-colors ease-standard duration-(--motion-fast) hover:from-accent/70'
// The hairline between two rows starts after the icon, the way a grouped list does.
// A wide control (a segmented choice, a select) drops under the text once the row is too narrow for both.
const ROW_BODY = 'flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 py-3 pe-4'
// The hairline between two rows of a `PanelList`; the row itself carries `group/row`.
export const PANEL_ROW_SEPARATOR = 'border-t border-border/60 group-first/row:border-t-0'

type IconGlyph = ComponentType<{ className?: string }>

function rowFrame(layout: PanelLayout) {
    if (layout === 'list') return 'group/row flex w-full items-center gap-3 ps-4 text-start'
    return cn('group/row flex w-full items-center gap-3 ps-4 text-start', PANEL_CARD)
}

type PanelRowProps = {
    title?: ReactNode
    description?: ReactNode
    footer?: ReactNode
    // The striped tile of the kit; `leading` is for what is not a glyph (an avatar, a logo).
    icon?: IconGlyph
    leading?: ReactNode
    meta?: ReactNode
    actions?: ReactNode
    onClick?: () => void
    // The app's own link, empty, for a row that leads to a page: the kit knows no router.
    link?: ReactElement<{ className?: string; children?: ReactNode }>
    // Set on a row that is one choice among several, inside a `PanelRadioGroup`: whether it is the one.
    checked?: boolean
    disabled?: boolean
    className?: string
    children?: ReactNode
}

export function PanelRow({ title, description, footer, icon, leading, meta, actions, onClick, link, checked, disabled, className, children }: PanelRowProps) {
    const layout = useContext(PanelLayoutContext)
    const choice = checked !== undefined
    // A choice is read whole before it is picked.
    const titleClass = choice ? 'text-sm font-medium text-pretty' : 'truncate text-sm font-medium'
    const descriptionClass = choice ? 'text-xs text-pretty text-muted-foreground' : 'line-clamp-2 text-xs text-muted-foreground'
    const trailing = choice ? (
        <>
            {actions}
            <RadioDot on={checked} />
        </>
    ) : (
        actions
    )
    const content = (
        <>
            {icon && <Icon icon={icon} size="md" />}
            {leading}
            <span className={cn(ROW_BODY, layout === 'list' && PANEL_ROW_SEPARATOR)}>
                <span className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
                    {(title || meta) && (
                        <span className={cn('flex items-center gap-2', title && 'justify-between')}>
                            {title && <span className={titleClass}>{title}</span>}
                            {meta && <span className="flex shrink-0 items-center gap-1.5">{meta}</span>}
                        </span>
                    )}
                    {description && <span className={descriptionClass}>{description}</span>}
                    {footer && <span className="text-[10px] text-muted-foreground">{footer}</span>}
                    {children}
                </span>
                {trailing && <span className="flex shrink-0 items-center gap-1">{trailing}</span>}
            </span>
        </>
    )

    const rootClassName = cn('group', rowFrame(layout), (onClick || link) && PANEL_ROW_HOVER, className)

    if (link) return cloneElement(link, { className: cn(rootClassName, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset') }, content)
    if (!onClick) return <div className={rootClassName}>{content}</div>

    // A row carrying its own buttons cannot be a <button>: nested buttons are invalid HTML. A choice is
    // reached by Tab on the one picked, then by the arrows of its `PanelRadioGroup`.
    if (actions || choice) {
        const activate = (e: KeyboardEvent<HTMLDivElement>) => {
            if (disabled || e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
            e.preventDefault()
            onClick()
        }
        const tabIndex = disabled || (choice && !checked) ? -1 : 0
        return (
            <div role={choice ? 'radio' : 'button'} aria-checked={choice ? checked : undefined} tabIndex={tabIndex} aria-disabled={disabled || undefined} onClick={disabled ? undefined : onClick} onKeyDown={activate} className={cn(rootClassName, 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', disabled && 'opacity-60')}>
                {content}
            </div>
        )
    }

    return (
        <button type="button" disabled={disabled} onClick={onClick} className={cn(rootClassName, 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-60')}>
            {content}
        </button>
    )
}

type PanelToggleProps = {
    title: ReactNode
    // A small button of 14px beside the title (what the setting is), left out of the switch's name.
    titleAside?: ReactNode
    description?: ReactNode
    icon?: IconGlyph
    leading?: ReactNode
    // Drawn just before the switch: a button that plays a sound, a badge.
    trailing?: ReactNode
    checked: boolean
    onCheckedChange: (checked: boolean) => void
    disabled?: boolean
    // Why the switch cannot be moved, said on hover of the switch.
    disabledReason?: string
    // What the setting opens once it is on (a field, a list of permissions), under the row.
    children?: ReactNode
    // `false` keeps `children` folded while the setting is on, until the person asks for them.
    expanded?: boolean
    className?: string
    // The switch's own id, when a test or a script reaches it by it.
    id?: string
    'data-testid'?: string
}

// A setting that is on or off: the whole row moves the switch. Its icon fades to 35 % while it is off.
export function PanelToggle({ title, titleAside, description, icon, leading, trailing, checked, onCheckedChange, disabled, disabledReason, children, expanded = true, className, id: switchId, 'data-testid': testId }: PanelToggleProps) {
    const layout = useContext(PanelLayoutContext)
    const generatedId = useId()
    const id = switchId ?? generatedId
    const titleId = `${id}-title`
    const descriptionId = `${id}-description`
    const blocked = disabled || Boolean(disabledReason)
    const control = (
        <TooltipDisabledReason reason={disabledReason}>
            <Switch id={id} data-testid={testId} checked={checked} onCheckedChange={onCheckedChange} disabled={blocked} aria-labelledby={titleId} aria-describedby={description ? descriptionId : undefined} />
        </TooltipDisabledReason>
    )
    const pointer = blocked ? 'cursor-default' : 'cursor-pointer'
    const glyph = icon ? <Icon icon={icon} size="md" className={cn('transition-opacity ease-standard duration-(--motion-fast)', !checked && 'opacity-35')} /> : leading
    const text = (
        <label htmlFor={id} className={cn('flex min-w-0 flex-1 flex-col gap-0.5 select-none', pointer)}>
            <span className="text-sm font-medium text-foreground">
                {/* The title keeps the button's place at its end: once it wraps, the button stays with its last word. */}
                <span id={titleId} className={cn(titleAside && 'pe-5')}>
                    {title}
                </span>
                {titleAside && <span className="-ms-3.5 inline-flex w-3.5 align-middle">{titleAside}</span>}
            </span>
            {description && (
                <span id={descriptionId} className="text-xs text-muted-foreground">
                    {description}
                </span>
            )}
        </label>
    )
    const revealed = children && <AnimatedSize>{checked && expanded && <div className="pt-3">{children}</div>}</AnimatedSize>
    const hover = !blocked && cn(COLOR_MOTION, layout === 'grid' ? PANEL_CARD_INTERACTIVE : PANEL_ROW_HOVER)

    if (layout === 'grid')
        return (
            <div className={cn('flex flex-col gap-3 p-4', PANEL_CARD, hover, className)}>
                <span className="flex items-start justify-between gap-3">
                    {glyph ? (
                        <label htmlFor={id} className={pointer}>
                            {glyph}
                        </label>
                    ) : (
                        <span />
                    )}
                    <span className="flex shrink-0 items-center gap-2">
                        {trailing}
                        {control}
                    </span>
                </span>
                {text}
                {revealed}
            </div>
        )

    return (
        <div className={cn('group/row flex w-full items-start gap-3 ps-4', layout !== 'list' && PANEL_CARD, hover, className)}>
            {glyph && (
                <label htmlFor={id} className={cn('shrink-0 py-3', pointer)}>
                    {glyph}
                </label>
            )}
            <div className={cn('min-w-0 flex-1 py-3 pe-4', layout === 'list' && PANEL_ROW_SEPARATOR)}>
                <div className={cn('flex items-center gap-3', glyph && 'min-h-10')}>
                    {text}
                    {trailing && <span className="flex shrink-0 items-center gap-1">{trailing}</span>}
                    {control}
                </div>
                {revealed}
            </div>
        </div>
    )
}
