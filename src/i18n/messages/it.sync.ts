import type { Message } from '../types'
import type { syncEn } from './en.sync'

// Strings for keeping the projects in Drive. Spread into it.ts; the key set is checked there against en.ts.
export const syncIt: Record<keyof typeof syncEn, Message> = {
  'sync.loading': 'Caricamento dei cantieri da Drive…',
  'sync.saving': 'Salvataggio…',
  'sync.saved': 'Salvato',
  'sync.loadFailed': 'Non è stato possibile caricare i cantieri da Drive, quindi ora non si possono modificare.',
  'sync.saveFailed': 'Non ancora salvato su Drive. Le modifiche restano su questo dispositivo.',
  'sync.err.auth': 'Accedi di nuovo per continuare.',
  'sync.err.network': 'Controlla la connessione.',
  'sync.err.rate': 'Google sta limitando le richieste, oppure il tuo Drive è pieno. Riprova più tardi.',
  'sync.err.newer': 'Sono stati salvati da una versione più recente di Cantiere. Ricarica la pagina.',
  'sync.err.unreadable': 'Il file su Drive non è leggibile. Non è stato toccato.',
  'sync.err.other': 'Qualcosa è andato storto.',
  'sync.retry': 'Riprova',
  'sync.import.title': 'Cantieri su questo dispositivo',
  'sync.import.text': {
    one: 'Questo browser contiene {count} cantiere che non è nel tuo Drive. Aggiungerlo a questo account Google?',
    other: 'Questo browser contiene {count} cantieri che non sono nel tuo Drive. Aggiungerli a questo account Google?',
  },
  'sync.import.add': 'Aggiungi al mio Drive',
  'sync.import.later': 'Non ora',
  'sync.leave': 'Alcune modifiche non sono ancora su Drive. Restano su questo dispositivo e vengono inviate al prossimo accesso qui con questo account. Continuare?',
}
