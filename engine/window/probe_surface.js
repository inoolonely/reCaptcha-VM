'use strict';

const crypto = require('crypto');
const { probeMarks } = require('./timing.js');

const SIGNAL_IDS = [4, 5, 16, 17, 18, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40,
  41, 42, 44, 45, 46, 47, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64,
  65, 67, 68, 69, 70, 71, 72, 73, 77, 78];
const FILLER_IDS = [43, 48, 66, 79];   
const VM_KEYS = [417, 727, 150, 545, 370, 779, 659, 959, 895, 1092, 41, 43, 549, 352, 360,
  1278, 1422, 614, 2033, 1313, 1994, 1310, 291];

const SCHEDULER = [42, 45, 53, 30, 28, 54, 29, 31, 32, 33, 34, 35, 37, 36, 38, 39, 43, 40, 41,
  46, 48, 57, 58, 60, 61, 62, 63, 64, 66, 68, 69, 71, 72, 79, 55];

function toSigned32(n) {
  n = n >>> 0;
  if (n >= 0x80000000) n -= 0x100000000;
  return n;
}
function hashString(data, numAt = 0) {
  for (let i = 0; i < data.length; i++) {
    numAt = toSigned32((((numAt << 5) - numAt) + data.charCodeAt(i)) >>> 0);
  }
  return numAt;
}

function seedRcA() {
  return crypto.randomBytes(9).toString('base64');
}

function signal4(sitekey, rcA) {
  const key = Buffer.from(String(rcA) + '6d', 'utf8');
  return crypto.createHmac('sha256', key).update(String(sitekey), 'utf8').digest('hex').slice(0, 4);
}

function filler(clock, marks) {
  const value = crypto.randomBytes(11).toString('base64');
  const m = marks.length ? marks[Math.floor(Math.random() * marks.length)] : { duration: 1 };
  return [value, (Math.floor(Math.random() * 0x7fffffff) >>> 0), m.duration + 1];
}

class ProbeSurface {
  
  constructor(profile, store, clock, ctx) {
    this.profile = profile;
    this.store = store || { signals: {}, vm_keys: {} };
    this.clock = clock;
    this.ctx = ctx || {};
    this.rcA = seedRcA();
    this.marks = probeMarks(clock, SCHEDULER.length, profile.timing || {});
    this.computedCount = 0;
    this.replayedCount = 0;
    this.fillerCount = 0;
  }

  _elapsed(i) {
    const m = this.marks[i % this.marks.length] || { duration: 1 };
    return Math.max(1, Math.round(m.duration));
  }

  signalsArray() {
    const arr = new Array(79).fill(null);
    const store = this.store.signals || {};
    for (const id of SIGNAL_IDS) {
      const e = store[String(id)];
      const el = this._elapsed(id);
      if (e && e.treatment === 'replayed' && e.value !== null && e.value !== undefined) {
        this.replayedCount++;

        arr[id] = (e.key !== undefined)
          ? [e.value, e.key, e.elapsed != null ? e.elapsed : el]
          : e.value;
        continue;
      }

      this.computedCount++;
      arr[id] = this._computedSignal(id, el);
    }
    for (const id of FILLER_IDS) {

      if (id < arr.length) {
        this.fillerCount++;
        arr[id] = filler(this.clock, this.marks);   
      }
    }
    return arr;
  }

  _computedSignal(id, el) {
    const p = this.profile;
    const u = this.ctx.url || '';
    const nowEpoch = Math.round(this.clock.epochMs());
    switch (id) {
      case 4: return signal4(this.ctx.sitekey || '', this.rcA);            
      case 5: return 11;                                                   
      case 16: return this.ctx.headBloom || 'yM5Us/j/fn6EDgtmPlP4Pxj605nMJN9dRYHyy5Mn'; 
      case 17: return 2;                                                   
      case 18: return Buffer.from(this.rcA).toString('base64');            
      case 27: return JSON.stringify(u);                                   
      case 28: return 'false';                                             
      case 29: return '"e2a3cd70"';                                        
      case 30: return 0;                                                   
      case 31: return '"d41d8cd9"';                                        
      case 32: return JSON.stringify('');                                  
      case 33: return 0;                                                   
      case 34: return '"d754d2d3"';                                        
      case 35: return '"bA=="';                                            
      case 36: return 'h2';                                                
      case 37: return Math.round(this.clock.now());                        
      case 38: return Math.max(0, Math.round(this.clock.now() / 10));      
      case 39: return 0;                                                   
      case 40: return 0;                                                   
      case 41: return '"bA=="';                                            
      case 42: return '"bXVkLTQ="';                                        
      case 44: return '["bCBvtfE9rMP2jG1FT",0,0,"-1,-1"]';                 
      case 45: return 1;                                                   
      case 46: return '0:0';                                               
      case 47: return 0;                                                   
      case 49: return 'h2-0';                                              
      case 50: return [[0, Math.round(this.clock.epochMs())]];             
      case 51: return this.ctx.pageText ? countKeywords(this.ctx.pageText.bodyText || '') : 0;
      case 52: return 10 * 0 + 0;                                          
      case 53: return u.slice(0, 100).length;                              
      case 54: return false;                                               
      case 55: return '[]';                                                
      case 56: return '-1,-1';                                             
      case 57: return this.ctx.pageText ? (this.ctx.pageText.scriptHosts || []) : [];
      case 58: return '';                                                  
      case 59: return '';                                                  
      case 60: return [];                                                  
      case 61: return [];                                                  
      case 62: return this.ctx.pageText ? (this.ctx.pageText.title || '') : '';
      case 63: return [];                                                  
      case 64: return Math.round(this.clock.now());                        
      case 65: return '';                                                  
      case 67: return [p.browser.screen.width, p.browser.screen.height, p.browser.inner_width, p.browser.outer_height];
      case 68: return [new Date().getTimezoneOffset(), null, nowEpoch];
      case 69: return null;                                                
      case 70: return [];                                                  
      case 71: return [Math.round(4.3e6 + this.clock.rawMs() * 1000), 1.2e9, 3.8e8]; 
      case 72: {                                                           
        const brands = [['Not_A Brand', '8'], ['Chromium', '120'], ['Google Chrome', '120']];
        return [brands, 0, p.navigator.platform === 'Win32' ? 'Windows' : 'macOS'];
      }
      case 73: return [[null, 3, 0, p.transport.user_agent], null, null];  
      case 77: return nowEpoch;                                            
      case 78: return JSON.stringify('');                                  
      default: return null;
    }
  }

