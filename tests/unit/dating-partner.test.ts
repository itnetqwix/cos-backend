import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datingPartnerProfile } from '../../src/services/dating-partner.js';

const match = {
  profileLowId: 'low',
  profileHighId: 'high',
  profileLow: { id: 'low', displayName: 'Low' },
  profileHigh: { id: 'high', displayName: 'High' },
};

test('match partner is never the viewer', () => {
  assert.equal(datingPartnerProfile(match, 'low')?.id, 'high');
  assert.equal(datingPartnerProfile(match, 'high')?.id, 'low');
});

test('partner selection still works when nested ids are the only match', () => {
  const nested = {
    profileLowId: 'other-low',
    profileHighId: 'other-high',
    profileLow: { id: 'viewer', displayName: 'Me' },
    profileHigh: { id: 'partner', displayName: 'Them' },
  };
  assert.equal(datingPartnerProfile(nested, 'viewer')?.id, 'partner');
});
