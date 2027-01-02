import { Switch as NativeSwitch, type SwitchProps } from 'react-native'

import * as Haptics from '@/lib/haptics'

// iOS draws its system switch.
export function Switch({ onValueChange, ...props }: SwitchProps) {
    return (
        <NativeSwitch
            {...props}
            onValueChange={on => {
                Haptics.selectionAsync()
                return onValueChange?.(on)
            }}
        />
    )
}
