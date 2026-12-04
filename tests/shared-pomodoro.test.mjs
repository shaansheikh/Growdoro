import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeSnapshot, makeGrowdoroSessionId, pendingSessions, UUID } from '../lib/shared-pomodoro.ts';

const owner = '12345678-9abc-4def-8123-000000000001';
const source = '88888888888848888888888888888888';
const oldest = 1700000000000;
const done = { sessionId: source, startedAt: oldest, completedAt: oldest + 60000, durationMs: 60000 };
const base = { timer: { status: 'idle', phase: 'focus', endsAt: null, remainingMs: 0, version: 2 }, serverNow: oldest + 65000 };

test('same focus completion produces one stable existing-schema Growdoro session', () => {
  const snapshot = decodeSnapshot({ ...base, history: [done, { ...done, sessionId: '88888888-8888-4888-8888-888888888888' }] });
  const rows = pendingSessions(snapshot, owner, oldest);
  assert.deepEqual(rows, pendingSessions(snapshot, owner, oldest));
  assert.equal(rows.length, 1);
  assert.match(rows[0].id, UUID);
  assert.notEqual(rows[0].id, makeGrowdoroSessionId(owner.replace(/1$/, '2'), source));
  assert.deepEqual(rows[0].fields, { sessionId: owner, createdAt: oldest, completedAt: oldest + 60000,
    timeInSeconds: 60, timeRemaining: 0, paused: false, type: 'focus' });
  assert.ok(!('rewardsClaimedAt' in rows[0].fields));
});

test('excludes old, unfinished, malformed or future completions', () => {
  const candidates = [done, {...done, sessionId: 'invalid'}, {...done, startedAt: oldest + 61000},
    {...done, completedAt: oldest + 99900}, {...done, durationMs: 0}];
  const snapshot = decodeSnapshot({ ...base, history: candidates });
  assert.equal(snapshot.history.length, 1);
  assert.deepEqual(pendingSessions(snapshot, owner, done.completedAt + 1), []);
  assert.throws(() => decodeSnapshot({ ...base, history: [], timer: { ...base.timer, status:'running' } }), /Invalid timer/);
});
