import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

/**
 * Spiegel der Empfänger-Logik aus OrdersService.loadingListNotifyRecipients:
 * admin@spedition-sperger.at ist immer dabei.
 */
function loadingListNotifyRecipients(raw?: string | null): string[] {
  const DEFAULT = 'admin@spedition-sperger.at';
  const source = raw || DEFAULT;
  const recipients = source
    .split(/[,;]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (!recipients.includes(DEFAULT)) {
    recipients.unshift(DEFAULT);
  }
  return [...new Set(recipients)];
}

describe('LOADING_LIST_NOTIFY Empfänger', () => {
  it('fällt auf admin@spedition-sperger.at zurück', () => {
    assert.deepEqual(loadingListNotifyRecipients(undefined), [
      'admin@spedition-sperger.at',
    ]);
    assert.deepEqual(loadingListNotifyRecipients(''), ['admin@spedition-sperger.at']);
  });

  it('ergänzt admin@ immer, auch wenn Env andere Adressen setzt', () => {
    assert.deepEqual(loadingListNotifyRecipients('zoll@spedition-sperger.at'), [
      'admin@spedition-sperger.at',
      'zoll@spedition-sperger.at',
    ]);
  });

  it('dedupliziert admin@ wenn bereits in der Liste', () => {
    assert.deepEqual(
      loadingListNotifyRecipients('admin@spedition-sperger.at,zoll@spedition-sperger.at'),
      ['admin@spedition-sperger.at', 'zoll@spedition-sperger.at'],
    );
  });
});
