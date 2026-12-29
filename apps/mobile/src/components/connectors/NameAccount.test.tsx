import { fireEvent, render, screen } from '@testing-library/react-native'

import { NameAccount } from './NameAccount'

const naming = { suggestion: '@northwind.studio', reported: '@northwind.studio', others: ['@rerun.build'] }

describe('Name this account, on the phone', () => {
    it('opens on the name its sign-in reported, and saves it', async () => {
        const onSave = jest.fn()
        await render(<NameAccount app="Instagram" naming={naming} saving={false} error={null} onSave={onSave} gutter={20} />)

        expect(screen.getByDisplayValue('@northwind.studio')).toBeTruthy()
        await fireEvent.press(screen.getByText('Save'))
        expect(onSave).toHaveBeenCalledWith('@northwind.studio')
    })

    it('offers Work and Personal, and keeps a name another account of the app has from being saved', async () => {
        const onSave = jest.fn()
        await render(<NameAccount app="Instagram" naming={naming} saving={false} error={null} onSave={onSave} gutter={20} />)

        await fireEvent.press(screen.getByText('Work'))
        expect(screen.getByDisplayValue('Work')).toBeTruthy()
        expect(screen.getByText('@northwind.studio')).toBeTruthy()

        await fireEvent.changeText(screen.getByDisplayValue('Work'), '@rerun.build')
        expect(screen.getByText('Another Instagram account already has this name.')).toBeTruthy()
        await fireEvent.press(screen.getByText('Save'))
        expect(onSave).not.toHaveBeenCalled()
    })

    it('says why the name was not saved', async () => {
        await render(<NameAccount app="Instagram" naming={naming} saving={false} error="The name could not be saved. Try again." onSave={jest.fn()} gutter={20} />)
        expect(screen.getByText('The name could not be saved. Try again.')).toBeTruthy()
    })
})
