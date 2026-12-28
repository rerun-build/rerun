import { Platform } from 'react-native'

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }))

type Microphone = typeof import('./microphone')

// The choice is read once per launch: each case starts from a fresh module, as a new launch would.
function freshLaunch(stored: string | null) {
    let microphone!: Microphone
    let store!: { getItemAsync: jest.Mock; setItemAsync: jest.Mock; deleteItemAsync: jest.Mock }
    jest.isolateModules(() => {
        store = jest.requireMock('expo-secure-store')
        store.getItemAsync.mockReset().mockResolvedValue(stored)
        store.setItemAsync.mockClear()
        store.deleteItemAsync.mockClear()
        microphone = jest.requireActual<Microphone>('./microphone')
    })
    return { ...microphone, store }
}

type FakeInput = { uid: string; name: string; type: string }

const wired = (uid: string, name = uid): FakeInput => ({ uid, name, type: 'MicrophoneWired' })
const recorderWith = (inputs: FakeInput[]) => ({ getAvailableInputs: jest.fn(() => inputs), setInput: jest.fn() })
const describeOnAndroid = Platform.OS === 'android' ? describe : describe.skip
const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

describe('the chosen microphone', () => {
    it("is the phone's own routing until one is chosen", async () => {
        const { loadMicrophone } = freshLaunch(null)
        expect(await loadMicrophone()).toBeNull()
    })

    it('is kept on the phone, and going back to the default forgets it', async () => {
        const { chooseMicrophone, loadMicrophone, store } = freshLaunch(null)
        chooseMicrophone('usb')
        expect(await loadMicrophone()).toBe('usb')
        expect(store.setItemAsync).toHaveBeenCalledWith('rerun.microphone', 'usb')
        chooseMicrophone(null)
        expect(await loadMicrophone()).toBeNull()
        expect(store.deleteItemAsync).toHaveBeenCalledWith('rerun.microphone')
    })
})

describeOnIos('a microphone on iOS', () => {
    it('is known by the uid of its port, which stays the same', () => {
        const { microphoneKey } = freshLaunch(null)
        expect(microphoneKey({ uid: 'port-1', name: 'AirPods', type: 'BluetoothHFP' })).toBe('port-1')
    })
})

describeOnAndroid('a microphone on Android', () => {
    it('RER-1699: is known by its kind and its name, as its id changes each time it connects', () => {
        const { microphoneKey } = freshLaunch(null)
        expect(microphoneKey({ uid: '12', name: 'Jabra', type: 'BluetoothSCO' })).toBe('BluetoothSCO:Jabra')
    })

    it('RER-1699: is found again once it has reconnected under another id', async () => {
        const { takeMicrophone } = freshLaunch('BluetoothSCO:Jabra')
        const recorder = recorderWith([{ uid: '3', name: 'Pixel', type: 'MicrophoneBuiltIn' }, { uid: '27', name: 'Jabra', type: 'BluetoothSCO' }])
        ;(await takeMicrophone(recorder))()
        expect(recorder.setInput).toHaveBeenCalledWith('27')
    })

    it('RER-1699: lists the built-in microphones of the phone once', () => {
        const { distinctMicrophones } = freshLaunch(null)
        const builtIn = (uid: string) => ({ uid, name: 'Pixel 8', type: 'MicrophoneBuiltIn' })
        expect(distinctMicrophones([builtIn('1'), builtIn('2'), wired('9', 'USB')])).toEqual([builtIn('1'), wired('9', 'USB')])
    })

    it('RER-1699: lets go of a Bluetooth headset once the take is over, and only once', async () => {
        const { takeMicrophone } = freshLaunch('BluetoothSCO:Jabra')
        const recorder = recorderWith([{ uid: '3', name: 'Pixel', type: 'MicrophoneBuiltIn' }, { uid: '27', name: 'Jabra', type: 'BluetoothSCO' }])
        const release = await takeMicrophone(recorder)
        expect(recorder.setInput).toHaveBeenLastCalledWith('27')
        release()
        release()
        expect(recorder.setInput.mock.calls).toEqual([['27'], ['3']])
    })

    it('leaves the routing alone after a wired microphone', async () => {
        const { takeMicrophone } = freshLaunch('MicrophoneWired:USB')
        const recorder = recorderWith([{ uid: '3', name: 'Pixel', type: 'MicrophoneBuiltIn' }, wired('9', 'USB')])
        ;(await takeMicrophone(recorder))()
        expect(recorder.setInput.mock.calls).toEqual([['9']])
    })
})

describe('takeMicrophone', () => {
    const chosen = wired('usb')
    const keyOf = (input: FakeInput) => (Platform.OS === 'android' ? `${input.type}:${input.name}` : input.uid)

    it('points the recorder at the chosen microphone', async () => {
        const { takeMicrophone } = freshLaunch(keyOf(chosen))
        const recorder = recorderWith([wired('built-in'), chosen])
        await takeMicrophone(recorder)
        expect(recorder.setInput).toHaveBeenCalledWith('usb')
    })

    it('leaves the default when none is chosen', async () => {
        const { takeMicrophone } = freshLaunch(null)
        const recorder = recorderWith([wired('built-in'), chosen])
        await takeMicrophone(recorder)
        expect(recorder.setInput).not.toHaveBeenCalled()
    })

    it('leaves the default when the chosen microphone is unplugged', async () => {
        const { takeMicrophone } = freshLaunch(keyOf(chosen))
        const recorder = recorderWith([wired('built-in')])
        await takeMicrophone(recorder)
        expect(recorder.setInput).not.toHaveBeenCalled()
    })

    it('records anyway on a phone that cannot pick its microphone', async () => {
        const { takeMicrophone } = freshLaunch(keyOf(chosen))
        const recorder = recorderWith([chosen])
        recorder.setInput.mockImplementation(() => {
            throw new Error('Setting the audio input is not supported below Android 10')
        })
        await expect(takeMicrophone(recorder)).resolves.toEqual(expect.any(Function))
    })

    it('RER-1699: holds the microphone from the take until its release', async () => {
        const { takeMicrophone, microphoneInUse } = freshLaunch(null)
        expect(microphoneInUse()).toBe(false)
        const release = await takeMicrophone(recorderWith([]))
        expect(microphoneInUse()).toBe(true)
        release()
        release()
        expect(microphoneInUse()).toBe(false)
    })
})
