import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRelease } from './release-journal.mjs';
const queue = {
  firstDue: '2026-12-14T06:00:00Z', intervalMinutes: 60, timezone: 'America/Vancouver',
  entries: [1, 2, 3, 4].map(id => ({ id, slug: 'story-' + id }))
};
test('nothing early, catch up missed slots once and preserve dates on retries', () => {
  const early = makeRelease(queue, '', '2026-12-14T05:59:59Z');
  assert.equal(early.released.length, 0);
  const first = makeRelease(queue, early.content, '2026-12-14T06:00:00Z');
  assert.equal(first.released.length, 1);
  assert.match(first.content, /December 13, 2026/);
  assert.doesNotMatch(first.content, /article2/);
  const retry = makeRelease(queue, first.content, '2026-12-14T06:59:59Z');
  assert.equal(retry.content, first.content);
  const late = makeRelease(queue, first.content, '2026-12-14T08:12:00Z');
  assert.deepEqual(late.released.map(x => x.id), [2,3]);
  assert.match(late.content, /December 14, 2026/);
  assert.match(late.content, /2026-12-14T06:00:00.000Z/);
  assert.equal(late.nextDue, '2026-12-14T09:00:00.000Z');
  assert.equal(makeRelease(queue, late.content, '2026-12-14T10:00:00Z').missing, 1);
});
test('reject duplicates, reordered releases or damaged history', () => {
  const run = makeRelease(queue, '', queue.firstDue);
  assert.throws(() => makeRelease({...queue, entries: [...queue.entries, queue.entries[0]]}, '', queue.firstDue));
  assert.throws(() => makeRelease({...queue, entries: [...queue.entries].reverse()}, run.content, queue.firstDue));
  assert.throws(() => makeRelease(queue, 'damaged', queue.firstDue));
});
