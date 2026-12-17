import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { DICTIONARIES } from '@miorin/repo-atelier/react'
import { ENTRY_DICTIONARIES } from '../lib/client/entry-locales.js'

const LOCALES = ['zh', 'en', 'ja', 'es', 'fr', 'de', 'ru', 'pt']

/** The `{name}` placeholders one text declares, sorted. */
function placeholders(text) {
  return [...text.matchAll(/\{(\w+)\}/gu)].map(match => match[1]).sort()
}

test('entry copy covers every locale with the same keys and placeholders, apart from the panel dictionaries', () => {
  const keys = Object.keys(ENTRY_DICTIONARIES.en).sort()
  for (const locale of LOCALES) {
    const entry = ENTRY_DICTIONARIES[locale]
    assert.deepEqual(Object.keys(entry).sort(), keys, `${locale} keys`)
    for (const key of keys) {
      assert.notEqual(entry[key].trim(), '', `${locale} ${key}`)
      assert.deepEqual(placeholders(entry[key]), placeholders(ENTRY_DICTIONARIES.en[key]), `${locale} ${key}`)
      assert.equal(Object.hasOwn(DICTIONARIES[locale], key), false, `${locale} ${key} is also panel copy`)
    }
  }
})

test('every entry key is referenced by the plugin sources', () => {
  const sources = ['index.tsx', 'turn.ts', 'TurnTail.tsx', 'shortcuts.ts', 'WorkbenchView.tsx']
    .map(name => readFileSync(fileURLToPath(new URL(`../src/client/${name}`, import.meta.url)), 'utf8'))
    .join('\n')
  for (const key of Object.keys(ENTRY_DICTIONARIES.en)) {
    assert.match(sources, new RegExp(`['"]${key.replaceAll('.', '\\.')}['"]`, 'u'), key)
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