  vmSignals() {
    const store = this.store.vm_keys || {};
    const out = [];
    for (const k of VM_KEYS) {
      const e = store[String(k)] || {};
      const ce = this._elapsed(k);
      const ee = Math.max(1, Math.round(ce / 10));
      let value = null;
      if (e.treatment === 'replayed' && e.value !== null && e.value !== undefined) {
        this.replayedCount++;
        value = e.value;
      } else {
        this.computedCount++;
        value = this._computedVmKey(k);
      }
      out.push([null, ce, ee, value]);   
    }
    return out;
  }

  _computedVmKey(k) {
    const p = this.profile;
    const page = this.ctx.pageText || {};
    switch (k) {
      case 417: return p.transport.user_agent;
      case 545: return false;
      case 370: return p.navigator.max_touch_points;
      case 1278: return Math.trunc(this.clock.now()) / 10;                 
      case 1092: return [Math.round(this.clock.now()), Math.round(this.clock.now() + 1.2),
        Math.round(this.clock.now() + 40), Math.round(this.clock.now() + 90), 0];
      case 659: return [[], [], 0, 0];                                     
      case 959: return [];                                                 
      case 352: return [];                                                 
      case 779: return page.forms || [null, null, null, null, 'false'];    
      case 727: return page.prices || [];                                  
      case 150: return page.links || [];                                   
      case 360: return page.pricesTotal || 0;                              
      case 41: return 0;                                                   
      case 43: return 0;                                                   
      case 549: return [];                                                 
      case 895: return [[[true, Math.round(this.clock.epochMs())]]];       
      case 1422: return [];                                                
      case 614: return [0.87, true, 0, 0];                                 
      case 1313: return ['undefined', 0];                                  
      case 1994: return [p.navigator.hardware_concurrency, p.navigator.device_memory, 0];
      case 1310: return [p.webgl.renderer, p.webgl.vendor, 0];
      case 291: return {};                                                 
      case 2033: return ['0', -1, -1, 999];                                
      default: return null;
    }
  }

  fingerprintSerialization() {
    return JSON.stringify(this.signalsArray());
  }

  
  ocSerialization() {
    const vm = this.vmSignals();
    return JSON.stringify([[vm]]);
  }

  consistencyCheck(built) {
    const p = this.profile;
    const errs = [];
    if (built.profileUaAnswer !== undefined && built.profileUaAnswer !== p.transport.user_agent) {
      errs.push('Idx-417 UA answer != profile transport.user_agent');
    }
    if (built.screenAnswer && (built.screenAnswer[0] !== p.browser.screen.width ||
        built.screenAnswer[1] !== p.browser.screen.height)) {
      errs.push('Idx-67 screen answer != profile browser.screen');
    }
    if (built.dprAnswer !== undefined && built.dprAnswer !== p.browser.device_pixel_ratio) {
      errs.push('device_pixel_ratio answer != profile');
    }
    const t = p.timing || {};
    if ((t.startup_ms != null && t.startup_ms < 0) || (t.pending_ms != null && t.pending_ms < 0)) {
      errs.push('profile timing.* must be non-negative');
    }

    if (built.clockAnswer != null && (!Number.isFinite(built.clockAnswer) || built.clockAnswer < 0)) {
      errs.push('Idx-1278 clock answer is not a non-negative number');
    }
    return errs;
  }
}

function countKeywords(text) {
  if (!text) return 0;
  const m = text.match(/try again|incorrect|invalid|declined/gi);
  return m ? m.length : 0;
}

module.exports = {
  ProbeSurface, SIGNAL_IDS, FILLER_IDS, VM_KEYS, SCHEDULER,
  hashString, toSigned32, signal4, seedRcA, countKeywords,
};
