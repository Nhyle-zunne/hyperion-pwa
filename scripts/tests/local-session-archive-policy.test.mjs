import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

test('saved session upload remains local and never starts a network check', async () => {
  const source = await readFile(new URL('../../src/lib/sessionArchive.ts', import.meta.url), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  const exports = {}
  let networkChecks = 0
  const environment = {
    exports, require: (name) => {
      if (name.endsWith('/cloudProgressAccess')) return { canSyncCloudProgress: () => true }
      if (name.endsWith('/localProgressIdentity')) return { canReadLocalProgress: () => true }
      if (name.endsWith('/supabase')) return { supabase: { functions: {} } }
      return {}
    },
    navigator: { get onLine() { networkChecks++; return true } },
    localStorage: { getItem: () => '11111111-1111-4111-8111-111111111111' },
    Date, Promise, Map, Set, console
  }
  vm.runInNewContext(compiled, environment, { filename: 'sessionArchive.ts' })
  await exports.syncSessionArchives('11111111-1111-4111-8111-111111111111', ['saved-offline-session'])
  assert.equal(networkChecks, 0, 'Cloud uploads must not run for newly saved encrypted local sessions')
})
