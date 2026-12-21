import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const WAIT_FOR_TIMEOUT_CEILING = 42

function stripComments(source: string, slashComments: boolean, hashComments: boolean): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]
    const d = source[i + 1]
    if (slashComments && c === '/' && d === '/') {
      i += 2
      while (i < source.length && source[i] !== '\n') i += 1
      continue
    }
    if (slashComments && c === '/' && d === '*') {
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n'
        i += 1
      }
      i += 2
      continue
    }
    if (hashComments && c === '#') {
      while (i < source.length && source[i] !== '\n') i += 1
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c
      out += c
      i += 1
      while (i < source.length) {
        if (source[i] === '\\') {
          out += source[i]
          i += 1
          if (i < source.length) {
            out += source[i]
            i += 1
          }
          continue
        }
        out += source[i]
        if (source[i] === quote) {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    out += c
    i += 1
  }
  return out
}

function readStripped(relativePath: string, slashComments: boolean, hashComments: boolean): string {
  return stripComments(readFileSync(join(root, relativePath), 'utf8'), slashComments, hashComments)
}

function assignments(source: string, name: string): string[] {
  const found: string[] = []
  const pattern = new RegExp(`(?:^|[^\\w$])${name}\\s*:\\s*([^\\s,;]+)`, 'g')
  for (const match of source.matchAll(pattern)) {
    const value = match[1]
    if (value !== undefined) found.push(value)
  }
  return found
}

const problems: string[] = []

const playwright = readStripped('playwright.config.ts', true, false)
const workers = assignments(playwright, 'workers')
if (workers.length !== 1 || workers[0] !== '1') {
  problems.push(
    `playwright.config.ts sets workers to ${workers.join(', ') || 'nothing'}. Keep a single workers: 1. CI shards across runners. Do not pass --workers on the command line either; this script cannot see a one-off local override.`,
  )
}

const reuse = assignments(playwright, 'reuseExistingServer')
if (reuse.length !== 1 || reuse[0] !== 'false') {
  problems.push(
    `playwright.config.ts sets reuseExistingServer to ${reuse.join(', ') || 'nothing'}. Keep a single reuseExistingServer: false. A reused dev server on port 5175 serves another run's code (38d64cf).`,
  )
}

const workflow = readStripped('.github/workflows/ci.yml', false, true)
if (/--workers\b/.test(workflow)) {
  problems.push(
    '.github/workflows/ci.yml contains --workers. Remove it. The e2e job already shards across runners, and workers stays 1.',
  )
}

let waits = 0
const e2eDir = join(root, 'tests', 'e2e')
for (const entry of readdirSync(e2eDir, { recursive: true })) {
  const name = entry.toString()
  if (!name.endsWith('.ts')) continue
  const source = stripComments(readFileSync(join(e2eDir, name), 'utf8'), true, false)
  waits += source.split('waitForTimeout(').length - 1
}
if (waits > WAIT_FOR_TIMEOUT_CEILING) {
  problems.push(
    `tests/e2e has ${waits} waitForTimeout( calls. The ceiling is ${WAIT_FOR_TIMEOUT_CEILING}. Wait with a Playwright expect on a locator, which retries, or assert a viewer-visible fact that stays true. A fixed sleep flaked CI in 541dc3f, b01947e, and run 49492060887.`,
  )
}

if (problems.length > 0) {
  for (const problem of problems) console.error(problem)
  process.exit(1)
}

console.log('inner-loop guards ok')
