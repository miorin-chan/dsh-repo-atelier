import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { byLabel, bySel, byText, startDemoConversation, type Page, type Pilot, type SceneContext, type ShotLocale } from '@miorin/dsh-plugin-shots'

const git = promisify(execFile)
const messages = (locale: ShotLocale) => locale === 'zh' ? {
  baseMsg: '初始化发布检查清单',
  topicMsg: '补充深色主题与键盘核对',
  mainMsg: '补充截图归档说明',
  mergeMsg: '合并深色主题与键盘核对',
} : {
  baseMsg: 'Initialize release checklist',
  topicMsg: 'Add dark theme and keyboard checks',
  mainMsg: 'Document screenshot archive',
  mergeMsg: 'Merge dark theme and keyboard checks',
}
const themeFile = 'src/theme.ts'
const checklistFile = 'release-checklist.md'
const notesFile = 'docs/release-notes.md'
const screenshotsFile = 'docs/screenshots.md'

const checklistBase = (locale: ShotLocale) => locale === 'zh'
  ? '# 发布检查\n\n- 核对发布说明\n- 检查浅色主题\n'
  : '# Release checklist\n\n- Review the release notes\n- Check the light theme\n'
const checklistTopic = (locale: ShotLocale) => locale === 'zh'
  ? '# 发布检查\n\n- 核对发布说明\n- 检查浅色与深色主题\n- 用键盘走查主要操作\n'
  : '# Release checklist\n\n- Review the release notes\n- Check light and dark themes\n- Walk through key actions with the keyboard\n'
const themeBase = [
  'export interface SurfaceTokens {',
  '  readonly background: string',
  '  readonly border: string',
  '  readonly contrastMin: number',
  '}',
  '',
  'export const lightSurface: SurfaceTokens = {',
  "  background: '#ffffff',",
  "  border: '#e5e7eb',",
  '  contrastMin: 3.0,',
  '}',
  '',
].join('\n')
const themeTopic = [
  'export interface SurfaceTokens {',
  '  readonly background: string',
  '  readonly border: string',
  '  readonly contrastMin: number',
  '}',
  '',
  'export const lightSurface: SurfaceTokens = {',
  "  background: '#ffffff',",
  "  border: '#e5e7eb',",
  '  contrastMin: 4.5,',
  '}',
  '',
  'export const darkSurface: SurfaceTokens = {',
  "  background: '#16171a',",
  "  border: '#2c2f36',",
  '  contrastMin: 4.5,',
  '}',
  '',
].join('\n')
const notesBase = (locale: ShotLocale) => locale === 'zh'
  ? '# 发布说明\n\n- 汇总本次改动与验证记录\n'
  : '# Release notes\n\n- Summarize this change and verification record\n'
const notesTopic = (locale: ShotLocale) => locale === 'zh'
  ? '# 发布说明\n\n- 汇总本次改动与验证记录\n- 补充深色模式对比度与键盘走查项\n'
  : '# Release notes\n\n- Summarize this change and verification record\n- Add dark-mode contrast and keyboard walkthrough items\n'
const screenshotsMain = (locale: ShotLocale) => locale === 'zh'
  ? '# 截图归档\n\n- 浅色与深色截图同尺寸配对存放\n'
  : '# Screenshot archive\n\n- Light and dark screenshots are stored paired at the same size\n'

const guide = bySel('button[data-sidebar-right-guide-entry="vcs"]')
const panel = bySel('.vcs-root')

async function openGuide(page: Page, context: SceneContext) {
  const sidebar = byLabel(context.pick('打开右侧边栏', 'Open right sidebar'))
  if (!(await page.eval(`Boolean(${guide})`))) {
    await page.waitFor(`Boolean(${sidebar})`)
    assert.equal(typeof await page.click(sidebar), 'object', 'Could not open the right sidebar')
  }
  await page.waitFor(`(() => {
    const card = ${guide}
    const rect = card?.getBoundingClientRect()
    return card?.innerText.includes(${JSON.stringify(context.pick('提交历史', 'commit history'))}) && rect.top >= 0 && rect.bottom <= innerHeight
      && rect.right <= innerWidth - 4
  })()`)
}

