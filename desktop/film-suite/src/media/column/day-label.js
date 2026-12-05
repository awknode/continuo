// Day groups of the Media column ("Today", "Yesterday", "Oct 18"). No imports: checks/media-day-label.cjs loads it directly.
const dayStart = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime() }
// "Today", "Yesterday", else the date ("Oct 18"; the year when it is not this year).
export function dayLabel(ms, now) {
  if (!ms) return 'Earlier'
  const today = dayStart(now), day = dayStart(ms)
  if (day >= today) return 'Today'
  // The calendar day before, not 'today - 24 h': on a 25-hour day (DST end) that lands at 01:00 and drops yesterday's morning.
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1)
  if (day >= yesterday.getTime()) return 'Yesterday'
  const d = new Date(ms)
  return d.toLocaleDateString('en-US', d.getFullYear() === new Date(now).getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}
