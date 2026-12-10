'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { Clock } = require('./timing.js');
const { ProbeSurface, hashString } = require('./probe_surface.js');

const CHAIN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const diag = (...a) => console.error('[vm_runner]', ...a);

function loadProfile(profileId, folder) {
  const p = path.join(folder, 'profiles', `${profileId}.json`);
  let prof;
  try {
    prof = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    throw Object.assign(new Error(`profile ${profileId}: unreadable (${e.message})`), { field: 'file' });
  }
  const need = (cond, field, detail) => {
    if (!cond) throw Object.assign(new Error(`profile ${profileId}: invalid field ${field} — ${detail || 'missing/invalid'}`), { field });
  };
  need(typeof prof.id === 'string' && prof.id, 'id');
  need(prof.engine === 'chromium' || prof.engine === 'webkit', 'engine');
  need(prof.transport && typeof prof.transport.user_agent === 'string', 'transport.user_agent');
  need(typeof prof.transport.impersonate === 'string', 'transport.impersonate');
  need(prof.browser && typeof prof.browser.screen === 'object', 'browser.screen');
  need(prof.navigator && typeof prof.navigator.hardware_concurrency === 'number', 'navigator.hardware_concurrency');
  need(prof.timing && prof.timing.startup_ms >= 0 && prof.timing.pending_ms >= 0, 'timing.*');
  need(prof.transport.user_agent === CHAIN_UA, 'transport.user_agent',
    'must equal the chain UA (rule 7) — a profile whose UA the chain never sends fails validation and the runner falls back to chrome-win (§11.1)');
  return prof;
}

function lenientAtob(s) {
  return Buffer.from(String(s), 'base64').toString('binary');   
}
function btoaBin(s) {
  return Buffer.from(String(s), 'binary').toString('base64');
}

function buildSandbox(clock) {
  const t0 = clock.originMs;
  const sandbox = {};
  sandbox.window = sandbox;          
  sandbox.self = sandbox;
  sandbox.document = {
    hidden: false,                   
    readyState: 'complete',
    addEventListener() {},
    removeEventListener() {},
  };
  sandbox.performance = {
    timeOrigin: t0,
    timing: { navigationStart: t0 },
    now: () => clock.now(),
  };
  sandbox.setTimeout = setTimeout;   
  sandbox.clearTimeout = clearTimeout;
  sandbox.setImmediate = setImmediate;
  sandbox.clearImmediate = clearImmediate;

  sandbox.atob = lenientAtob;        
  sandbox.btoa = btoaBin;            

  return sandbox;
}

async function runVm(folder, vmName, clock) {
  const vmDir = path.join(folder, 'assets', 'vm', vmName);
  const vmJs = fs.readFileSync(path.join(vmDir, 'vm.js'), 'utf8');     
  const bc = fs.readFileSync(path.join(vmDir, 'bc.txt'), 'utf8').trim(); 
  const prefix = bc.slice(0, 3) + '_';

  const sandbox = buildSandbox(clock);
  const ctx = vm.createContext(sandbox);

  const errors = [];
  let botguard = null;

  vm.runInContext(vmJs, ctx, { filename: `${vmName}/vm.js` });
  botguard = sandbox.botguard;
  if (!botguard || botguard.m !== 41) {
    throw Object.assign(new Error(`boot: botguard.m !== 41 (${botguard && botguard.m})`), { tag: 'vm_boot_failed' });
  }
  if (typeof botguard[prefix] !== 'function') {
    throw Object.assign(new Error(`boot: botguard.${prefix} is not a function (have: ${Object.keys(botguard).join(',')})`),
      { tag: 'vm_handler_arity' });
  }

  const env = { callbacks: [], called: 0 };
  const envFn = function () {
    env.called++;
    for (let i = 0; i < arguments.length; i++) {
      if (typeof arguments[i] === 'function') env.callbacks.push(arguments[i]);
    }
  };

  const timingCb = function () {};                     
  const twoElem = [function () {}, function () {}];    
  const cfgJson = JSON.stringify({ t: 30000 });        

  const drain = () => new Promise((r) => setImmediate(r));
  let bgdata = null;
  const notes = [];
  let delivered = null;
  const collector = (w) => { if (typeof w === 'string' && w[0] === '!') delivered = w; };

  try {
    const prog = botguard.bg(bc, envFn, undefined, undefined, timingCb, twoElem, cfgJson, undefined);
    if (prog && typeof prog.invoke === 'function') {

      let tok = null;
      try { tok = prog.invoke(null, undefined, ''); } catch (e) { errors.push(`invoke-sync: ${e && e.message}`); }
      if (typeof tok === 'string' && tok[0] === '!') bgdata = tok;
      else if (typeof tok === 'string' && tok.startsWith('E:')) {

        errors.push(`vm-internal: ${tok.slice(0, 120)}`);
        notes.push(`sync invoke returned the VM error string (${tok.slice(0, 60)})`);
      } else if (tok != null) {
        notes.push(`sync invoke returned ${typeof tok} (${String(tok).slice(0, 24)})`);
      }

      if (!bgdata) {
        try { prog.invoke(collector, true, ''); } catch (e) { errors.push(`invoke-async: ${e && e.message}`); }
        for (let i = 0; i < 50 && !bgdata; i++) {
          await drain();
          if (delivered) bgdata = delivered;
        }
      }
      if (!bgdata) notes.push('bg entry: no "!" token after sync + async with drained waits');
    } else {
      notes.push('bg entry returned no invoke() function');
      errors.push('vm_handler_arity: bg returned no invoke()');
    }
  } catch (e) {
    errors.push(`bg entry: ${e && e.message}`);
  }

  if (!bgdata) {
    delivered = null;
    try {
      const inst = botguard.a(bc, envFn, undefined, undefined, timingCb, twoElem, cfgJson, undefined);
      const invokeFn = Array.isArray(inst) ? inst[0] : (inst && inst.invoke);
      if (typeof invokeFn === 'function') {
        let tok = null;
        try { tok = invokeFn(collector); } catch (e) { errors.push(`a-invoke: ${e && e.message}`); }
        if (typeof tok === 'string' && tok[0] === '!') bgdata = tok;
        for (let i = 0; i < 50 && !bgdata; i++) {
          await drain();
          if (delivered) bgdata = delivered;
        }
        if (!bgdata) notes.push('a entry: no "!" token after sync + drained waits');
      } else {
        notes.push('a entry returned no invocable function');
        errors.push('vm_handler_arity: a entry returned no invoke');
      }
    } catch (e) {
      errors.push(`a entry: ${e && e.message}`);
    }
  }

  return { bgdata, errors, notes, prefix, booted: true };
}

