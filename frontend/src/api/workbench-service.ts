import { listRows, saveRows } from '@/data/local-store'
import type { ActionLogEntry, ActionResult, EntryRow, FaultIntakeRef } from '@/data/types'
import { domainFor } from '@/domain'
import { moduleMeta } from './local-service'
import {
  buildFaultIntake,
  faultInternalNumber,
  groupFaultsByInternalNumber,
  hasIntakeForReport,
  isAcceptableReport,
  isIntakeFault,
  pendingIntakeReports,
  SOURCE_REPORT_CODE_FIELD,
  SOURCE_REPORT_FIELD,
} from '@/domain/report-intake'

// 工作台专属服务：登记、动作流转、动作回执与巡线报告 → 故障定位受理。
// 仅被工作台 chunk 引用，运营概览冷载不会加载本模块。

// 会写进数据的「往回走」动作：命中就把这条记录标成异常态，看板上能一眼看出来。
const NEGATIVE_ACTIONS = ['撤回', '撤销', '作废', '拒绝', '驳回', '停用', '忽略', '下线', '回滚']

export function createEntry(key: string, values: Record<string, string>): ActionResult {
  const meta = moduleMeta(key)
  const missing = domainFor(key).validate(values)
  if (missing.length) {
    return { ok: false, message: `缺少必填字段：${missing.join('、')}` }
  }
  const rows = listRows(key)
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const entry: EntryRow = {
    id,
    ...Object.fromEntries(meta.fields.map((field) => [field, values[field]?.trim() ?? ''])),
    status: meta.statuses[0],
    pending: true,
    abnormal: false,
  }
  saveRows(key, [...rows, entry])
  return { ok: true, message: `${meta.entity}已登记` }
}

function appendActionLog(row: EntryRow, meta: ReturnType<typeof moduleMeta>, action: string, target: string, message: string): EntryRow {
  const log: ActionLogEntry = {
    module: meta.key,
    rowId: Number(row.id),
    action,
    target,
    message,
    at: new Date().toISOString(),
  }
  return { ...row, actionLogs: [...(row.actionLogs ?? []), log] }
}

function toIntakeRef(fault: EntryRow): FaultIntakeRef {
  return {
    id: Number(fault.id),
    code: String(fault['登记编号'] ?? ''),
    internalNumber: faultInternalNumber(fault),
    sourceReportId: Number(fault[SOURCE_REPORT_FIELD]),
  }
}

/**
 * 依据一份已确认报告生成故障核查受理。
 * 只有已确认且命中故障关键词的报告才会被受理；同一报告幂等，只受理一次。
 * 受理记录是新增的独立记录，永远不会覆写同编号的原故障。
 */
export function acceptReportIntake(reportId: number): ActionResult {
  const reportRows = listRows('report')
  const report = reportRows.find((row) => Number(row.id) === reportId)
  if (!report) {
    return { ok: false, message: `没有找到编号为 ${reportId} 的巡线报告` }
  }
  if (!isAcceptableReport(report)) {
    return { ok: false, message: '只有已确认且记录断缆等故障问题的报告才能受理为故障核查' }
  }
  const faultRows = listRows('fault')
  if (hasIntakeForReport(faultRows, reportId)) {
    const existing = faultRows.find((row) => Number(row[SOURCE_REPORT_FIELD]) === reportId)
    return {
      ok: true,
      message: `巡线报告${report['登记编号']}的故障受理已存在，未重复生成`,
      intake: existing ? toIntakeRef(existing) : undefined,
    }
  }
  const nextId = Math.max(0, ...faultRows.map((row) => Number(row.id) || 0)) + 1
  const intake = buildFaultIntake({ report, nextId, now: new Date().toISOString() })
  saveRows('fault', [...faultRows, intake])
  return {
    ok: true,
    message: `巡线报告${report['登记编号']}已受理为故障核查，受理编号 ${intake['登记编号']}（待确认）`,
    intake: toIntakeRef(intake),
  }
}

