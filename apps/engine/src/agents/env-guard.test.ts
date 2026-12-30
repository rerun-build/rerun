import { describe, expect, it } from 'vitest'
import { coworkerEnvForCli, sanitizeImportedEnv, stripForbiddenCoworkerEnv } from './env-guard.js'

const LAUNCH = ['BASH_ENV', 'SHELLOPTS', 'PS4', 'BASH_FUNC_uname%%', 'NODE_OPTIONS', 'GIT_SSH_COMMAND', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'LD_AUDIT', 'DYLD_INSERT_LIBRARIES', 'DYLD_FRAMEWORK_PATH']
const NETWORK = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED']
const OWN = ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'OPENAI_API_KEY', 'STRIPE_KEY', 'MY_TOOL_URL', 'NODE_ENV', 'LDAP_URL']

const one = (name: string) => ({ [name]: '/value' })

describe('stripForbiddenCoworkerEnv', () => {
    it.each(LAUNCH)('drops %s', name => expect(stripForbiddenCoworkerEnv(one(name))).toEqual({}))
    it.each([...OWN, ...NETWORK, 'PATH'])('leaves %s to the commands of the coworker', name => expect(stripForbiddenCoworkerEnv(one(name))).toEqual(one(name)))

    it.each([
        ['', undefined],
        ['.', undefined],
        ['bin:./tools', undefined],
        ['/proc/self/cwd', undefined],
        ['//proc/self/cwd', undefined],
        ['/dev/fd/../cwd', undefined],
        ['/usr/../proc/self/cwd', undefined],
        ['/agent/bin::bin:/usr/bin', '/agent/bin:/usr/bin'],
        ['/agent/bin', '/agent/bin'],
    ])('turns a PATH of %j into %j', (path, kept) => expect(stripForbiddenCoworkerEnv({ PATH: path }).PATH).toBe(kept))
})

describe('sanitizeImportedEnv', () => {
    it.each([...LAUNCH, 'PATH', 'HOME', 'SHELL', 'TMPDIR', 'HTTPS_PROXY', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS'])('drops %s', name => expect(sanitizeImportedEnv(one(name))).toEqual({}))
    it.each(OWN)('keeps the name %s, without its value', name => expect(sanitizeImportedEnv(one(name))).toEqual({ [name]: '' }))
})

describe('coworkerEnvForCli', () => {
    it.each(['claude', 'codex'] as const)('keeps the network settings of a coworker out of %s', cli => {
        for (const name of NETWORK) expect(coworkerEnvForCli(one(name), cli)).toEqual({})
        expect(coworkerEnvForCli(one('STRIPE_KEY'), cli)).toEqual(one('STRIPE_KEY'))
    })

    it('leaves Codex the PATH and the keys its own shell reads', () => {
        expect(coworkerEnvForCli({ PATH: '/agent/bin', OPENAI_API_KEY: 'k', CODEX_CA_CERTIFICATE: 'ca.pem' }, 'codex')).toEqual({ PATH: '/agent/bin', OPENAI_API_KEY: 'k' })
    })
})
