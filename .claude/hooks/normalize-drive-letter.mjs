#!/usr/bin/env node
// PreToolUse(Bash) rewrite: forces the shell to re-resolve its own cwd to the canonical
// uppercase-drive-letter form before every command runs.
//
// Why this exists: Git Bash's /c/... mount form makes Node's process.cwd() come back
// lowercase ("c:\..."), but Vite's dependency optimizer resolves the same directory via
// a native realpath call that always returns the uppercase form ("C:\..."). Node's module
// cache is keyed on the literal path string, so those two casings load as two independent
// copies of a package -- this is exactly how Vitest ended up with two disconnected copies
// of its own internal suite-tracking state and crashed every test file with "Vitest failed
// to find the current suite", even though the dependency, the code, and the test files
// were all otherwise correct. A normal terminal (PowerShell, cmd) always starts upper-case,
// so this only ever bites when Bash itself is the one typing the path.
//
// A regex rewrite of a literal "cd /c/..." in the command text was tried first and doesn't
// work: once a Bash session's cwd is already set, the harness tracks it internally and
// later commands in that session carry no "cd" text at all for a hook to rewrite -- the
// lowercase cwd persists as process state, not as text. Forcing `cd "$(pwd -W)"` re-resolves
// the *current* cwd (whatever it is) to its canonical uppercase form via Git Bash's own
// `pwd -W`, before anything else in the command runs -- this fixes it regardless of how the
// session arrived at a lowercase-rooted cwd, and is a no-op (one cheap subshell) otherwise.
//
// Scope: project-level only, by the user's explicit choice (see /grilling session) -- this
// is a Windows + Git Bash + Claude Code interaction, not anything about SignStack's code,
// but the user chose to scope the fix to this repo's .claude/settings.json rather than their
// user-level settings.

import { readFileSync } from 'node:fs'

function allow() {
  process.exit(0)
}

let payload
try {
  payload = JSON.parse(readFileSync(0, 'utf8') || '{}')
} catch {
  allow()
}

const toolInput = payload?.tool_input ?? {}
const command = toolInput.command ?? ''

if (!command) {
  allow()
}

console.log(
  JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
      permissionDecisionReason:
        'Prefixed a cwd re-resolve to the canonical uppercase drive letter, to avoid a ' +
        "path-casing split in Node's module cache (see comment in normalize-drive-letter.mjs).",
      updatedInput: {
        ...toolInput,
        command: `cd "$(pwd -W)" && ${command}`,
      },
    },
  }),
)
process.exit(0)
