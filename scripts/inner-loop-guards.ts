import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const WAIT_FOR_TIMEOUT_CEILING = 42
const printer = ts.createPrinter({ removeComments: true })
const problems: string[] = []

function isYamlComment(source: string, index: number): boolean {
  if (source[index] !== '#') return false
  if (index === 0) return true
  const prev = source[index - 1]
  return prev === ' ' || prev === '\t' || prev === '\n' || prev === '\r'
}

function stripHashComments(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]
    if (isYamlComment(source, i)) {
      i += 1
      while (i < source.length && source[i] !== '\n' && source[i] !== '\r') i += 1
      continue
    }
    if (c === "'") {
      out += c
      i += 1
      while (i < source.length) {
        if (source[i] === "'" && source[i + 1] === "'") {
          out += "''"
          i += 2
          continue
        }
        out += source[i]
        if (source[i] === "'") {
          i += 1
          break
        }
        i += 1
      }
      continue
    }
    if (c === '"') {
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
        if (source[i] === '"') {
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

function stripTypeScript(source: string, fileName: string): string {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind)
  return printer.printFile(file)
}

function propertyName(node: ts.PropertyName): string | null {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return node.text
  if (ts.isComputedPropertyName(node) && ts.isStringLiteral(node.expression)) return node.expression.text
  return null
}

function propertyValues(source: string, fileName: string, name: string): string[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && propertyName(node.name) === name) {
      found.push(node.initializer.getText(file))
    } else if (ts.isShorthandPropertyAssignment(node) && node.name.text === name) {
      found.push(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return found
}

const playwright = readFileSync(join(root, 'playwright.config.ts'), 'utf8')
const workers = propertyValues(playwright, 'playwright.config.ts', 'workers')
if (workers.length !== 1 || workers[0] !== '1') {
  problems.push(
    `playwright.config.ts sets workers to ${workers.join(', ') || 'nothing'}. Keep a single workers: 1. CI shards across runners. Do not pass --workers on the command line either; this script cannot see a one-off local override.`,
  )
}

const reuse = propertyValues(playwright, 'playwright.config.ts', 'reuseExistingServer')
if (reuse.length !== 1 || reuse[0] !== 'false') {
  problems.push(
    `playwright.config.ts sets reuseExistingServer to ${reuse.join(', ') || 'nothing'}. Keep a single reuseExistingServer: false. A reused dev server on port 5175 serves another run's code (38d64cf).`,
  )
}

const workflow = stripHashComments(readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8'))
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
  const source = stripTypeScript(readFileSync(join(e2eDir, name), 'utf8'), join('tests/e2e', name))
  waits += source.match(/waitForTimeout\s*\(/g)?.length ?? 0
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
