// Strings for keeping the projects in Drive. Spread into en.ts.
export const syncEn = {
  'sync.loading': 'Loading your projects from Drive…',
  'sync.saving': 'Saving…',
  'sync.saved': 'Saved',
  'sync.loadFailed': 'Your projects could not be loaded from Drive, so they cannot be edited now.',
  'sync.saveFailed': 'Not saved to Drive yet. Your changes are kept on this device.',
  'sync.err.auth': 'Sign in again to continue.',
  'sync.err.network': 'Check your connection.',
  'sync.err.rate': 'Google is limiting requests, or your Drive is full. Try again later.',
  'sync.err.newer': 'They were saved by a newer version of Cantiere. Reload the page.',
  'sync.err.unreadable': 'The file in Drive cannot be read. It was left untouched.',
  'sync.err.other': 'Something went wrong.',
  'sync.retry': 'Try again',
  'sync.import.title': 'Projects on this device',
  'sync.import.text': {
    one: 'This browser holds {count} project that is not in your Drive. Add it to this Google account?',
    other: 'This browser holds {count} projects that are not in your Drive. Add them to this Google account?',
  },
  'sync.import.add': 'Add to my Drive',
  'sync.import.later': 'Not now',
  'sync.leave': 'Some changes are not in Drive yet. They stay on this device and are sent the next time you sign in here with this account. Continue?',
} as const