async function emit(opts = {}) {
  const t0 = Date.now();
  const folder = __dirname;
  let profileId = opts.profile || 'chrome-win';
  const vmName = opts.vm || 'script_1';
  const out = {
    ok: false, runner: 'node-vm', profile: profileId, engine: null, vm: vmName,
    url: opts.url || '', sitekey: opts.sitekey || '',
    fingerprint: null, fingerprint_hash: null, fingerprint_encrypted: null,
    oc: null, oc_encrypted: null, ch: null, bgdata: null,
    encrypted: false, head_hash: 'recorded', errors: 0, elapsed_ms: 0,
  };
  const fail = (tag, msg) => {
    out.error = tag;
    out.detail = String(msg || tag).slice(0, 300);
    out.elapsed_ms = Date.now() - t0;
    diag(`emit failed: ${tag} — ${out.detail}`);
    return out;
  };

  let profile;
  try {
    profile = loadProfile(profileId, folder);
  } catch (e) {
    if (profileId !== 'chrome-win' && e.field === 'transport.user_agent') {

      diag(`profile ${profileId} failed validation (${e.message}) — falling back to chrome-win`);
      out.fallback_from = profileId;
      profileId = 'chrome-win';
      out.profile = profileId;
      try { profile = loadProfile(profileId, folder); } catch (e2) { return fail('profile_invalid', e2.message); }
    } else {
      return fail('profile_invalid', e.message);
    }
  }
  out.engine = profile.engine;

  let store;
  try {
    store = JSON.parse(fs.readFileSync(path.join(folder, profile.answers || 'answers/fingerprint.json'), 'utf8'));
  } catch (e) {
    return fail('answers_missing', `answers store unreadable: ${e.message}`);
  }

  const clock = new Clock();
  let surface, fingerprintSer, ocSer;
  try {
    surface = new ProbeSurface(profile, store, clock, {
      url: opts.url, sitekey: opts.sitekey,
      headBloom: opts.headBloom || null,
      pageText: opts.pageText || null,
    });
    out.head_hash = opts.headBloom ? 'computed' : 'recorded';
    fingerprintSer = surface.fingerprintSerialization();
    ocSer = surface.ocSerialization();
  } catch (e) {
    return fail('consistency_failed', `probe assembly: ${e.message}`);
  }

  const built = {
    profileUaAnswer: profile.transport.user_agent,
    screenAnswer: [profile.browser.screen.width, profile.browser.screen.height],
    dprAnswer: profile.browser.device_pixel_ratio,
    clockAnswer: Math.trunc(clock.now()) / 10,
  };
  const gateErrs = surface.consistencyCheck(built);
  if (gateErrs.length) return fail('consistency_failed', gateErrs.join('; '));

  let vmRes = { bgdata: null, errors: [], notes: [], booted: false, prefix: null };
  try {
    vmRes = await runVm(folder, vmName, clock);
  } catch (e) {
    return fail(e.tag || 'vm_boot_failed', e.message);
  }

  out.ok = true;
  out.fingerprint = fingerprintSer;
  out.fingerprint_hash = hashString(fingerprintSer);
  out.fingerprint_encrypted = null;   
  out.oc = ocSer;
  out.oc_encrypted = null;            
  out.ch = hashString(ocSer);
  out.bgdata = vmRes.bgdata || null;
  out.errors = vmRes.errors.length;
  out.vm_detail = { prefix: vmRes.prefix, booted: vmRes.booted, notes: vmRes.notes, host_errors: vmRes.errors };
  out.elapsed_ms = Date.now() - t0;
  diag(`emit ok profile=${profileId} engine=${profile.engine} vm=${vmName} (prefix ${vmRes.prefix}) ` +
       `bgdata=${vmRes.bgdata ? 'yes(len=' + vmRes.bgdata.length + ')' : 'null'} errors=${out.errors} ` +
       `fp_hash=${out.fingerprint_hash} ch=${out.ch} in ${out.elapsed_ms}ms`);
  return out;
}

module.exports = { emit, loadProfile, buildSandbox, runVm, lenientAtob, btoaBin, CHAIN_UA };
