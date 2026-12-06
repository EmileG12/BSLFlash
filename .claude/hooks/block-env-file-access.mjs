#!/usr/bin/env node
// PreToolUse(Bash|PowerShell) gate: Claude Code never touches a .env file in a shell
// command. `.claude/settings.json` already denies Read/Edit on `.env` and `.env.*`, but
// permission path rules only bind the file tools -- `cat .env.local`, `Get-Content
// .env.backup.prod`, or `node --env-file=.env.backup.prod ...` would still go through the
// shell. These files hold the Supabase anon key, production DB URLs, service-role keys and
// backup passwords; the user creates, fills and uses them, never the agent.
//
// Matches any token that is `.env` or starts with `.env.` (optionally ending in a glob `*`),
// preceded by start-of-string, whitespace, a quote, `=`, a path separator, or a redirect/
// pipe character. So `.env.local`, "./.env", `--env-file=.env.backup.prod` and `.env*` are
// caught; `process.env.FOO` and `import.meta.env` are not (the `.env` there follows a word
// character). The raw command is matched, NOT a quote-stripped copy: `cat ".env.local"` must
// still be denied.
//
// Also denies a `*.local` glob, since `.gitignore`'s `*.local` rule is what covers `.env.local`.
//
// Exception: the command is split into ;/&&/|| segments, and a `git ... commit` segment is
// matched with its quoted text and heredoc bodies stripped (lib/stripQuoted.mjs), so a
// commit message can mention these files. Every other segment, including one chained after
// the commit (`git commit -m x && cat .env.local`), is still matched raw.
//
// Deliberately a regex heuristic, not a shell parser -- same tradeoff as the other hooks
// here. It catches the ordinary shape of these commands, not adversarial spellings.

import { readFileSync } from 'node:fs'
import { stripQuoted } from './lib/stripQuoted.mjs'

function allow() {
  process.exit(0)
}

function deny(reason) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  )
  process.exit(0)
}

const ENV_FILE = /(?:^|[\s"'`=/\\:<>|(])\.env(?:\.[\w.-]+)?\*?(?=$|[\s"'`;|&)<>,:}#])/
const LOCAL_GLOB = /(?:^|[\s"'`=/\\])\*\.local\b/
const GIT_COMMIT = /^\s*git\b.*\bcommit\b/

// Splits on top-level ;/&&/||. Not quote-aware -- same tradeoff as the other hooks here.
function splitSegments(command) {
  return command
    .split(/\s*(?:&&|\|\||;)\s*/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
}

let payload
try {
  payload = JSON.parse(readFileSync(0, 'utf8') || '{}')
} catch {
  allow()
}

const command = payload?.tool_input?.command ?? ''

const namesEnvFile = splitSegments(command).some((segment) => {
  const text = GIT_COMMIT.test(segment) ? stripQuoted(segment) : segment
  return ENV_FILE.test(text) || LOCAL_GLOB.test(text)
})

if (namesEnvFile) {
  deny(
    'This command references a .env file. Claude never reads, writes, prints or runs with ' +
      '.env files in this repo (they hold DB URLs, service-role keys and passwords). Give the ' +
      'user the command to run in their own terminal instead.',
  )
}

allow()
