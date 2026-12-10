// 端到端核验（生产版 Chromium + 生产构建产物）：
// 1. 冷载运营概览不传输工作台独立资源，额外脚本请求为 0、无失败请求；
// 2. 书签路径 /report、/fault 直接可开；
// 3. RG-31 确认 → 自动受理故障核查；F-31 原故障单独确认；两者状态各自为已确认；
// 4. 未确认 RG-33 不受理；补齐幂等且不覆写原 F-31；
// 5. 动作名称与回执各归各记录；刷新/重开后状态保持，可从原报告核对已生成的受理。
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

import { launchChrome, waitFor } from './cdp.mjs'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist')
const PORT = Number(process.env.E2E_PORT ?? 4173)
const BASE = `http://127.0.0.1:${PORT}`

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
}

function startServer() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const url = new URL(req.url, BASE)
      let pathname = decodeURIComponent(url.pathname)
      if (pathname === '/') pathname = '/index.html'
      const filePath = normalize(join(ROOT, pathname))
      if (!filePath.startsWith(ROOT)) {
        res.writeHead(403).end()
        return
      }
      try {
        const content = await readFile(filePath)
        res.writeHead(200, { 'content-type': MIME[extname(filePath)] ?? 'application/octet-stream' })
        res.end(content)
      } catch {
        // SPA 回退，书签路径 /fault、/report 由前端路由接管
        const index = await readFile(join(ROOT, 'index.html'))
        res.writeHead(200, { 'content-type': MIME['.html'] })
        res.end(index)
      }
    })
    server.listen(PORT, '127.0.0.1', () => resolve(server))
  })
}

function attachNetwork(page) {
  const requests = []
  const failed = []
  const responses = []
  page.on('Network.requestWillBeSent', (params) => {
    requests.push({ url: params.request.url, type: params.type })
  })
  page.on('Network.loadingFailed', (params) => {
    failed.push({ requestId: params.requestId, error: params.errorText })
  })
  page.on('Network.responseReceived', (params) => {
    responses.push({ url: params.response.url, status: params.response.status, type: params.type })
  })
  return {
    requests,
    failed,
    responses,
    scriptRequests: () => requests.filter((item) => item.type === 'Script'),
    failedResponses: () => responses.filter((item) => item.status >= 400),
    reset() {
      requests.length = 0
      failed.length = 0
      responses.length = 0
    },
  }
}

