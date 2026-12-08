/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGlobalShortcut } from '../../state/interaction-contract';
import {
  normalizeWorkspaceDensity,
  normalizeWorkspaceTheme
} from '../workspace-preferences';

test('WP-01: resolveGlobalShortcut safely ignores undefined or empty event.key without throwing', () => {
  const resultUndefined = resolveGlobalShortcut(
    {
      key: undefined,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false
    },
    { isTextInputFocused: false }
  );
  assert.equal(resultUndefined, null);

  const resultEmpty = resolveGlobalShortcut(
    {
      key: '',
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false
    },
    { isTextInputFocused: false }
  );
  assert.equal(resultEmpty, null);

  const cmdK = resolveGlobalShortcut(
    {
      key: 'K',
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false
    },
    { isTextInputFocused: true }
  );
  assert.deepEqual(cmdK, { type: 'OPEN_COMMAND_PALETTE' });

  const esc = resolveGlobalShortcut(
    {
      key: 'Escape',
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false
    },
    { isTextInputFocused: true }
  );
  assert.deepEqual(esc, { type: 'ESCAPE_CANCEL' });
});

test('WP-01: workspace preference normalizers fall back deterministically to safe defaults', () => {
  assert.equal(normalizeWorkspaceTheme('studio-dark'), 'studio-dark');
  assert.equal(normalizeWorkspaceTheme('atelier-light'), 'atelier-light');
  assert.equal(normalizeWorkspaceTheme('unknown-theme'), 'atelier-light');
  assert.equal(normalizeWorkspaceTheme(null), 'atelier-light');

  assert.equal(normalizeWorkspaceDensity('compact'), 'compact');
  assert.equal(normalizeWorkspaceDensity('comfortable'), 'comfortable');
  assert.equal(normalizeWorkspaceDensity('invalid'), 'comfortable');
  assert.equal(normalizeWorkspaceDensity(undefined), 'comfortable');
});
