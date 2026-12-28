// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'

import { isMissingMicrophone, microphoneAudio, microphonesOf, readMicrophone, setMicrophone } from './microphone'

const device = (kind: MediaDeviceKind, deviceId: string, label = '') => ({ kind, deviceId, label, groupId: '' }) as MediaDeviceInfo

afterEach(() => localStorage.clear())

describe('the chosen microphone', () => {
    it('is the system default until one is chosen', () => {
        expect(readMicrophone()).toBeNull()
    })

    it('is kept on the device, and going back to the default removes it', () => {
        setMicrophone('usb-mic')
        expect(readMicrophone()).toBe('usb-mic')
        setMicrophone(null)
        expect(readMicrophone()).toBeNull()
        expect(localStorage.length).toBe(0)
    })
})

describe('microphoneAudio', () => {
    it('asks for exactly the chosen microphone', () => {
        expect(microphoneAudio('usb-mic')).toEqual({ echoCancellation: true, noiseSuppression: true, deviceId: { exact: 'usb-mic' } })
    })

    it('names no device for the system default', () => {
        expect(microphoneAudio(null)).toEqual({ echoCancellation: true, noiseSuppression: true })
    })
})

describe('microphonesOf', () => {
    it('keeps the microphones, without the aliases of the default', () => {
        const devices = [device('audioinput', 'default', 'Default - MacBook Microphone'), device('audioinput', 'communications'), device('audioinput', 'built-in', 'MacBook Microphone'), device('audioinput', 'usb-mic', 'USB Microphone'), device('audiooutput', 'speakers', 'Speakers'), device('videoinput', 'camera', 'Camera')]
        expect(microphonesOf(devices)).toEqual([
            { deviceId: 'built-in', label: 'MacBook Microphone' },
            { deviceId: 'usb-mic', label: 'USB Microphone' },
        ])
    })

    it('drops the nameless placeholder a browser lists before the microphone is allowed', () => {
        expect(microphonesOf([device('audioinput', '')])).toEqual([])
    })
})

describe('isMissingMicrophone', () => {
    it.each(['OverconstrainedError', 'NotFoundError'])('recognises %s', name => {
        expect(isMissingMicrophone(Object.assign(new Error('gone'), { name }))).toBe(true)
    })

    it('leaves a refusal to the caller', () => {
        expect(isMissingMicrophone(new DOMException('no', 'NotAllowedError'))).toBe(false)
    })
})
