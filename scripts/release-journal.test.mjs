import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRelease } from './release-journal.mjs';
const queue = {
  firstDue: '2026-12-14T06:00:00Z', intervalMinutes: 60, timezone: 'America/Vancouver',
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
  assert.equal(late.nextDue, '2026-12-28T08:12:00.000Z');
  assert.equal(makeRelease(queue, late.content, '2026-12-22T10:00:00Z').released.length, 0);
});
test('reject duplicates, reordered releases or damaged history', () => {
  const run = makeRelease(queue, '', queue.firstDue);
  assert.throws(() => makeRelease({...queue, entries: [...queue.entries, queue.entries[0]]}, '', queue.firstDue));
  assert.throws(() => makeRelease({...queue, entries: [...queue.entries].reverse()}, run.content, queue.firstDue));
  assert.throws(() => makeRelease(queue, 'damaged', queue.firstDue));
});

test('daily above 40, weekly at 40',()=>{
  const q={...queue,entries:Array.from({length:42},(_,id)=>({id:id+1,slug:'post-'+id}))};
  const first=makeRelease(q,'',q.firstDue);
  const second=makeRelease(q,first.content,'2026-12-15T06:00:00Z');
  assert.equal(second.remaining,40);
  assert.equal(second.nextDue,'2026-12-22T06:00:00.000Z');
  assert.equal(makeRelease(q,second.content,'2026-12-16T06:00:00Z').released.length,0);
});
