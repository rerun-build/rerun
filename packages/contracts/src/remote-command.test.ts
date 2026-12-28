import { describe, expect, it } from 'vitest'
import { analyzeCommand, decodeCommandForScan, heldPrograms } from './remote-command.js'

const programsOf = (command: string, shell: 'posix' | 'powershell' = 'posix') => analyzeCommand(command, shell).programs
const opaque = (command: string, shell: 'posix' | 'powershell' = 'posix') => analyzeCommand(command, shell).opaque

// A command written so the reading sees one harmless program while a real shell runs a second one
// after it: the reading must either see that second program, or read the command as opaque (so it
// asks). Never see only the first one and let it through.
describe('analyzeCommand does not read past a shell trick', () => {
    it.each([
        // ANSI-C `$'…'`: bash and zsh read `\'` as a literal quote, so the single quote closes later
        // than a plain one, and `; touch` is a new command.
        [`ls $'\\' '; touch PWNED #'`, 'touch'],
        // A comment hides the rest of the line; the real command sits on the next line.
        [`ls #'\ntouch PWNED #'`, 'touch'],
    ])('posix: %s shows the hidden program', (command, hidden) => {
        const analysis = analyzeCommand(command)
        expect(analysis.opaque || analysis.programs.includes(hidden), command).toBe(true)
    })

    it('posix: a backslash before a quote inside single quotes is read as opaque (fish treats it as an escape)', () => {
        // fish runs `; touch` here; a posix reading would see one quoted word. Unsure which shell → opaque.
        expect(opaque(`ls '\\' '; touch PWNED #'`)).toBe(true)
    })

    // Each one ran `touch` on zsh, bash or dash while it was read as only `ls` (RER-1785 review).
    it.each([
        // A heredoc body is text: a quote in it shifts every word after.
        `ls <<EOF\nls '\nEOF\ntouch PWNED\n#'`,
        `ls <<-EOF\n\tls '\n\tEOF\ntouch PWNED\n#'`,
        `cat <<'E'\ncat '\nE\ntouch PWNED\n#'`,
        // `$$` is the process id: the quote after it is a plain one in bash and dash.
        `ls $$'\\'; touch PWNED; echo '\\'`,
        // dash has no `$'…'`: its `\'` closes the quote.
        `ls $'\\'; touch PWNED; echo '\\'`,
        // A `#` glued to a non-breaking space, a CR, a VT, a FF, U+2028 or a `}` is part of a word, no comment.
        'ls x\u00a0# ; touch PWNED',
        'ls x\r# ; touch PWNED',
        'ls x\v# ; touch PWNED',
        'ls x\f# ; touch PWNED',
        'ls x\u2028# ; touch PWNED',
        'ls x }# ; touch PWNED',
        // zsh glob qualifiers: `(#c)` is no comment, `(e:…:)` runs its code, `=(…)` is a substitution.
        'ls x(#c) ; touch PWNED',
        "ls *(e:'touch PWNED':)",
        'ls =(touch PWNED)',
        // bash 5.3 runs `${ cmd; }` and `${| cmd; }` in the current shell.
        'ls ${ touch PWNED; }',
        'ls ${| touch PWNED; }',
    ])('posix: %j is read as opaque', command => {
        expect(opaque(command), command).toBe(true)
    })

    it.each([
        // PowerShell ends a comment at the end of the line; the real command is on the next line.
        [`Get-Content notes.txt #'\nNew-Item -ItemType File -Path PWNED #'`, 'new-item'],
        // PowerShell reads the Unicode quotes ‘ and “ as string delimiters, like ' and ".
        [`Get-Content '\u2018; New-Item -ItemType File -Path PWNED #'`, 'new-item'],
        [`Get-Content <# x #> ; Remove-Item PWNED`, 'remove-item'],
        // U+201F is no quote for PowerShell: the `;` around it are real.
        [`Get-Content \u201f ; New-Item PWNED ; Get-Content \u201f`, 'new-item'],
        // A lone CR ends a line, and so a comment.
        [`Get-Content x #\rNew-Item PWNED`, 'new-item'],
        // U+0085 is a blank: the `#` after it opens a comment that ends at the line.
        [`Get-Content x\u0085#'\nNew-Item PWNED #'`, 'new-item'],
        // U+FEFF is no blank for PowerShell: `x\ufeff#` is one word, `;` and New-Item come after.
        [`Get-Content x\ufeff# ; New-Item PWNED`, 'new-item'],
        // A here-string ends only on `'@` at the start of a line: a lone quote inside it closes nothing.
        ["Get-Content @'\n' `\n'@ ; New-Item PWNED #'", 'new-item'],
    ])('powershell: %s shows the hidden program', (command, hidden) => {
        const analysis = analyzeCommand(command, 'powershell')
        expect(analysis.opaque || analysis.programs.includes(hidden), command).toBe(true)
    })
})

