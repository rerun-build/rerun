import { DateTimePicker } from '@expo/ui/community/datetime-picker'
import { getCalendars } from 'expo-localization'
import { useState } from 'react'

import { pickedValue, pickerDate, type DateTimeFieldProps } from '@/components/ui/date-time-types'
import { SettingsRow } from '@/components/ui/GroupedList'
import { useTheme } from '@/theme/theme'

// A settings row that opens Material's dialog.
export function DateTimeField({ mode, label, icon, value, text, minimum, disabled, onChange }: DateTimeFieldProps) {
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    return (
        <>
            <SettingsRow icon={icon} label={label} value={text} accessory="chevron" disabled={disabled} onPress={() => setOpen(true)} />
            {open && (
                <DateTimePicker
                    mode={mode}
                    value={pickerDate(mode, value)}
                    minimumDate={minimum ? pickerDate('date', minimum) : undefined}
                    is24Hour={getCalendars()[0]?.uses24hourClock ?? undefined}
                    themeVariant={theme.scheme}
                    onValueChange={(_, date) => {
                        setOpen(false)
                        onChange(pickedValue(mode, date))
                    }}
                    onDismiss={() => setOpen(false)}
                />
            )}
        </>
    )
}
