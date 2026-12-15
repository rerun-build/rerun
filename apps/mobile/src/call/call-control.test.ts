import { CALL_END_LINK, hangUpFromLink, onHangUpRequest } from './call-control'

describe('hanging up from outside the call screen', () => {
    it('ends the call on screen from the link of an End button', () => {
        const hangUp = jest.fn()
        const stop = onHangUpRequest(hangUp)
        expect(hangUpFromLink(CALL_END_LINK)).toBe(true)
        expect(hangUpFromLink('/call-end')).toBe(true)
        expect(hangUp).toHaveBeenCalledTimes(2)
        stop()
        expect(hangUpFromLink(CALL_END_LINK)).toBe(true)
        expect(hangUp).toHaveBeenCalledTimes(2)
    })

    it('lets every other link through', () => {
        expect(hangUpFromLink('/call/agent-1')).toBe(false)
        expect(hangUpFromLink('rerun://chat/call-endings')).toBe(false)
    })
})
