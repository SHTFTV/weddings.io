import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAdvisors, fetchSecurityScan} from './security-advisor-scan.mjs';

test('normalizes documented advisor response without dropping errors or changing accepted legacy keys', () => {
  assert.deepEqual(normalizeAdvisors({lints: [
    {name: '0028_anon_security_definer_function_executable', level: 'WARN'},
    {name: 'authenticated_security_definer_function_executable', level: 'WARN'},
    {name: 'rls_disabled_in_public', level: 'ERROR'},
    {name: 'unused_index', level: 'INFO'}
  ]}), {count: 3, findings: [
    {id: 'SUPA_anon_security_definer_function_executable', level: 'warn'},
    {id: 'SUPA_authenticated_security_definer_function_executable', level: 'warn'},
    {id: 'SUPA_rls_disabled_in_public', level: 'error'}
  ]});
  assert.deepEqual(normalizeAdvisors({lints: []}), {count: 0, findings: []});
});

test('unreadable responses and missing credentials cannot become an empty successful scan', async () => {
  for (const payload of [{}, [], {lints: [{}]}, {lints: [{name: 'finding', level: 'UNKNOWN'}]}]) assert.throws(() => normalizeAdvisors(payload));
  await assert.rejects(fetchSecurityScan({projectRef: 'example'}), /ACCESS_TOKEN/);
  await assert.rejects(fetchSecurityScan({token: 'private'}), /PROJECT_REF/);
  await assert.rejects(fetchSecurityScan({token: 'private', projectRef: 'example', fetcher: async () => ({ok: false, status: 403})}), /HTTP 403/);
});

test('post-deploy checks reject errors, unexpected warnings and missing lints', async () => {
  const {spawnSync} = await import('node:child_process');
  const check = payload => {
    const setup = 'globalThis.fetch = async () => Response.json(' + JSON.stringify(payload) + ');';
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', setup + 'await import("./scripts/scan-supabase-live-security.mjs")'], {
      env: {SUPABASE_ACCESS_TOKEN: 'fixture', SUPABASE_PROJECT_REF: 'fixture'}, encoding: 'utf8'
    });
    return run.status;
  };
  const known = {level:'WARN', name:'anon_security_definer_function_executable', metadata:{name:'get_event_by_code', schema:'public'}};
  assert.equal(check({lints:[known]}), 0);
  assert.equal(check({lints:[{...known, name:'0028_' + known.name}]}), 0);
  for (const payload of [{}, [], {lints:[{...known, level:'ERROR'}]}, {lints:[{...known, metadata:{name:'unknown'}}]}]) {
    assert.equal(check(payload), 1);
  }
});
