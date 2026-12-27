import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { DICTIONARIES, formatTabTitle } from '@miorin/repo-atelier/react'
import { withKnobsLabels } from '@miorin/dsh-plugin-knobs-ui'
import { assertEightLocaleParity } from '@miorin/dsh-plugin-test-kit'
import { EARLY_PANEL_DICTIONARIES } from '../lib/client/early-panel-locales.js'
import { ENTRY_DICTIONARIES } from '../lib/client/entry-locales.js'
import { WORKBENCH_DICTIONARIES } from '../lib/client/workbench-locales.js'

const LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']
/** Modules that every page loads; the others load with the panel. */
const STARTUP = ['index.tsx', 'turn.ts', 'TurnTail.tsx', 'OutsideChanges.tsx', 'shortcuts.ts', 'WorkbenchEntry.tsx']

function read(names) {
  return names.map(name => readFileSync(fileURLToPath(new URL(`../src/client/${name}`, import.meta.url)), 'utf8')).join('\n')
}

/** A key without the plural category that a language may add. */
function base(key) {
  return key.replace(/\.(?:zero|one|two|few|many|other)$/u, '')
}

for (const [name, dictionaries, sources] of [
  ['entry', ENTRY_DICTIONARIES, STARTUP],
  ['workbench', WORKBENCH_DICTIONARIES, ['index.tsx', 'WorkbenchView.tsx']],
]) {
  test(`${name} copy covers every locale with the same keys and placeholders, apart from Repo Atelier's dictionaries`, () => {
    assertEightLocaleParity(dictionaries)
    for (const locale of LOCALES) {
      for (const key of Object.keys(dictionaries[locale])) {
        assert.equal(Object.hasOwn(DICTIONARIES[locale], key), false, `${locale} ${key} is also Repo Atelier's copy`)
      }
    }
  })

  test(`every ${name} key is referenced by the sources that use it`, () => {
    const text = read(sources)
    for (const key of Object.keys(dictionaries.en)) {
      assert.match(text, new RegExp(`['"]${key.replaceAll('.', '\\.')}['"]`, 'u'), key)
    }
  })
}

test("early panel copy equals Repo Atelier's own, with every plural form of each language", () => {
  const early = new Set(Object.keys(EARLY_PANEL_DICTIONARIES.en).map(base))
  for (const locale of LOCALES) {
    const own = Object.entries(DICTIONARIES[locale]).filter(([key]) => early.has(base(key)))
    assert.deepEqual(EARLY_PANEL_DICTIONARIES[locale], Object.fromEntries(own), locale)
  }
})

test('every text that shows before the panel loads is registered at startup', () => {
  const asked = new Set()
  const t = key => { asked.add(key); return key }
  const repository = {
    mode: 'repository', repositoryCount: 1, repoName: 'atelier', head: null, checkoutCount: 1, commitBased: false, changedCount: 2, ahead: 0, behind: 0,
  }
  for (const snapshot of [
    null, { mode: 'all', repositoryCount: 2 }, { mode: 'tiled', repositoryCount: 2 },
    { ...repository, head: { kind: 'detached' } }, { ...repository, head: { kind: 'unborn' } },
    { ...repository, checkoutCount: 2 }, { ...repository, checkoutCount: 2, commitBased: true },
  ]) formatTabTitle(snapshot, t, 'en')
  assert.equal(asked.size, 9, 'the tab title asks for every text it can show')
  const sources = read(STARTUP)
  for (const [, key] of sources.matchAll(/\bt\('([^']+)'/gu)) t(key)
  for (const [, key] of sources.matchAll(/formatPlural\(t, '([^']+)'/gu)) t(`${key}.other`)

  const startup = withKnobsLabels(Object.fromEntries(LOCALES.map(locale => [
    locale, { ...EARLY_PANEL_DICTIONARIES[locale], ...ENTRY_DICTIONARIES[locale] },
  ])))
  for (const locale of LOCALES) {
    assert.deepEqual([...asked].filter(key => !Object.hasOwn(startup[locale], key)), [], locale)
  }
})

test('every dictionary language has plugin metadata', () => {
  for (const locale of LOCALES) {
    const file = fileURLToPath(new URL(`../locale/${locale}.json`, import.meta.url))
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(typeof parsed.meta?.title, 'string', `${locale} title`)
    assert.notEqual(parsed.meta.title.trim(), '', `${locale} title`)
    assert.equal(parsed.meta.title, locale === 'zh' ? '版本工作台' : 'Repo Atelier', `${locale} title`)
    assert.equal(typeof parsed.meta?.description, 'string', `${locale} description`)
    assert.notEqual(parsed.meta.description.trim(), '', `${locale} description`)
  }
})

test('Chinese UI surfaces consistently use 版本工作台 with distinct sidebar and global shortcuts', () => {
  assert.equal(DICTIONARIES.zh['view.label'], '版本工作台')
  assert.equal(ENTRY_DICTIONARIES.zh['turn.openHint'], '打开版本工作台')
  assert.equal(ENTRY_DICTIONARIES.zh['turn.openSummary'], '打开版本工作台（+{added} −{deleted}）')
  assert.equal(ENTRY_DICTIONARIES.zh['workbench.navLabel'], '版本工作台')
  assert.equal(ENTRY_DICTIONARIES.zh['shortcut.toggle'], '切换右侧栏版本工作台')
  assert.equal(ENTRY_DICTIONARIES.zh['shortcut.workbench'], '切换全局版本工作台')
  assert.equal(ENTRY_DICTIONARIES.zh['shortcut.overview'], '切换版本工作台仓库栏')
  assert.equal(ENTRY_DICTIONARIES.zh['shortcut.tile'], '切换版本工作台平铺')
})
