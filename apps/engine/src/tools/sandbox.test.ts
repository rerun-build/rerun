import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-sandbox-'))

const { beforeAll, describe, expect, it } = await import('vitest')
const { mkdir, symlink, writeFile } = await import('node:fs/promises')
const { assertCommandAllowed, resolveInWorkspace, resolveWithin, resolveWithinReal } = await import('./sandbox.js')
const { workspaceDir } = await import('../config/paths.js')

const root = '/data/agents/a1/workspace'

describe('resolveWithin', () => {
    it.each([
        ['', root],
        ['.', root],
        ['notes.md', `${root}/notes.md`],
        ['a/../b.md', `${root}/b.md`],
        ['..notes.md', `${root}/..notes.md`],
        ['dir/..hidden/x', `${root}/dir/..hidden/x`],
        [`${root}/deep/file.txt`, `${root}/deep/file.txt`],
    ])('resolves %j inside the root', (path, expected) => {
        expect(resolveWithin(root, path)).toBe(expected)
    })

    it.each(['..', '../x', 'a/../../x', '/etc/passwd', '/data/agents/a1/workspace-other/x', '/data/agents/a1/.env'])('refuses %j', path => {
        expect(() => resolveWithin(root, path)).toThrow(`Path escapes the root: ${path}`)
    })
})

// A tree where every link leaves or stays inside a real root:
//   base/outside/secret.txt
//   base/root/inside/file.txt
//   base/root/link-out      -> base/outside
//   base/root/key-out       -> base/outside/secret.txt
//   base/root/link-in       -> base/root/inside/file.txt
//   base/root/dangling-out  -> base/outside/missing.txt
//   base/root/dangling-in   -> base/root/inside/missing.txt
//   base/root/loop-a        -> base/root/loop-b -> base/root/loop-a
//   base/rootlink           -> base/root
describe('resolveWithinReal', () => {
    const base = mkdtempSync(resolve(tmpdir(), 'rerun-sandbox-real-'))
    const outside = resolve(base, 'outside')
    const real = resolve(base, 'root')
    const rootlink = resolve(base, 'rootlink')

    beforeAll(async () => {
        await mkdir(outside, { recursive: true })
        await writeFile(resolve(outside, 'secret.txt'), 'secret')
        await mkdir(resolve(real, 'inside'), { recursive: true })
        await writeFile(resolve(real, 'inside/file.txt'), 'inside')
        await symlink(outside, resolve(real, 'link-out'))
        await symlink(resolve(outside, 'secret.txt'), resolve(real, 'key-out'))
        await symlink(resolve(real, 'inside/file.txt'), resolve(real, 'link-in'))
        await symlink(resolve(outside, 'missing.txt'), resolve(real, 'dangling-out'))
        await symlink(resolve(real, 'inside/missing.txt'), resolve(real, 'dangling-in'))
        await symlink(resolve(real, 'loop-b'), resolve(real, 'loop-a'))
        await symlink(resolve(real, 'loop-a'), resolve(real, 'loop-b'))
        await symlink(real, rootlink)
    })

    it.each(['link-out', 'link-out/secret.txt', 'key-out'])('refuses %j, a link that leaves the root', async path => {
        await expect(resolveWithinReal(real, path)).rejects.toThrow(`Path escapes the root: ${path}`)
    })

    it('refuses a tail that does not exist yet under a link that leaves the root', async () => {
        await expect(resolveWithinReal(real, 'link-out/new/file.txt')).rejects.toThrow('Path escapes the root: link-out/new/file.txt')
    })

    it('refuses a dangling link whose target would be outside the root', async () => {
        await expect(resolveWithinReal(real, 'dangling-out')).rejects.toThrow('Path escapes the root: dangling-out')
    })

    it('accepts a dangling link whose target would be inside the root', async () => {
        expect(await resolveWithinReal(real, 'dangling-in')).toBe(resolve(real, 'dangling-in'))
    })

    it('refuses a link loop', async () => {
        await expect(resolveWithinReal(real, 'loop-a')).rejects.toThrow()
    })

    it('returns the textual path for a link to a file inside the root', async () => {
        expect(await resolveWithinReal(real, 'link-in')).toBe(resolve(real, 'link-in'))
    })

    it('accepts a plain path, existing or not', async () => {
        expect(await resolveWithinReal(real, 'inside/file.txt')).toBe(resolve(real, 'inside/file.txt'))
        expect(await resolveWithinReal(real, 'new/deep/file.txt')).toBe(resolve(real, 'new/deep/file.txt'))
        expect(await resolveWithinReal(real, '')).toBe(real)
    })

    it('accepts a root that does not exist yet', async () => {
        const fresh = resolve(base, 'fresh-root')
        expect(await resolveWithinReal(fresh, 'a/b.txt')).toBe(resolve(fresh, 'a/b.txt'))
    })

    it('accepts an outgoing link itself when the last segment is not followed', async () => {
        expect(await resolveWithinReal(real, 'key-out', { followLast: false })).toBe(resolve(real, 'key-out'))
        expect(await resolveWithinReal(real, 'link-out', { followLast: false })).toBe(resolve(real, 'link-out'))
        await expect(resolveWithinReal(real, 'link-out/secret.txt', { followLast: false })).rejects.toThrow('Path escapes the root')
    })

    it('works when the root itself is a link', async () => {
        expect(await resolveWithinReal(rootlink, 'inside/file.txt')).toBe(resolve(rootlink, 'inside/file.txt'))
        expect(await resolveWithinReal(rootlink, 'link-in')).toBe(resolve(rootlink, 'link-in'))
        await expect(resolveWithinReal(rootlink, 'link-out/secret.txt')).rejects.toThrow('Path escapes the root: link-out/secret.txt')
    })

    it('keeps the textual message for a path that climbs out', async () => {
        await expect(resolveWithinReal(real, '../x')).rejects.toThrow('Path escapes the root: ../x')
        await expect(resolveWithinReal(real, outside)).rejects.toThrow(`Path escapes the root: ${outside}`)
    })
})

