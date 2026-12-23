import { describe, expect, it } from 'vitest'
import { shellArgs, shellOf } from './command-shell.js'

describe('shellOf', () => {
    it('runs commands in bash when the machine has it', () => {
        expect(shellOf(path => path === '/bin/bash')).toBe('/bin/bash')
    })

    it('falls back on the POSIX shell on a machine without bash', () => {
        expect(shellOf(() => false)).toBe('/bin/sh')
    })
})

describe('shellArgs', () => {
    it('keeps bash away from its rc files', () => {
        expect(shellArgs('/bin/bash', 'ls')).toEqual(['--norc', '-c', 'ls'])
    })

    it('gives the POSIX shell only the command', () => {
        expect(shellArgs('/bin/sh', 'ls')).toEqual(['-c', 'ls'])
    })
})