const pilot: Pilot = {
  locales: ['zh', 'en'],
  async seed({ workspace }, context) {
    const locale = context.locale
    const { baseMsg, topicMsg, mainMsg, mergeMsg } = messages(locale)
    const baseEnv = {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_AUTHOR_NAME: 'Release Studio',
      GIT_AUTHOR_EMAIL: 'studio@example.invalid',
      GIT_COMMITTER_NAME: 'Release Studio',
      GIT_COMMITTER_EMAIL: 'studio@example.invalid',
    }
    const run = (args: string[], date = '2025-09-18T09:30:00Z') =>
      git('git', args, { cwd: workspace, env: { ...baseEnv, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, timeout: 10_000 })
    // Both themes use the same workspace and never mutate it through the UI.
    if (await run(['rev-parse', '--verify', 'HEAD']).then(() => true, () => false)) return
    await mkdir(join(workspace, 'src'), { recursive: true })
    await mkdir(join(workspace, 'docs'), { recursive: true })
    await run(['init', '--initial-branch=main'])

    await writeFile(join(workspace, checklistFile), checklistBase(locale))
    await writeFile(join(workspace, themeFile), themeBase)
    await writeFile(join(workspace, notesFile), notesBase(locale))
    await run(['add', '.'])
    await run(['-c', 'commit.gpgsign=false', 'commit', '-m', baseMsg], '2025-09-18T09:30:00Z')

    await run(['checkout', '-b', 'feat/dark'])
    await writeFile(join(workspace, checklistFile), checklistTopic(locale))
    await writeFile(join(workspace, themeFile), themeTopic)
    await writeFile(join(workspace, notesFile), notesTopic(locale))
    await run(['add', '.'])
    await run(['-c', 'commit.gpgsign=false', 'commit', '-m', topicMsg], '2025-09-18T10:15:00Z')

    await run(['checkout', 'main'])
    await writeFile(join(workspace, screenshotsFile), screenshotsMain(locale))
    await run(['add', screenshotsFile])
    await run(['-c', 'commit.gpgsign=false', 'commit', '-m', mainMsg], '2025-09-18T10:40:00Z')

    await run(['-c', 'commit.gpgsign=false', 'merge', '--no-ff', 'feat/dark', '-m', mergeMsg], '2025-09-18T11:05:00Z')
    await writeFile(join(workspace, checklistFile), `${checklistTopic(locale)}- ${locale === 'zh' ? '截图随发布说明归档' : 'Archive screenshots with the release notes'}\n`)
  },
  scenes: [
    {
      id: 'entry',
      async capture(page, context) {
        await startDemoConversation(page, context.locale)
        await openGuide(page, context)
        const guideText = context.pick('工作改动、diff 与提交历史。', 'Working changes, diffs, and commit history.')
        const witness = await page.waitFor(`(() => {
          const card = ${guide}
          const text = card?.innerText
          return text?.includes(${JSON.stringify(guideText)}) && { title: text.split('\\n')[0], description: ${JSON.stringify(guideText)} }
        })()`)
        return { finder: guide, padding: 8, witness }
      },
    },
    {
      id: 'main',
      async capture(page, context) {
        // Keep the establishing shot at the same 0.8 display scale as the other README figures.
        await page.session.send('Emulation.setDeviceMetricsOverride', {
          width: 1000, height: 900, deviceScaleFactor: 1, mobile: false,
        })
        const { baseMsg, topicMsg, mainMsg, mergeMsg } = messages(context.locale)
        if (!(await page.eval(`(${guide})?.innerText.includes(${JSON.stringify(context.pick('提交历史', 'commit history'))})`))) {
          await startDemoConversation(page, context.locale)
          await openGuide(page, context)
        }
        assert.equal(typeof await page.click(guide), 'object', 'Could not select Version Control')
        const fullscreen = byLabel(context.pick('全屏', 'Fullscreen'))
        await page.waitFor(`Boolean(${panel})`)
        if (await page.eval(`Boolean(${fullscreen})`)) await page.click(fullscreen)
        const row = byText(mergeMsg, '.vcs-timeline-row')
        await page.waitFor(`Boolean(${row})`)
        assert.equal(typeof await page.click(row), 'object', 'Could not select the merge commit')
        // File heads carry their path in the row key (`<group>|<path>`); their tooltip is the host's, not `title`.
        const fileRow = bySel(`.vcs-tree-file-head[data-row-key$="|${themeFile}"]`)
        await page.waitFor(`Boolean(${fileRow})`)
        if (!(await page.eval(`Boolean(document.querySelector('.vcs-tree-file[data-open="true"] .vcs-tree-file-head[data-row-key$="|${themeFile}"]'))`))) {
          assert.equal(typeof await page.click(fileRow), 'object', 'Could not open src/theme.ts')
        }
        const witness = await page.waitFor(`(() => {
          const root = ${panel}
          const selected = root?.querySelector('.vcs-timeline-row[aria-current="true"] .vcs-timeline-title')?.innerText
          const history = [...root.querySelectorAll('.vcs-timeline-row .vcs-timeline-title')].map(el => el.innerText)
          const pathOf = el => el?.dataset.rowKey?.replace(/^[^|]*\\|/, '')
          const files = [...root.querySelectorAll('.vcs-tree-file-head')].map(pathOf)
          const openFile = pathOf(root.querySelector('.vcs-tree-file[data-open="true"] .vcs-tree-file-head'))
          const lines = [...root.querySelectorAll('.vcs-diff-add .vcs-diff-text, .vcs-diff-del .vcs-diff-text')].map(el => el.textContent.trim())
          if (selected !== ${JSON.stringify(mergeMsg)}
            || !history.includes(${JSON.stringify(topicMsg)})
            || !history.includes(${JSON.stringify(mainMsg)})
            || !history.includes(${JSON.stringify(baseMsg)})
            || files.length !== 3 || openFile !== ${JSON.stringify(themeFile)}
            || !lines.includes('export const darkSurface: SurfaceTokens = {')) return false
          return { history, selected, files, openFile, changedLines: lines }
        })()`)
        const lastTimeline = `[...document.querySelectorAll('.vcs-timeline-row')].at(-1) ?? null`
        const lastTreeFile = `[...document.querySelectorAll('.vcs-tree-file')].at(-1) ?? null`
        return {
          finder: panel,
          frame: [bySel('.vcs-sidebar > .vcs-column-head'), lastTimeline, lastTreeFile],
          padding: 6,
          witness,
        }
      },
    },
  ],
}

export default pilot
