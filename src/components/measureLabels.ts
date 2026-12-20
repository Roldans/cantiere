import type { MessageKey } from '../i18n'
import type { Measure } from '../model'

export const MEASURE_LABEL = { size: 'settings.measure.size', fileCount: 'settings.measure.fileCount', pages: 'settings.measure.pages' } as const satisfies Record<Measure, MessageKey>
export const RATE_LABEL = { size: 'rate.perDay.size', fileCount: 'rate.perDay.fileCount', pages: 'rate.perDay.pages' } as const satisfies Record<Measure, MessageKey>
export const MEASURE_HINT = { size: 'hint.bySize', fileCount: 'hint.byCount', pages: 'hint.byPages' } as const satisfies Record<Measure, MessageKey>
