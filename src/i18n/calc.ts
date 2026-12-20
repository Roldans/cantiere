import { describeCalc } from '../duration'
import type { DurationSettings, Task } from '../model'
import { formatNumber, numberText, parseDecimal } from './format'
import { translate } from './translate'
import type { Lang } from './index'

/**
 * Human line such as "180 MB / 20 MB per day = 9 working days"; null when unscanned.
 * The value is shown with exactly the digits describeCalc chose, so the text can never round differently from the days.
 */
export function formatCalc(task: Task, settings: DurationSettings, lang: Lang): string | null {
  const c = describeCalc(task, settings)
  if (!c) return null
  const value = formatNumber(c.value, lang, { maxFrac: c.valueDigits, grouping: false })
  const rate = numberText(c.rate, lang)
  // The unit agrees with the number as displayed, so each side picks its own plural form.
  const unitFor = (shown: string) =>
    c.measure === 'size' ? translate(lang, 'calc.unit.size') : translate(lang, c.measure === 'pages' ? 'calc.unit.pages' : 'calc.unit.fileCount', { count: parseDecimal(shown) })
  const what = translate(lang, c.calendar === 'working' ? 'calc.workingDays' : 'calc.calendarDays', { count: c.days })
  return translate(lang, c.belowMin ? 'calc.belowMin' : 'calc.line', {
    value,
    valueUnit: unitFor(value),
    rate,
    rateUnit: unitFor(rate),
    days: formatNumber(c.days, lang, { grouping: false }),
    what,
  })
}
