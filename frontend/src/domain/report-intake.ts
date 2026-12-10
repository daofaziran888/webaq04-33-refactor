/**
 * 巡线报告 → 故障定位 的受理边界（纯领域逻辑，不做持久化）。
 *
 * 边界约定：
 * - 只有「已确认」的报告才能成为故障工作台的受理依据，草稿/待确认/已撤回一律不受理；
 * - 报告「发现问题」命中故障关键词（断缆、衰减、损耗异常）才产生故障核查；
 * - 同一内部编号下，原已有故障与依据报告追加的核查是两份独立记录，
 *   追加记录带 来源报告Id，绝不覆写原故障的确认状态；
 * - 每个报告对同一内部编号只受理一次（幂等），重开页面/补齐时不重复生成。
 */

import type { EntryRow } from '@/data/types'

export const FAULT_KEYWORDS = ['断缆', '衰减', '损耗异常'] as const

/** 故障受理记录用来追溯来源报告的字段，不进入模块元数据字段表，不影响筛选/导出既有行为。 */
export const SOURCE_REPORT_FIELD = '来源报告Id'
export const SOURCE_REPORT_CODE_FIELD = '来源报告编号'
export const PROVENANCE_FIELD = '来源依据'
export const ORIGIN_PROVENANCE = '现场登记'

export function reportTriggersFault(report: EntryRow): boolean {
  const issue = String(report['发现问题'] ?? '')
  return FAULT_KEYWORDS.some((keyword) => issue.includes(keyword))
}

export function isConfirmedReport(report: EntryRow): boolean {
  return report.status === '已确认'
}

/**
 * 报告能否被故障工作台受理：已确认且命中故障关键词。
 * 未确认的报告即使写了断缆，也不能当作新的故障受理。
 */
export function isAcceptableReport(report: EntryRow): boolean {
  return isConfirmedReport(report) && reportTriggersFault(report)
}

/** 从报告的登记编号中取内部编号，例如 RG-31 → 31。 */
export function reportInternalNumber(report: EntryRow): string {
  const code = String(report['登记编号'] ?? '')
  const match = code.match(/(\d+)\s*$/)
  return match ? match[1] : code
}

/** 故障记录的内部编号：受理记录按来源报告编号，原故障按自身登记编号。 */
export function faultInternalNumber(fault: EntryRow): string {
  const sourceId = fault[SOURCE_REPORT_FIELD]
  if (sourceId !== undefined && sourceId !== '') {
    const code = String(fault[SOURCE_REPORT_CODE_FIELD] ?? '')
    const match = code.match(/(\d+)\s*$/)
    return match ? match[1] : code
  }
  const code = String(fault['登记编号'] ?? '')
  const match = code.match(/(\d+)\s*$/)
  return match ? match[1] : code
}

export function isIntakeFault(fault: EntryRow): boolean {
  return fault[SOURCE_REPORT_FIELD] !== undefined && fault[SOURCE_REPORT_FIELD] !== ''
}

export function isOriginalFault(fault: EntryRow): boolean {
  return !isIntakeFault(fault)
}

/**
 * 依据一份已确认报告构造故障核查受理记录（不落盘）。
 * 受理记录以 待确认 状态进入故障工作台，等待操作员单独确认，
 * 其确认不会改动同一内部编号下原已有故障的任何状态。
 */
export function buildFaultIntake(params: {
  report: EntryRow
  nextId: number
  now: string
}): EntryRow {
  const { report, nextId, now } = params
  const internal = reportInternalNumber(report)
  const reportCode = String(report['登记编号'] ?? '')
  return {
    id: nextId,
    status: '待确认',
    pending: true,
    abnormal: false,
    区段编号: `F-${internal}`,
    断点距离: `依据${reportCode}核查`,
    发现时间: String(report['巡线日期'] ?? now),
    登记编号: `F-${internal}-R${report.id}`,
    负责人: String(report['负责人'] ?? ''),
    生效版本: '报告受理',
    附注: `巡线报告${reportCode}触发的故障核查`,
    [SOURCE_REPORT_FIELD]: report.id,
    [SOURCE_REPORT_CODE_FIELD]: reportCode,
    [PROVENANCE_FIELD]: `巡线报告${reportCode}`,
  }
}

/** 该报告是否已经在故障记录里产生过受理（幂等判断）。 */
export function hasIntakeForReport(faultRows: EntryRow[], reportId: number): boolean {
  return faultRows.some((fault) => Number(fault[SOURCE_REPORT_FIELD]) === reportId)
}

/**
 * 从全部已确认报告里挑出尚未受理、且命中故障关键词的报告。
 * 用于故障工作台从已确认的原报告补齐尚未到达的真实事项。
 */
export function pendingIntakeReports(reportRows: EntryRow[], faultRows: EntryRow[]): EntryRow[] {
  return reportRows.filter(
    (report) => isAcceptableReport(report) && !hasIntakeForReport(faultRows, Number(report.id)),
  )
}

/**
 * 同一内部编号下的来源辨认：返回原已有故障与报告追加核查两组记录。
 * 任何一侧都不会被另一侧覆写。
 */
export function groupFaultsByInternalNumber(faultRows: EntryRow[]): Map<
  string,
  { original: EntryRow[]; intakes: EntryRow[] }
> {
  const groups = new Map<string, { original: EntryRow[]; intakes: EntryRow[] }>()
  for (const fault of faultRows) {
    const internal = faultInternalNumber(fault)
    const group = groups.get(internal) ?? { original: [], intakes: [] }
    if (isIntakeFault(fault)) {
      group.intakes.push(fault)
    } else {
      group.original.push(fault)
    }
    groups.set(internal, group)
  }
  return groups
}
