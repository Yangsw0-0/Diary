import type { Footprint, Experience } from '@/domain/Footprints'

export interface Visit {
  item: Footprint
  experience: Experience
}
export const visitsOf = (items: readonly Footprint[]): Visit[] =>
  items.flatMap((item) => item.experiences.map((experience) => ({ item, experience })))

function upperDate(date: string) {
  return date.length === 4 ? date + '-12-31' : date.length === 7 ? date + '-31' : date
}
function lowerDate(date: string) {
  return date.length === 4 ? date + '-01-01' : date.length === 7 ? date + '-01' : date
}

export function footprintStatistics(items: readonly Footprint[], year = '') {
  const all = visitsOf(items)
  const visits = all.filter(({ experience }) => !year || experience.date.slice(0, 4) === year)
  const objects = [...new Map(visits.map((visit) => [visit.item.id, visit.item])).values()]
  const firstObjects: Footprint[] = []
  const firstVisits: Visit[] = []
  const revisits: Visit[] = []
  for (const item of objects) {
    const known = item.experiences.filter((e) => e.date)
    const earliestBoundary = known.map((e) => upperDate(e.date)).sort()[0]
    if (!earliestBoundary) continue
    const possible = known.filter((e) => lowerDate(e.date) <= earliestBoundary)
    if (!year || possible.every((e) => e.date.startsWith(year))) firstObjects.push(item)
    for (const visit of visits.filter((v) => v.item === item && v.experience.date)) {
      if (possible.length === 1 && possible[0] === visit.experience) firstVisits.push(visit)
      if (!possible.includes(visit.experience)) revisits.push(visit)
    }
  }
  const groups = (key: (visit: Visit) => string) => {
    const result = new Map<string, Visit[]>()
    for (const visit of visits) {
      const id = key(visit)
      const bucket = result.get(id) ?? []
      bucket.push(visit)
      result.set(id, bucket)
    }
    return result
  }
  return {
    visits,
    objects,
    firstObjects,
    firstVisits,
    revisits,
    unknown: visits.filter((v) => !v.experience.date),
    categories: groups((v) => v.item.category ?? ''),
    months: groups((v) =>
      v.experience.date.length >= 7
        ? v.experience.date.slice(5, 7)
        : v.experience.date
          ? '月份未知'
          : '日期未知',
    ),
    top: objects
      .filter((item) => item.rating !== null)
      .sort((a, b) => b.rating! - a.rating!)
      .slice(0, 10),
    places: objects.filter((item) => item.category === 'place'),
    cities: [
      ...new Map(
        objects
          .filter((item) => item.category === 'place' && item.source?.city)
          .map((item) => [item.source!.city!.id, item.source!.city!] as const),
      ).values(),
    ],
  }
}
