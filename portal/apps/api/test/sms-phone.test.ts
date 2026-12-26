import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizePhoneE164, phoneDigitsForSmsGateway } from '@sperger/shared';

describe('SMS Telefonnummern', () => {
  it('normalisiert AT-Nummern für Link Mobility', () => {
    assert.equal(normalizePhoneE164('0664 1234567'), '+436641234567');
    assert.equal(phoneDigitsForSmsGateway('+43 664 1234567'), '436641234567');
  });
});
