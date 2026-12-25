const day = 86400000
const offset = 330 * 60000

function midnight(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
  const utc = Date.parse(value + 'T00:00:00Z')
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== value) return NaN
  return utc - offset
}

function parseRange(body) {
  if (!body || Object.keys(body).some(key => !['from', 'to'].includes(key))) return null
  if (body.from === null && body.to === null) return { dateFrom: null, dateTo: null }
  const start = midnight(body.from)
  const end = midnight(body.to)
  if (!(start <= end)) return null
  return { dateFrom: new Date(start), dateTo: new Date(end + day - 1) }
}

function searchRange({ dateFrom, dateTo }) {
  if (!dateFrom) return { all: true }
  return {
    since: new Date(+dateFrom + offset - day),
    before: new Date(+dateTo + offset + day + 1)
  }
}

function inRange(time, { dateFrom, dateTo }) {
  return !dateFrom || (time >= dateFrom && time <= dateTo)
}

function kolkataDate(value) {
  return new Date(+value + offset).toISOString().slice(0, 10)
}

function calendarMonthStart(now, shift) {
  const [year, month] = kolkataDate(now).split('-').map(Number)
  return new Date(Date.UTC(year, month - 1 + shift, 1) - offset)
}

function previousCalendarMonth(now = new Date()) {
  return { $gte: calendarMonthStart(now, -1), $lt: calendarMonthStart(now, 0) }
}

function currentAndPreviousCalendarMonth(now = new Date()) {
  return { $gte: calendarMonthStart(now, -1), $lt: calendarMonthStart(now, 1) }
}

module.exports = { currentAndPreviousCalendarMonth, previousCalendarMonth, parseRange, searchRange, inRange, kolkataDate }
