/** 工作台的记录、分页结果与操作回执。 */

export type ActionLogEntry = {
  module: string
  rowId: number
  action: string
  target: string
  message: string
  at: string
}

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  actionLogs?: ActionLogEntry[]
  [field: string]: string | number | boolean | ActionLogEntry[] | undefined
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type FaultIntakeRef = {
  id: number
  code: string
  internalNumber: string
  sourceReportId: number
}

export type ActionResult = {
  ok: boolean
  message: string
  intake?: FaultIntakeRef
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
