import { HStack, Image, Link, Spacer, Text, VStack } from '@expo/ui/swift-ui'
import { activityBackgroundTint, background, font, foregroundStyle, frame, lineLimit, monospacedDigit, padding, shapes } from '@expo/ui/swift-ui/modifiers'
import { createLiveActivity } from 'expo-widgets'

// `since`: when the coworker picked up, which SwiftUI's own timer counts from without any update.
// `endUrl` hangs up the call (CALL_END_LINK). The labels come translated from the app.
type CallActivityProps = { name: string; since: string; endLabel: string; endUrl: string }

// A call that goes on with the screen locked: the coworker's name, the length of the call and a red
// End button, on the lock screen and in the Dynamic Island. Everything lives inside the function: it
// ships to the widget as text.
const CallActivity = (props: CallActivityProps) => {
    'widget'
    const RED = '#ff3b30'
    const GREEN = '#30d158'
    const GREY = '#98989f'
    const timer = (size: number) => <Text date={new Date(props.since)} dateStyle="timer" modifiers={[font({ size, weight: 'semibold' }), monospacedDigit(), foregroundStyle(GREY)]} />
    const end = (size: number) => (
        <Link destination={props.endUrl}>
            <Image systemName="phone.down.fill" modifiers={[font({ size: size * 0.42, weight: 'semibold' }), foregroundStyle('#ffffff'), frame({ width: size, height: size }), background(RED, shapes.circle())]} />
        </Link>
    )
    return {
        banner: (
            <HStack spacing={12} modifiers={[padding({ all: 16 }), activityBackgroundTint('#000000cc')]}>
                <Image systemName="phone.fill" modifiers={[font({ size: 18, weight: 'semibold' }), foregroundStyle(GREEN)]} />
                <VStack alignment="leading" spacing={2}>
                    <Text modifiers={[font({ size: 17, weight: 'semibold' }), lineLimit(1), foregroundStyle('#ffffff')]}>{props.name}</Text>
                    {timer(15)}
                </VStack>
                <Spacer />
                {end(44)}
            </HStack>
        ),
        compactLeading: <Image systemName="phone.fill" modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(GREEN)]} />,
        compactTrailing: timer(14),
        minimal: <Image systemName="phone.fill" modifiers={[font({ size: 14, weight: 'semibold' }), foregroundStyle(GREEN)]} />,
        expandedLeading: <Image systemName="phone.fill" modifiers={[font({ size: 22, weight: 'semibold' }), foregroundStyle(GREEN)]} />,
        expandedCenter: (
            <VStack spacing={2}>
                <Text modifiers={[font({ size: 16, weight: 'semibold' }), lineLimit(1)]}>{props.name}</Text>
                {timer(14)}
            </VStack>
        ),
        expandedTrailing: end(40),
    }
}

export default createLiveActivity('Call', CallActivity)
