import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRelease } from './release-journal.mjs';
const queue = {
  firstDue: '2026-12-14T06:00:00Z', intervalMinutes: 60, timezone: 'America/Los_Angeles',
  entries: [1, 2, 3, 4].map(id => ({ id, slug: 'story-' + id }))
};
test('nothing early, one slot only and preserve dates on retries', () => {
  const early = makeRelease(queue, '', '2026-12-14T05:59:59Z');
  assert.equal(early.released.length, 0);
  const first = makeRelease(queue, early.content, '2026-12-14T06:00:00Z');
  assert.equal(first.released.length, 1);
  assert.match(first.content, /December 13, 2026/);
  assert.doesNotMatch(first.content, /article2/);
  const retry = makeRelease(queue, first.content, '2026-12-14T06:59:59Z');
  assert.equal(retry.content, first.content);
  const late = makeRelease(queue, first.content, '2026-12-21T08:12:00Z');
  assert.deepEqual(late.released.map(x => x.id), [2]);
  assert.match(late.content, /December 21, 2026/);
  assert.match(late.content, /2026-12-14T06:00:00.000Z/);
  assert.equal(late.nextDue, '2026-12-21T15:00:00.000Z');
  assert.equal(makeRelease(queue, late.content, '2026-12-21T10:00:00Z').released.length, 0);
});
test('reject duplicates, reordered releases or damaged history', () => {
  const run = makeRelease(queue, '', queue.firstDue);
  assert.throws(() => makeRelease({...queue, entries: [...queue.entries, queue.entries[0]]}, '', queue.firstDue));
  assert.throws(() => makeRelease({...queue, entries: [...queue.entries].reverse()}, run.content, queue.firstDue));
  assert.throws(() => makeRelease(queue, 'damaged', queue.firstDue));
});

test('Pacific editions permit one reserve release per window even below 40',()=>{
  const q={...queue,editionHoursPT:[7,13,19]};
  const morning=makeRelease(q,'','2026-12-16T15:15:00Z');
  assert.equal(morning.nextDue,'2026-12-16T21:00:00.000Z');
  assert.equal(makeRelease(q,morning.content,'2026-12-16T20:59:00Z').released.length,0);
  const lunch=makeRelease(q,morning.content,'2026-12-16T21:00:00Z');
  assert.equal(lunch.released.length,1);
  const evening=makeRelease(q,lunch.content,'2026-12-17T03:00:00Z');
  assert.equal(evening.nextDue,'2026-12-17T15:00:00.000Z');
  assert.equal(makeRelease(q,evening.content,'2026-12-17T12:59:00Z').released.length,0);
});
