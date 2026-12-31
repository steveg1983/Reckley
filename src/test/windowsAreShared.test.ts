/**
 * A window is `common/Modal`: announced by its title, closed by Escape, above
 * the phone's bottom bar, and holding the page still behind it. Fourteen were
 * drawn by hand and most had none of that (31 Dec 2026).
 *
 * A file here covers the screen on purpose and says why.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(process.cwd(), 'src');

const COVERS_THE_SCREEN: Record<string, string> = {
  'components/common/Modal.tsx': 'the shared window',
  'components/common/AskUserHost.tsx': 'the app’s own question, with its own keys',
  'components/AddWithoutCategoryConfirm.tsx': 'a question, with its own keys',
  'components/BulkDeleteTransactionsConfirm.tsx': 'a question, with its own keys',
  'components/DeleteTransactionConfirm.tsx': 'a question, with its own keys',
  'components/TransferRepointDialog.tsx': 'a question, with its own keys',
  'components/csvImport/DeleteProfileConfirm.tsx': 'a question, with its own keys',
  'components/csvImport/ProfileNameDialog.tsx': 'a question, with its own keys',
  'components/BalanceReminderCard.tsx': 'the owner’s ruling: it takes no focus and traps nothing',
  'components/EnhancedNotificationBell.tsx': 'the bell’s panel',
  'components/KeyboardShortcutsHelp.tsx': 'a panel, with its own keys',
  'components/Layout.tsx': 'the menu’s backdrop',
  'components/MobileBottomNav.tsx': 'the phone menu',
  'components/MobileBottomSheet.tsx': 'the phone’s sheet, which shares the stacking rule',
  'components/assistant/AskAssistant.tsx': 'the assistant’s panel'
};

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return files(path);
  return entry.name.endsWith('.tsx') && !entry.name.includes('.test.') ? [path] : [];
});

describe('windows', () => {
  it('are the shared one, unless listed here with a reason', () => {
    const drawn = files(SRC)
      .filter(path => readFileSync(path, 'utf8').includes('fixed inset-0'))
      .map(path => relative(SRC, path))
      .sort();
    expect(drawn).toEqual(Object.keys(COVERS_THE_SCREEN).sort());
  });
});
