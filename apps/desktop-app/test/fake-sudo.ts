import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A `sudo` that behaves like the real one without a terminal: `-S -v` reads the password from stdin,
// one line per attempt, and keeps the credential for its parent process unless `-k` is there; any
// other call runs "as root" only with the credential of its parent, and fails the way `sudo -n` does.
export function fakeSudo(password: string) {
    const dir = mkdtempSync(join(tmpdir(), 'rerun-fake-sudo-'))
    writeFileSync(join(dir, 'expected'), password)
    writeFileSync(
        join(dir, 'sudo'),
        [
            '#!/bin/sh',
            'dir=$(dirname "$0")',
            'case " $* " in',
            '*" -v "*)',
            '  while IFS= read -r line; do',
            '    echo try >> "$dir/tries"',
            '    if [ "$line" = "$(cat "$dir/expected")" ]; then',
            '      case " $* " in *" -k "*) ;; *) : > "$dir/credential.$PPID" ;; esac',
            '      exit 0',
            '    fi',
            '  done',
            '  exit 1 ;;',
            'esac',
            '[ -e "$dir/credential.$PPID" ] || { echo "sudo: a password is required" >&2; exit 1; }',
            'echo "as root: $*"',
            '',
        ].join('\n'),
        { mode: 0o755 },
    )
    const tries = () => {
        try {
            return readFileSync(join(dir, 'tries'), 'utf8').split('\n').filter(Boolean).length
        } catch {
            return 0
        }
    }
    // `program` is the fake's absolute path, handed to the code as the sudo to run; `path` is a PATH
    // that finds it by name, for the command's own `sudo` calls.
    return { dir, path: `${dir}:/usr/bin:/bin`, program: join(dir, 'sudo'), tries }
}

// A `sudo` that keeps what its `-S` call reads, to check which one was run.
export function recordingSudo() {
    const dir = mkdtempSync(join(tmpdir(), 'rerun-recording-sudo-'))
    const record = join(dir, 'received')
    writeFileSync(join(dir, 'sudo'), ['#!/bin/sh', 'case " $* " in', `  *" -S "*) head -n1 > "${record}" ;;`, 'esac', 'exit 0', ''].join('\n'), { mode: 0o755 })
    const received = () => {
        try {
            return readFileSync(record, 'utf8').trim()
        } catch {
            return ''
        }
    }
    return { dir, received }
}
