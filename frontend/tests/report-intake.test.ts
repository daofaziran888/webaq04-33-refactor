// @vitest-environment jsdom
// @ts-nocheck
/**
 * 巡线报告 → 故障定位 受理边界测试
 *
 * 覆盖：
 * 1. 只有已确认且命中故障关键词的报告才能受理，未确认报告不会被当作新故障；
 * 2. 受理记录带来源报告依据，与原已有故障是两份独立记录，互不覆写；
 * 3. 同一内部编号 F-31 能辨认原故障与报告追加核查；
 * 4. 受理/补齐幂等，重开与多次补齐不产生重复记录；
 * 5. 动作名称与回执各自记录在自己的 actionLogs 上。
 */

import { beforeEach, describe, expect, it } from 'vitest'

function makeRow(overrides: Record<string, string | number | boolean> = {}) {
  return {
    id: 1,
    status: '已确认',
    pending: false,
    abnormal: false,
    actionLogs: [],
    ...overrides as Record<string, string | number | boolean>,
  }
}

beforeEach(async () => {
  window.localStorage.clear()
  const { resetCache } = await import('@/data/local-store')
  resetCache()
})

describe('受理资格 — isAcceptableReport', () => {
  it('已确认且含断缆说明的报告可以受理', async () => {
    const { isAcceptableReport } = await import('@/domain/report-intake')
    const report = makeRow({ id: 31, status: '已确认', 发现问题: '北坡处断缆，纤芯中断', 登记编号: 'RG-31' })
    expect(isAcceptableReport(report)).toBe(true)
  })

  it('草稿/待确认报告即使写了断缆也不能受理', async () => {
    const { isAcceptableReport } = await import('@/domain/report-intake')
    const draft = makeRow({ id: 33, status: '草稿', 发现问题: '疑似断缆', 登记编号: 'RG-33' })
    const pending = makeRow({ id: 34, status: '待确认', 发现问题: '衰减异常', 登记编号: 'RG-34' })
    expect(isAcceptableReport(draft)).toBe(false)
    expect(isAcceptableReport(pending)).toBe(false)
  })

  it('已确认但无故障类问题的报告不受理', async () => {
    const { isAcceptableReport } = await import('@/domain/report-intake')
    const report = makeRow({ id: 32, status: '已确认', 发现问题: '标识标牌倾斜已扶正', 登记编号: 'RG-32' })
    expect(isAcceptableReport(report)).toBe(false)
  })

  it('衰减、损耗异常关键词同样触发故障受理', async () => {
    const { reportTriggersFault } = await import('@/domain/report-intake')
    expect(reportTriggersFault(makeRow({ 发现问题: '衰减值偏高' }))).toBe(true)
    expect(reportTriggersFault(makeRow({ 发现问题: '接头损耗异常' }))).toBe(true)
    expect(reportTriggersFault(makeRow({ 发现问题: '一切正常' }))).toBe(false)
  })
})

describe('内部编号与来源辨认', () => {
  it('RG-31 与 F-31 提取出同一内部编号 31', async () => {
    const intake = await import('@/domain/report-intake')
    const report = makeRow({ id: 31, 登记编号: 'RG-31' })
    const originalFault = makeRow({ id: 31, 登记编号: 'F-31' })
    expect(intake.reportInternalNumber(report)).toBe('31')
    expect(intake.faultInternalNumber(originalFault)).toBe('31')
  })

  it('受理记录按来源报告编号归入同一内部编号，并标记为核查而非原故障', async () => {
    const intake = await import('@/domain/report-intake')
    const report = makeRow({ id: 31, 登记编号: 'RG-31', 巡线日期: '2026-11-20', 发现问题: '断缆' })
    const created = intake.buildFaultIntake({ report, nextId: 100, now: '2026-11-21T00:00:00.000Z' })
    expect(created['来源报告Id']).toBe(31)
    expect(created['来源报告编号']).toBe('RG-31')
    expect(created['登记编号']).toBe('F-31-R31')
    expect(created.status).toBe('待确认')
    expect(intake.isIntakeFault(created)).toBe(true)
    expect(intake.faultInternalNumber(created)).toBe('31')

    const original = makeRow({ id: 31, 登记编号: 'F-31' })
    expect(intake.isOriginalFault(original)).toBe(true)
  })

  it('groupFaultsByInternalNumber 把原故障与追加核查分到同一组的两侧', async () => {
    const intake = await import('@/domain/report-intake')
    const report = makeRow({ id: 31, 登记编号: 'RG-31', 巡线日期: '2026-11-20', 发现问题: '断缆' })
    const created = intake.buildFaultIntake({ report, nextId: 100, now: 'now' })
    const original = makeRow({ id: 31, 登记编号: 'F-31', status: '已确认' })
    const groups = intake.groupFaultsByInternalNumber([original, created])
    expect(groups.get('31').original).toEqual([original])
    expect(groups.get('31').intakes).toEqual([created])
  })
})

