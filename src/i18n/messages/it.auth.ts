import type { Message } from '../types'
import type { authEn } from './en.auth'

// Strings for the sign-in gate. Spread into it.ts; the key set is checked there against en.ts.
export const authIt: Record<keyof typeof authEn, Message> = {
  'auth.signin.title': 'Accedi',
  'auth.signin.intro': 'Accedi con Google per aprire i tuoi cantieri. Cantiere conserva i propri dati in un’area nascosta del tuo Drive. Può vedere nome, dimensione e data dei file presenti nel tuo Drive, ma guarda solo le cartelle che colleghi e apre i file solo se scegli di contare le pagine dei PDF.',
  'auth.signin.last': 'Ultimo account: {email}',
  'auth.signin.button': 'Accedi con Google',
  'auth.signin.working': 'Accesso in corso…',
  'auth.signin.loading': 'Caricamento dell’accesso Google…',
  'auth.signin.readyAgain': 'Google è pronto. Premi il pulsante per accedere.',
  'auth.switching': 'In attesa di Google. La sessione attuale resta aperta.',
  'auth.cancel': 'Annulla',
  'auth.dismiss': 'Chiudi',
  'auth.err.cancelled': 'Accesso annullato.',
  'auth.err.popup': 'La finestra di accesso è stata bloccata. Consenti i popup per questo sito e riprova.',
  'auth.err.scopes': 'Cantiere ha bisogno del permesso di conservare i propri dati nel tuo Google Drive. Accedi di nuovo e lascia selezionata quella casella.',
  'auth.err.offline': 'Impossibile raggiungere Google. Controlla la connessione e riprova.',
  'auth.err.account': 'Non è stato possibile verificare l’account Google, quindi l’accesso non è stato completato. Riprova.',
  'auth.err.generic': 'Accesso non riuscito. Riprova.',
  'auth.account.label': 'Account Google',
  'auth.menu.label': 'Menu account',
  'auth.signout': 'Esci',
  'auth.switch': 'Usa un altro account',
  'auth.expired': 'La sessione è scaduta. Il tuo lavoro resta salvato su questo dispositivo.',
  'auth.expired.action': 'Accedi di nuovo',
  'auth.local.notice': 'Modalità solo locale: l’accesso con Google non è configurato, quindi i cantieri restano solo in questo browser.',
}