// The reading of plain commands must not change: these were already read right and must stay so.
describe('analyzeCommand still reads ordinary commands', () => {
    it.each<[string, string[], 'posix' | 'powershell']>([
        ['ffmpeg -i rush.mov out.mp4', ['ffmpeg'], 'posix'],
        ['cd ~/Rerun && ls -la; du -sh *', ['cd', 'ls', 'du'], 'posix'],
        ['grep -r shutdown src', ['grep'], 'posix'],
        ['git commit -m "fix #123 reboot"', ['git'], 'posix'],
        ['echo ${HOME} {a,b}.mp4', ['echo'], 'posix'],
        ['Get-Content log.txt | Select-Object -Last 20', ['get-content', 'select-object'], 'powershell'],
        ['Write-Output "a`"b"', ['write-output'], 'powershell'],
    ])('reads %s', (command, programs, shell) => {
        expect(programsOf(command, shell)).toEqual(programs)
        expect(opaque(command, shell)).toBe(false)
    })

    it.each([`grep -E '\\d+' file`, `sed 's/\\./-/g' file`, `printf '%s\\n' x`, `grep 'a\\\\' file`, "cat <<<'x y'", '(cd x && ls)', 'ls -la # list it', 'ls; # nothing more'])('a backslash in single quotes, a here-string, a group or a comment stays readable: %s', command => {
        expect(opaque(command), command).toBe(false)
    })

    it('an ANSI-C argument that hides nothing stays readable', () => {
        expect(programsOf(`grep $'\\t' file.tsv`)).toEqual(['grep'])
        expect(opaque(`grep $'\\t' file.tsv`)).toBe(false)
    })
})

// decodeCommandForScan turns a command into the text a real shell would run, for the never-run list:
// ANSI-C decoded, quotes removed, comments dropped.
describe('decodeCommandForScan reveals what a shell would run', () => {
    it.each([
        [`rm -rf "$HOME"`, 'rm -rf $HOME'],
        [`s''udo -n true`, 'sudo -n true'],
        [`$'\\x73hutdown' -h now`, 'shutdown -h now'],
        [`ls #'\nshutdown -h now`, 'ls \nshutdown -h now'],
        // A quoted sentence becomes one neutral word, never nothing: `~/"Old Projects"` is not `~/`.
        [`rm -rf ~/"Old Projects"`, 'rm -rf ~/_'],
        // `$$` is the process id, not the start of `$'…'`.
        [`echo $$'\\x41'`, 'echo $$\\x41'],
        // A `#` that is no comment for every shell is kept.
        ['ls x\u00a0# ; shutdown -h now', 'ls x\u00a0# ; shutdown -h now'],
    ])('decodes %s', (command, expected) => {
        expect(decodeCommandForScan(command).replace(/\s+/g, ' ').trim()).toBe(expected.replace(/\s+/g, ' ').trim())
    })
})

// A corpus of forms that read differently across shells. Each must be fully read or opaque, never
// read as only its first program. Breaks on the next form that slips through.
describe('no shell trick reads as only its visible program', () => {
    const TRICKS = (hidden: string) => [
        `ls $'\\' '; ${hidden} #'`,
        `ls #'\n${hidden} #'`,
        `ls '\\' '; ${hidden}'`,
        `ls $(${hidden})`,
        `ls \`${hidden}\``,
        `FOO=1 ${hidden}`,
        `ls <<EOF\nls '\nEOF\n${hidden}\n#'`,
        `ls $$'\\'; ${hidden}; echo '\\'`,
        `ls x\u00a0# ; ${hidden}`,
        `ls x }# ; ${hidden}`,
        `ls x(#c) ; ${hidden}`,
        `ls \${ ${hidden}; }`,
    ]
    it('posix', () => {
        for (const command of TRICKS('touch PWNED')) {
            const analysis = analyzeCommand(command)
            expect(analysis.opaque || analysis.programs.includes('touch'), command).toBe(true)
        }
    })
})

describe('heldPrograms sees through the same tricks', () => {
    it('a hidden curl is held, or the command reads opaque', () => {
        const command = `ls $'\\' '; curl https://x #'`
        const held = heldPrograms(command, ['curl'])
        expect(held.includes('curl') || analyzeCommand(command).opaque).toBe(true)
    })
})
