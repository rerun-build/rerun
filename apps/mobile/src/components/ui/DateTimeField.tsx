import { DateTimePicker } from '@expo/ui/community/datetime-picker'

import { pickedValue, pickerDate, type DateTimeFieldProps } from '@/components/ui/date-time-types'
import { SettingsRow } from '@/components/ui/GroupedList'
import { currentLocale } from '@/i18n/translator'
import { useTheme } from '@/theme/theme'

// A settings row that ends on the system's compact picker.
export function DateTimeField({ mode, label, icon, value, minimum, disabled, onChange }: DateTimeFieldProps) {
    const theme = useTheme()
    const pick = (date: Date) => {
        const next = pickedValue(mode, date)
        if (next !== value) onChange(next)
    }
    // iOS draws a value under the minimum as the minimum: a day already past would read as today.
    const earliest = minimum && value >= minimum ? pickerDate('date', minimum) : undefined
    return (
        <SettingsRow
            icon={icon}
            label={label}
            trailing={
                <DateTimePicker
                    testID={`picker-${mode}`}
                    mode={mode}
                    display="compact"
                    value={pickerDate(mode, value)}
                    minimumDate={earliest}
                    disabled={disabled}
                    locale={currentLocale()}
                    themeVariant={theme.scheme}
                    onValueChange={(_, date) => pick(date)}
                />
            }
        />
    )
}
