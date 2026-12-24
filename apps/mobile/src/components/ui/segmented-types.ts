import type { SystemSymbolIcon } from '@/components/ui/system-symbols'

// With an icon, the segment draws only the icon and its label is what VoiceOver and TalkBack read.
type SegmentedOption<Value extends string> = { value: Value; label: string; icon?: SystemSymbolIcon }

export type SegmentedControlProps<Value extends string> = {
    options: readonly SegmentedOption<Value>[]
    value: Value
    onChange: (value: Value) => void
}