describe('resolveInWorkspace', () => {
    it('anchors on the agent workspace', async () => {
        expect(await resolveInWorkspace('a1', 'x.md')).toBe(resolve(workspaceDir('a1'), 'x.md'))
        await expect(resolveInWorkspace('a1', '../.env')).rejects.toThrow(/escapes the root/)
    })
})

describe('assertCommandAllowed', () => {
    it.each(['rm -rf /', 'sudo rm -rf / ', 'mkfs.ext4 /dev/sda1', 'shutdown -h now', 'halt', 'sudo poweroff', 'systemctl poweroff', 'sudo systemctl kexec', 'init 0', 'telinit 6', 'echo o > /proc/sysrq-trigger', 'dd if=/dev/zero of=/dev/sda', ':(){ :|:& };:', 'chown -R / nobody'])('blocks %j', command => {
        expect(() => assertCommandAllowed(command)).toThrow(`Command blocked by policy: ${command}`)
    })

    it.each(['ls -la', 'rm -rf ./build', 'rm -rf /tmp/scratch', 'npm run build', 'git status', 'curl -s https://example.com', 'sudo reboot'])('allows %j', command => {
        expect(() => assertCommandAllowed(command)).not.toThrow()
    })

    // A best-effort denylist, not a boundary: these are pinned so a change to it is deliberate.
    it.each(['rm -fr /', 'rm -r -f /', 'rm -rf /*', 'dd of=/dev/sda if=/dev/zero'])('does not catch the rewritten form %j', command => {
        expect(() => assertCommandAllowed(command)).not.toThrow()
    })

    it('blocks any command merely mentioning a power verb', () => {
        expect(() => assertCommandAllowed('cat shutdown.txt')).toThrow(/blocked by policy/)
    })

    it('names the word it matched', () => {
        expect(() => assertCommandAllowed('sudo poweroff')).toThrow(/\nMatched: poweroff$/)
    })

    // RER-1586: two Telegram replies about a trading halt never left.
    it.each([
        "python3 tg_day.py send 29 1797870512 900066608 900066608 private <<'EOF'\nDAY | TVGN — PASS. $2.75 halt-up reported 9:39, received 11:28:32.\nEOF",
        "python3 tg_day.py send 44 1797872740 900066608 900066608 private <<'EOF'\nDAY | TVGN — PASS. Dec 21’s 9:39 AM ET halt alert at $2.75 arrived at 12:05 PM.\nEOF",
        'cat > note.md <<EOF\nThe server shutdown is planned.\nEOF',
        'python3 notify.py --text "market halt at open"',
        "git commit -m 'stop the halt loop'",
        'python3 notify.py --text="market halt at open"',
        'MSG="halt at 9:39" python3 send.py',
        "MSG='TVGN halt-up at 9:39'\npython3 tg_day.py send 29 \"$MSG\"",
        "python3 tg_day.py send 29 <<'EOF'\nThe exec team confirmed the halt at 9:39.\nEOF",
        "./notify.sh 29 <<'EOF'\nTVGN halt at 9:39\nEOF",
        "cat notes-exec.md <<'EOF'\nhalt price\nEOF",
        'cat <<A <<-B\nhalt one\nA\n\tshutdown two\n\tB\necho done',
        "python3 notify.py --text $'market halt\\nat open'",
    ])('reads text given as data as data %j', command => {
        expect(() => assertCommandAllowed(command)).not.toThrow()
    })

    it.each([
        "bash <<'EOF'\nhalt\nEOF",
        'sh -c "shutdown now"',
        'echo halt | sh',
        "ssh box 'sudo halt'",
        '"halt"',
        "cat <<'EOF' > x\ntext\nEOF\nhalt",
        "python3 x.py <<'EOF'; poweroff\nbody\nEOF",
        'echo "$(shutdown now)"',
        'echo "`halt` now"',
        'cat <<EOF\nwe $(halt) here\nEOF',
        'cat <<< hello\nhalt',
        'python3 x.py <<< "note"\nshutdown -h now',
        'echo $((1<<n))\nhalt',
        'cat <<EOF.x\nbody\nEOF.x\nhalt',
        "cat <<'EOF'\nno end line\nhalt",
        "echo a='x ' ; halt ; echo ' y'",
        "echo $'x\\' ' ; halt ; echo ' y'",
        'echo hi\n"halt"',
        'if true; then "halt"; fi',
        '{ "halt"; }',
        'FOO=1 "halt"',
        'timeout 5 "shutdown" now',
        'systemctl "poweroff"',
        'echo c > "/proc/sysrq-trigger"',
        'echo "halt" | /bin/sh',
        "su -c 'halt now'",
        "trap 'halt now' EXIT",
        "watch 'halt now'",
        "env -S 'shutdown now'",
        "find . -exec sh -c 'halt now' \\;",
        'python3 -c "import os; os.system(\'shutdown now\')"',
        "python3 - <<'EOF'\nimport os\nos.system('shutdown now')\nEOF",
        "node -e 'require(\"child_process\").execSync(\"halt now\")'",
    ])('still blocks text a shell runs %j', command => {
        expect(() => assertCommandAllowed(command)).toThrow('Command blocked by policy')
    })

    // RER-2120: a script that closed its own local HTTP server was refused as a machine shutdown.
    it.each([
        "python3 -I -B - <<'PY'\nimport http.server, threading\nserver = http.server.HTTPServer(('127.0.0.1', 0), http.server.SimpleHTTPRequestHandler)\nthreading.Thread(target=server.serve_forever).start()\nserver.shutdown()\nserver.server_close()\nPY",
        "python3 - <<'PY'\nthreading.Thread(target=server.shutdown).start()\nPY",
        "python3 - <<'PY'\nget_server().shutdown()\nPY",
        "python3 - <<'PY'\npools[0].shutdown(wait=True)\nPY",
        "python3 -c 'import logging; logging.shutdown()'",
        "node -e 'sdk.shutdown()'",
        "node -e 'sdk?.shutdown()'",
        "perl -e '$socket->shutdown(2)'",
        "ruby -e 'server&.shutdown'",
    ])('allows a method named like a power verb %j', command => {
        expect(() => assertCommandAllowed(command)).not.toThrow()
    })

    it.each([
        'sudo shutdown now',
        '/sbin/shutdown',
        './shutdown',
        '../../sbin/shutdown now',
        'true && shutdown now',
        'true; shutdown now',
        "bash -c 'true; /sbin/shutdown now'",
        'systemctl start poweroff.target',
        "python3 -c \"import subprocess; subprocess.run(['shutdown', 'now'])\"",
        "python3 - <<'PY'\nimport os\nserver.shutdown()\nos.system('/sbin/shutdown now')\nPY",
    ])('still blocks the machine shutdown %j', command => {
        expect(() => assertCommandAllowed(command)).toThrow(/\nMatched: (?:shutdown|poweroff)$/)
    })

    it.each(['echo "halt now" | x|/bin/sh', 'sh x sh -c "halt now"', 'bash x\n-c "halt now"', 'env x env -S "halt now"', 'sudo x | sudo y|/usr/bin/bash "halt now"'])('blocks text handed on past another word or pipe %j', command => {
        expect(() => assertCommandAllowed(command)).toThrow('Command blocked by policy')
    })

    it.each(['echo "halt now" | x', 'echo "halt now" | shx', 'shx -c "halt now"', 'env x; -S "halt now"'])('still reads a quoted sentence as data %j', command => {
        expect(() => assertCommandAllowed(command)).not.toThrow()
    })

    it('reads a long command in one pass', () => {
        for (const command of [`${'|'.repeat(100_000)}\n`, 'sh '.repeat(33_000), 'env '.repeat(25_000), 'sh -'.repeat(25_000)]) {
            const started = performance.now()
            assertCommandAllowed(command)
            expect(performance.now() - started).toBeLessThan(250)
        }
    })
})