describe('local-service 编排 — 受理、补齐与不覆写', () => {
  it('确认 RG-31 后自动生成一条待确认故障核查，且不改动原 F-31 故障', async () => {
    const service = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    const beforeOriginal = readService.listEntries('fault').items.find((row) => Number(row.id) === 31)
    expect(beforeOriginal.status).toBe('待确认')

    const result = service.runAction('report', 31, '提交报告')
    expect(result.ok).toBe(true)
    expect(result.intake?.sourceReportId).toBe(31)
    expect(result.intake?.internalNumber).toBe('31')

    const faults = readService.listEntries('fault').items
    const intake = faults.find((row) => Number(row['来源报告Id']) === 31)
    expect(intake).toBeTruthy()
    expect(intake.status).toBe('待确认')
    expect(intake['登记编号']).toBe('F-31-R31')

    // 原 F-31 故障状态原封不动
    const original = faults.find((row) => Number(row.id) === 31)
    expect(original.status).toBe('待确认')
    expect(original['登记编号']).toBe('F-31')
  })

  it('草稿 RG-33 即使含断缆也不会被受理或补齐', async () => {
    const service = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    const blocked = service.acceptReportIntake(33)
    expect(blocked.ok).toBe(false)
    const backfill = service.backfillFaultIntakes()
    expect(backfill.created.some((item) => item.sourceReportId === 33)).toBe(false)
    expect(
      readService.listEntries('fault').items.some((row) => Number(row['来源报告Id']) === 33),
    ).toBe(false)
  })

  it('已确认但无故障问题的 RG-32 不会产生受理', async () => {
    const service = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    expect(service.acceptReportIntake(32).ok).toBe(false)
  })

  it('重复受理与重复补齐幂等，不产生第二条核查', async () => {
    const service = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    service.runAction('report', 31, '提交报告')
    const again = service.acceptReportIntake(31)
    expect(again.ok).toBe(true)
    const backfill1 = service.backfillFaultIntakes()
    const backfill2 = service.backfillFaultIntakes()
    expect(backfill1.created.some((item) => item.sourceReportId === 31)).toBe(false)
    expect(backfill2.created).toHaveLength(0)
    const count = readService
      .listEntries('fault')
      .items.filter((row) => Number(row['来源报告Id']) === 31).length
    expect(count).toBe(1)
  })

  it('补齐只新增核查记录，原 F-31 的确认状态不会被覆写', async () => {
    const service = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    // 先把原 F-31 确认掉
    service.runAction('fault', 31, '定位故障')
    expect(readService.listEntries('fault').items.find((row) => Number(row.id) === 31).status).toBe('已确认')
    // 再确认报告触发受理
    service.runAction('report', 31, '提交报告')
    const backfill = service.backfillFaultIntakes()
    expect(backfill.created.every((item) => item.internalNumber !== '31' || item.code === 'F-31-R31')).toBe(true)
    const original = readService.listEntries('fault').items.find((row) => Number(row.id) === 31)
    expect(original.status).toBe('已确认')
    const intake = readService.listEntries('fault').items.find((row) => Number(row['来源报告Id']) === 31)
    expect(intake.status).toBe('待确认')
  })

  it('报告动作与故障动作的名称和回执各归自己的 actionLogs', async () => {
    const service = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    service.runAction('report', 31, '提交报告')
    const report = readService.listEntries('report').items.find((row) => Number(row.id) === 31)
    expect(report.actionLogs).toHaveLength(1)
    expect(report.actionLogs[0].action).toBe('提交报告')
    expect(report.actionLogs[0].message).toContain('巡线报告已提交报告')
    expect(report.actionLogs[0].module).toBe('report')

    const intake = readService.listEntries('fault').items.find((row) => Number(row['来源报告Id']) === 31)
    service.runAction('fault', intake.id, '定位故障')
    const confirmedIntake = readService.listEntries('fault').items.find((row) => row.id === intake.id)
    expect(confirmedIntake.actionLogs).toHaveLength(1)
    expect(confirmedIntake.actionLogs[0].action).toBe('定位故障')
    expect(confirmedIntake.actionLogs[0].module).toBe('fault')

    // 原 F-31 没有任何动作日志，确认没有串记录
    const original = readService.listEntries('fault').items.find((row) => Number(row.id) === 31)
    expect(original.actionLogs ?? []).toHaveLength(0)
  })

  it('故障工作台可从已确认原报告补齐尚未到达的真实事项', async () => {
    const service = await import('@/domain/report-intake')
    const { listRows, saveRows } = await import('@/data/local-store')
    const svc = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    // 不经过报告确认动作，直接把 RG-31 置为已确认，模拟页面关闭后重开
    const reports = listRows('report').map((row) =>
      Number(row.id) === 31 ? { ...row, status: '已确认', pending: false } : row,
    )
    saveRows('report', reports)

    const pending = service.pendingIntakeReports(listRows('report'), listRows('fault'))
    expect(pending.some((row) => Number(row.id) === 31)).toBe(true)

    const backfill = svc.backfillFaultIntakes()
    expect(backfill.created.some((item) => item.sourceReportId === 31)).toBe(true)
    expect(
      readService.listEntries('fault').items.some((row) => Number(row['来源报告Id']) === 31),
    ).toBe(true)
  })

  it('字段、筛选与导出行为保持不变（导出仍只含 id/元数据字段/status）', async () => {
    const service = await import('@/api/workbench-service')
    const readService = await import('@/api/local-service')
    service.runAction('report', 31, '提交报告')
    const exported = readService.exportEntries('fault')
    const header = exported.content.split('\n')[0]
    expect(header).toContain('"区段编号"')
    expect(header).not.toContain('来源报告Id')
    expect(header).not.toContain('actionLogs')
    // 筛选仍按元数据字段工作
    const filtered = readService.listEntries('fault', { 区段编号: 'F-31' })
    expect(filtered.items.length).toBeGreaterThan(0)
  })
})