/**
 * 故障工作台从已确认的原报告补齐尚未到达的真实事项：
 * 扫描全部已确认且命中故障关键词、但尚未受理的报告，逐条幂等补齐。
 * 未确认报告不会被当作新的故障受理。
 */
export function backfillFaultIntakes(): { created: FaultIntakeRef[]; skipped: number } {
  const reportRows = listRows('report')
  const created: FaultIntakeRef[] = []
  const pending = pendingIntakeReports(reportRows, listRows('fault'))
  for (const report of pending) {
    const result = acceptReportIntake(Number(report.id))
    if (result.ok && result.intake) {
      created.push(result.intake)
    }
  }
  return { created, skipped: reportRows.length - pending.length }
}

export type ReportIntakeStatus = {
  acceptable: boolean
  reason: string
  intake?: FaultIntakeRef
}

/** 巡线报告工作台查询每份报告在故障工作台的受理情况。 */
export function getReportIntakeStatus(reportId: number): ReportIntakeStatus {
  const report = listRows('report').find((row) => Number(row.id) === reportId)
  if (!report) {
    return { acceptable: false, reason: '报告不存在' }
  }
  const faultRows = listRows('fault')
  const existing = faultRows.find((row) => Number(row[SOURCE_REPORT_FIELD]) === reportId)
  if (existing) {
    return {
      acceptable: true,
      reason: `已生成故障受理 ${existing['登记编号']}，状态「${existing.status}」`,
      intake: toIntakeRef(existing),
    }
  }
  if (!isAcceptableReport(report)) {
    return { acceptable: false, reason: report.status === '已确认' ? '报告未记录断缆类故障问题，无需受理' : '报告尚未确认，不能作为故障受理依据' }
  }
  return { acceptable: true, reason: '已确认报告可受理，故障工作台可补齐核查' }
}

export type FaultProvenanceGroup = {
  internalNumber: string
  original: EntryRow[]
  intakes: EntryRow[]
}

/** 按内部编号辨认原已有故障与依据报告追加的核查（两组记录互不覆写）。 */
export function getFaultProvenanceGroups(): FaultProvenanceGroup[] {
  const groups = groupFaultsByInternalNumber(listRows('fault'))
  return [...groups.entries()].map(([internalNumber, group]) => ({ internalNumber, ...group }))
}

export function runAction(key: string, id: number, action: string): ActionResult {
  const meta = moduleMeta(key)
  const target = domainFor(key).actionTarget(action)
  if (!target) {
    return { ok: false, message: `${meta.entity}没有登记「${action}」这个动作` }
  }
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的${meta.entity}` }
  }
  const hold = meta.hold
  if (hold && action === hold.action) {
    const link = rows[index][hold.match_field]
    if (!link || listRows(hold.source).some(row => row[hold.match_field] === link && row.status === hold.source_status)) {
      return { ok: false, message: hold.message }
    }
  }
  const lastStatus = meta.statuses[meta.statuses.length - 1]
  const receipt = `${meta.entity}已${action}，当前状态「${target}」`
  // 动作名称与回执只追加到本记录自己的 actionLogs，不写到别的记录上。
  const updated = appendActionLog(
    {
      ...rows[index],
      status: target,
      pending: target !== lastStatus && target !== '已确认',
      abnormal: NEGATIVE_ACTIONS.some((verb) => action.startsWith(verb)),
    },
    meta,
    action,
    target,
    receipt,
  )
  const next = [...rows]
  next[index] = updated
  saveRows(key, next)

  const result: ActionResult = { ok: true, message: receipt }
  // 巡线报告确认生效后，跨模块的故障工作台只接受已生效的报告依据：
  // 报告「提交报告」即确认，此时同步尝试受理；未确认状态永远走不到这里。
  if (key === 'report' && target === '已确认') {
    const intake = acceptReportIntake(id)
    if (intake.ok && intake.intake) {
      result.intake = intake.intake
      result.message = `${receipt}；${intake.message}`
    }
  }
  return result
}

export { isIntakeFault, SOURCE_REPORT_FIELD, SOURCE_REPORT_CODE_FIELD }
