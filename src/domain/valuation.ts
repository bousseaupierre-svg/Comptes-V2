/** Shared, timezone-free date and snapshot rules for financial values across the app. */
export type SnapshotLike = { version?: number | null; created_at?: string | null }
export function monthStart(month: string): string { return month + '-01' }
export function monthEnd(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return year + '-' + String(monthNumber).padStart(2, '0') + '-' + String(day).padStart(2, '0')
}
export function previousMonthEnd(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const y = monthNumber === 1 ? year - 1 : year, m = monthNumber === 1 ? 12 : monthNumber - 1
  return monthEnd(y + '-' + String(m).padStart(2, '0'))
}
export function monthRange(firstMonth: string, lastMonth: string): string[] {
  const result: string[] = []
  if (!/^\d{4}-\d{2}$/.test(firstMonth) || !/^\d{4}-\d{2}$/.test(lastMonth) || firstMonth > lastMonth) return result
  let cursor = firstMonth
  while (cursor <= lastMonth) {
    result.push(cursor)
    const [year, month] = cursor.split('-').map(Number)
    cursor = month === 12 ? String(year + 1).padStart(4, '0') + '-01' : String(year).padStart(4, '0') + '-' + String(month + 1).padStart(2, '0')
  }
  return result
}
function compareVersion<T>(a: T, b: T): number {
  const left = a as T & SnapshotLike, right = b as T & SnapshotLike
  return (Number(left.version) || 0) - (Number(right.version) || 0) || String(left.created_at || '').localeCompare(String(right.created_at || ''))
}
/** Latest row for each resource, at or before the inclusive ISO date. */
export function latestByKeyAt<T>(rows: readonly T[], keyOf: (row: T) => string, dateOf: (row: T) => string, end: string): Map<string, T> {
  const result = new Map<string, T>()
  for (const row of rows) {
    const date = dateOf(row)
    if (!date || date > end) continue
    const key = keyOf(row), previous = result.get(key)
    if (!previous) { result.set(key, row); continue }
    const previousDate = dateOf(previous)
    if (date > previousDate || (date === previousDate && compareVersion(row, previous) > 0)) result.set(key, row)
  }
  return result
}
export function latestAt<T>(rows: readonly T[], dateOf: (row: T) => string, end: string): T | undefined {
  return latestByKeyAt(rows, () => 'one', dateOf, end).get('one')
}
export function activeAt(archivedAt: string | null | undefined, end: string): boolean {
  return !archivedAt || archivedAt.slice(0, 10) > end
}
