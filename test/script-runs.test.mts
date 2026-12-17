import test from 'node:test'
import assert from 'node:assert/strict'

import { scriptRuns } from '../lib/client/script-runs.js'

test('scriptRuns splits user names by script and folds neutral characters into neighbors', () => {
  assert.deepEqual(scriptRuns(''), [])
  assert.deepEqual(scriptRuns('main'), [{ text: 'main', script: 'alphabetic' }])
  assert.deepEqual(scriptRuns('前端'), [{ text: '前端', script: 'cjk' }])
  assert.deepEqual(scriptRuns('my-app 前端'), [
    { text: 'my-app ', script: 'alphabetic' },
    { text: '前端', script: 'cjk' },
  ])
  assert.deepEqual(scriptRuns('123'), [{ text: '123', script: 'other' }])
  assert.deepEqual(scriptRuns('12-fix'), [{ text: '12-fix', script: 'alphabetic' }])
})
