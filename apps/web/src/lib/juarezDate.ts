export function getJuarezDateStr(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Ciudad_Juarez',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

export function getJuarezIsoWeekAndYear(d = new Date()): { semana: number; anio: number } {
  const ymd = getJuarezDateStr(d)
  const [y, m, day] = ymd.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, day))
  const dayNum = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum)
  const isoYear = date.getUTCFullYear()
  const yearStart = new Date(Date.UTC(isoYear, 0, 1))
  const semana = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
  return { semana, anio: isoYear }
}

export function getIsoWeeksInYear(year: number): number {
  const d = new Date(Date.UTC(year, 11, 28))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}