const results = []
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail })
  console.log(`${condition ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}

async function setInput(page, testid, value) {
  await page.eval(`
    (() => {
      const el = document.querySelector('[data-testid="${testid}"]')
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(el, ${JSON.stringify(value)})
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })()
  `)
}

async function click(page, testid) {
  await waitFor(
    page,
    `document.querySelector('[data-testid="${testid}"]') !== null`,
    { label: `等待按钮 ${testid}` },
  )
  await page.eval(`document.querySelector('[data-testid="${testid}"]').click()`)
}

async function rowStatus(page, rowId) {
  return waitFor(
    page,
    `(() => {
      const row = document.querySelector('[data-testid="row-${rowId}"]')
      return row ? row.getAttribute('data-status') : null
    })()`,
    { label: `行 ${rowId} 状态` },
  )
}

async function cellText(page, testid) {
  return waitFor(
    page,
    `(() => {
      const el = document.querySelector('[data-testid="${testid}"]')
      return el ? el.textContent.trim() : null
    })()`,
    { label: testid },
  )
}

const server = await startServer()
const browser = await launchChrome()
let exitCode = 0

try {
  // ---------- 场景一：冷载运营概览 ----------
  const cold = await browser.newPage()
  await cold.send('Network.enable')
  await cold.send('Network.clearBrowserCache')
  const coldNet = attachNetwork(cold)
  await cold.navigate(BASE + '/')
  await waitFor(cold, () => document.querySelector('h2')?.textContent?.includes('运营概览'), {
    label: '运营概览渲染',
  })
  // 给异步预加载一点时间，确认没有后续工作台资源
  await new Promise((resolve) => setTimeout(resolve, 1500))

  const overviewScripts = coldNet.scriptRequests().map((item) => item.url)
  const workbenchLoadedOnOverview = overviewScripts.some((url) => /WorkbenchView/.test(url))
  check('冷载概览不传输工作台独立资源(WorkbenchView chunk)', !workbenchLoadedOnOverview)
  check(
    '概览额外脚本请求为 0 个（仅应用壳与概览 chunk，无工作台/跨模块 chunk）',
    !overviewScripts.some((url) => /WorkbenchView|CrossModulePanel/.test(url)),
    `${overviewScripts.length} 个脚本`,
  )
  check('概览冷载无失败请求', coldNet.failed.length === 0 && coldNet.failedResponses().length === 0)
  await cold.close()

  // ---------- 场景二：完整业务流（新上下文，模拟冷启动用户） ----------
  const page = await browser.newPage()
  await page.send('Network.enable')
  const net = attachNetwork(page)

  // 书签直达巡线报告
  await page.navigate(BASE + '/report')
  await waitFor(page, () => document.querySelector('[data-module="report"]') !== null, {
    label: '巡线报告工作台',
  })
  check('书签 /report 直接打开巡线报告', true)
  check('进入工作台脚本失败请求为 0', net.failed.length === 0)

  // RG-31 行存在且为待确认
  check('RG-31 初始为待确认', (await rowStatus(page, 31)) === '待确认')
  // RG-33 草稿存在
  check('RG-33 草稿存在', (await rowStatus(page, 33)) === '草稿')

  // 确认 RG-31（动作名：提交报告）
  await click(page, 'action-31-提交报告')
  check('RG-31 确认后状态为已确认', (await rowStatus(page, 31)) === '已确认')
  await waitFor(page, () => {
    const receipt = document.querySelector('[data-testid="action-receipt"]')
    return receipt && receipt.textContent.includes('已受理为故障核查')
  }, { label: '受理回执' })
  const reportReceipt = await cellText(page, 'action-receipt')
  check('报告回执记录报告自己的动作', reportReceipt.includes('巡线报告已提交报告'), reportReceipt)

  // 受理面板出现 F-31-R31 链接
  const intakeLink = await waitFor(
    page,
    () => document.querySelector('[data-testid="goto-fault-31"]')?.getAttribute('href') ?? null,
    { label: '报告页查看对应故障链接' },
  )
  check('报告页可切换查看对应故障 F-31 受理', intakeLink.startsWith('/fault?focus='), intakeLink)

  // 未确认 RG-33 没有受理链接
  const rg33Link = await page.eval(
    `document.querySelector('[data-testid="goto-fault-33"]') === null`,
  )
  check('未确认报告 RG-33 未被当作故障受理', rg33Link)

  // ---------- 切到故障工作台（书签路径） ----------
  net.reset()
  await page.navigate(BASE + '/fault')
  await waitFor(page, () => document.querySelector('[data-module="fault"]') !== null, {
    label: '故障定位工作台',
  })
  check('书签 /fault 直接打开故障工作台', true)
  check('进入故障工作台新增脚本失败请求为 0', net.failed.length === 0)

  // 来源辨认面板：内部编号 31 同时有原故障和追加核查
  const group = await waitFor(
    page,
    () => document.querySelector('[data-testid="provenance-31"]')?.textContent ?? null,
    { label: 'F-31 来源辨认分组' },
  )
  check('同一内部编号 31 辨认出原故障与追加核查', group.includes('F-31') && group.includes('F-31-R31'), group)

  // 受理记录（待确认）与原 F-31（仍待确认，未被覆写）
  const intakeId = await page.eval(`
    (() => {
      const row = [...document.querySelectorAll('[data-testid^="row-"]')]
        .find((el) => el.textContent.includes('F-31-R31'))
      return row ? Number(row.dataset.testid.replace('row-', '')) : null
    })()
  `)
  check('依据 RG-31 追加的核查已到达故障工作台且为待确认', intakeId !== null)
  check('原 F-31 仍保持自己的待确认状态，未被覆写', (await rowStatus(page, 31)) === '待确认')
  const badge = await cellText(page, `intake-badge-${intakeId}`)
  check('核查记录带报告依据标记', badge.includes('RG-31'), badge)

  // 确认原 F-31（动作名：定位故障），与报告确认是两个独立动作
  await click(page, 'action-31-定位故障')
  check('原 F-31 确认后状态为已确认', (await rowStatus(page, 31)) === '已确认')
  // 追加核查不受影响，仍待确认
  const intakeStillPending = await page.eval(`
    document.querySelector('[data-testid="row-${intakeId}"]').getAttribute('data-status')
  `)
  check('原故障确认不覆盖追加核查的状态', intakeStillPending === '待确认')

  // 再确认追加核查
  await click(page, `action-${intakeId}-定位故障`)
  const intakeConfirmed = await page.eval(`
    document.querySelector('[data-testid="row-${intakeId}"]').getAttribute('data-status')
  `)
  check('追加核查可独立确认且不回改原 F-31', intakeConfirmed === '已确认' && (await rowStatus(page, 31)) === '已确认')

  // 动作回执各归各记录
  const originalLogs = await page.eval(`
    document.querySelector('[data-testid="logs-31"]').textContent
  `)
  const intakeLogs = await page.eval(`
    document.querySelector('[data-testid="logs-${intakeId}"]').textContent
  `)
  check('原 F-31 的动作日志只含定位故障', originalLogs.includes('定位故障') && !originalLogs.includes('提交报告'))
  check('追加核查的动作日志只含自己的定位故障回执', intakeLogs.includes('定位故障') && !intakeLogs.includes('提交报告'))

  // ---------- 补齐：幂等 + 不受理未确认 ----------
  await click(page, 'backfill-intake')
  const backfillReceipt = await cellText(page, 'action-receipt')
  check('再次补齐不重复生成（RG-31 已受理、RG-33 未确认）', backfillReceipt.includes('没有需要补齐'), backfillReceipt)
  const intakeCount = await page.eval(`
    [...document.querySelectorAll('[data-testid^="row-"]')].filter((el) =>
      el.textContent.includes('F-31-R31')).length
  `)
  check('F-31-R31 全程只有一条，未重复', intakeCount === 1)

  // ---------- 关闭页面后重开：从原报告核对已生成受理 ----------
  await page.navigate(BASE + '/report')
  await waitFor(page, () => document.querySelector('[data-module="report"]') !== null, { label: '重开报告页' })
  const reopenedLink = await waitFor(
    page,
    () => document.querySelector('[data-testid="goto-fault-31"]')?.textContent ?? null,
    { label: '重开后报告页受理链接' },
  )
  check('重开后可从原报告 RG-31 直接核对已生成的故障受理', reopenedLink.includes('F-31-R31'), reopenedLink)

  // 模拟“第一次确认结果没看到就关掉”：新页面直达故障，状态仍持久化
  const reopened = await browser.newPage()
  await reopened.send('Network.enable')
  const reopenedNet = attachNetwork(reopened)
  await reopened.navigate(BASE + `/fault?focus=${intakeId}`)
  await waitFor(reopened, () => document.querySelector('[data-module="fault"]') !== null, { label: '重开故障页' })
  const focused = await reopened.eval(`
    document.querySelector('[data-testid="row-${intakeId}"]').classList.contains('row-focused')
  `)
  check('从报告链接重开故障页时定位高亮对应受理', focused)
  check('重开后两项状态仍均为已确认',
    (await rowStatus(reopened, 31)) === '已确认' &&
    (await reopened.eval(`document.querySelector('[data-testid="row-${intakeId}"]').getAttribute('data-status')`)) === '已确认')
  await new Promise((resolve) => setTimeout(resolve, 800))
  check('重开故障页无失败请求', reopenedNet.failed.length === 0 && reopenedNet.failedResponses().length === 0)
  await reopened.close()

  // ---------- 字段/筛选既有行为 ----------
  await page.navigate(BASE + '/fault')
  await waitFor(page, () => document.querySelector('[data-testid="filter-区段编号"]') !== null, { label: '筛选框' })
  // 用原生 setter + input 事件驱动 Vue v-model，先记录未筛选行数作为对照
  const unfiltered = await page.eval(`document.querySelectorAll('.table-scroll tbody tr[data-testid]').length`)
  await setInput(page, 'filter-区段编号', 'F-31')
  await click(page, 'query')
  await new Promise((resolve) => setTimeout(resolve, 400))
  const filteredIds = await page.eval(`
    [...document.querySelectorAll('.table-scroll tbody tr[data-testid]')]
      .map((el) => el.dataset.testid)
  `)
  check('筛选体验不变：按区段编号 F-31 只返回相关记录',
    unfiltered > 2 && filteredIds.length === 2 && filteredIds.includes('row-31') && filteredIds.includes('row-32'),
    `全量 ${unfiltered} 行 → 筛选后 ${filteredIds.join(',')}`)
  await click(page, 'reset')
  await new Promise((resolve) => setTimeout(resolve, 300))
  const resetCount = await page.eval(`document.querySelectorAll('.table-scroll tbody tr[data-testid]').length`)
  check('重置条件恢复全量列表', resetCount === unfiltered, `恢复为 ${resetCount} 行`)

  // ---------- 通用模块工作台：登记、动作流转、回执与既有字段布局 ----------
  await page.navigate(BASE + '/segment')
  await waitFor(page, () => document.querySelector('[data-module="segment"]') !== null, { label: '光缆区段工作台' })
  check('通用工作台页头与登记/导出入口保持不变',
    await page.eval(`document.querySelector('h2').textContent === '光缆区段'
      && !!document.querySelector('[data-testid="open-create"]')
      && !!document.querySelector('[data-testid="export"]')`))
  check('筛选字段仍取模块前三个元数据字段',
    (await page.eval(`[...document.querySelectorAll('.filter-item span')].map((el) => el.textContent).join(',')`)) === '区段编号,起点位置,终点位置')
  const segmentBefore = await page.eval(`document.querySelectorAll('.table-scroll tbody tr[data-testid]').length`)
  await click(page, 'open-create')
  await waitFor(page, () => document.querySelector('[data-testid="create-modal"]') !== null, { label: '登记弹窗' })
  await setInput(page, 'create-区段编号', 'SEGM-9001')
  await setInput(page, 'create-起点位置', '起点X')
  await setInput(page, 'create-终点位置', '终点Y')
  await click(page, 'submit-create')
  await new Promise((resolve) => setTimeout(resolve, 400))
  const segmentAfter = await page.eval(`document.querySelectorAll('.table-scroll tbody tr[data-testid]').length`)
  check('通用登记新增一条草稿记录', segmentAfter === segmentBefore + 1, `${segmentBefore} → ${segmentAfter}`)
  const newId = await page.eval(`
    [...document.querySelectorAll('.table-scroll tbody tr[data-testid]')]
      .map((el) => Number(el.dataset.testid.replace('row-', ''))).pop()
  `)
  check('新登记记录初始为草稿态', (await rowStatus(page, newId)) === '草稿')
  await click(page, `action-${newId}-提交确认`)
  check('通用动作流转到待确认，回执文案保持原有格式',
    (await rowStatus(page, newId)) === '待确认' &&
    (await cellText(page, 'action-receipt')).includes('光缆区段已提交确认'))

  // ---------- 跨模块数据流面板仍可用 ----------
  await page.navigate(BASE + '/cross-module')
  await waitFor(page, () => document.querySelector('h2')?.textContent?.includes('跨模块数据流'), { label: '跨模块面板' })
  check('跨模块数据流面板 11 条链路区块齐全',
    (await page.eval(`document.querySelectorAll('.flow-section').length`)) === 12)

  await page.close()

  // ---------- 场景三：未确认报告先行进入故障页，补齐不得受理 ----------
  const fresh = await browser.newPage()
  await fresh.send('Network.enable')
  await fresh.navigate(BASE + '/')
  await waitFor(fresh, () => document.querySelector('h2')?.textContent?.includes('运营概览'), { label: '全新上下文落地' })
  await fresh.eval(`localStorage.removeItem('fiber-patrol-desk:entries')`)
  await fresh.navigate(BASE + '/fault')
  await waitFor(fresh, () => document.querySelector('[data-module="fault"]') !== null, { label: '全新数据故障页' })
  const beforeCount = await fresh.eval(`document.querySelectorAll('[data-testid^="row-"]').length`)
  await click(fresh, 'backfill-intake')
  await new Promise((resolve) => setTimeout(resolve, 300))
  const afterCount = await fresh.eval(`document.querySelectorAll('[data-testid^="row-"]').length`)
  check('全新数据下补齐不会把草稿 RG-33 受理为故障', afterCount === beforeCount, `${beforeCount} → ${afterCount}`)
  await fresh.close()
} catch (error) {
  console.error('端到端核验中断：', error)
  exitCode = 1
} finally {
  await browser.close()
  server.close()
}

const failedChecks = results.filter((item) => !item.ok)
console.log(`\n核验结果：${results.length - failedChecks.length}/${results.length} 通过`)
process.exit(failedChecks.length || exitCode ? 1 : 0)
