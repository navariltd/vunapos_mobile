import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextVersion, parseVersion } from '../android-version-name.mjs';

test('fix releases increment patch without build metadata', () => {
  assert.equal(nextVersion('1.0.1', ['fix(printing): handle paper errors']), '1.0.2');
});
test('features increment minor and clear patch', () => {
  assert.equal(nextVersion('1.0.8', ['fix: a', 'feat(stock): add stock workspace']), '1.1.0');
});
test('breaking header and footer changes increment major', () => {
  assert.equal(nextVersion('1.9.2', ['feat(api)!: replace contract']), '2.0.0');
  assert.equal(nextVersion('1.9.2', ['fix: contract\n\nBREAKING CHANGE: remove obsolete API']), '2.0.0');
});
test('non-feature Android candidates increment patch', () => {
  assert.equal(nextVersion('1.2.0', ['style: align labels']), '1.2.1');
});
test('exact releases are stable', () => assert.equal(nextVersion('1.2.0', []), '1.2.0'));
test('rejects build suffixes, unsafe and malformed names', () => {
  for (const value of ['1.0.0+458', '1.0', '01.2.3', 'v1.2.3', '1.0.0-beta', '1.0.0\n', '99999999999999999999.0.0']) {
    assert.throws(() => parseVersion(value));
  }
});
