'use strict';

const crypto = require('crypto');

const INTERVAL_US = 100;          
const ASSUMED_HEADER_BYTES = 300; 

function fmix64(h) {
  let x = BigInt.asUintN(64, BigInt(h));
  x ^= x >> 33n;
  x = BigInt.asUintN(64, x * 0xff51afd7ed558ccdn);
  x ^= x >> 33n;
  x = BigInt.asUintN(64, x * 0xc4ceb9fe1a85ec53n);
  x ^= x >> 33n;
  return x;
}

class Clock {
  
  constructor(opts = {}) {
    this._secret = opts.secretHex
      ? BigInt('0x' + opts.secretHex)
      : BigInt.asUintN(64, BigInt('0x' + crypto.randomBytes(8).toString('hex')));

    this._t0 = process.hrtime.bigint();

    this._originUs = this._clampUs(this._rawNowUs());
    this.timeOriginMs = opts.timeOriginMs != null ? opts.timeOriginMs : Date.now();
  }

  _rawNowUs() {
    return Number((process.hrtime.bigint() - this._t0) / 1000n);
  }

  
  _clampUs(us) {
    const base = Math.floor(us / INTERVAL_US) * INTERVAL_US;
    const frac = (us - base) / INTERVAL_US;              
    const thr = Number(fmix64(BigInt(base) ^ this._secret) & ((1n << 53n) - 1n)) / Math.pow(2, 53);
    return frac < thr ? base : base + INTERVAL_US;
  }

  
  now() {
    const clampedUs = this._clampUs(this._rawNowUs());
    return Math.max(0, clampedUs - this._originUs) / 1000;
  }

  
  epochMs() {
    return this.timeOriginMs + this.now();
  }

  get originMs() {
    return this.timeOriginMs;
  }

  
  rawMs() {
    return this._rawNowUs() / 1000;
  }
}

function resourceTiming(clock, { name = 'https://www.gstatic.com/', durationMs, encodedBodySize = 0,
                                  profile, crossOrigin = true, startTimeMs = 0 }) {
  const rt = (profile && profile.resource_timing) || { redirect: 0, dns: 0.02, connect: 0.08, ttfb: 0.55, download: 0.35 };
  const d = Math.max(0, durationMs);
  const dnsEnd = startTimeMs + d * (rt.redirect + rt.dns);
  const connectEnd = dnsEnd + d * rt.connect;
  const responseStart = connectEnd + d * rt.ttfb;   
  const responseEnd = startTimeMs + d;
  const entry = {
    name,
    entryType: 'resource',
    startTime: startTimeMs,
    duration: d,
    initiatorType: 'script',
    nextHopProtocol: 'h2',                           
    workerStart: 0,
    redirectStart: 0,
    redirectEnd: 0,
    fetchStart: startTimeMs,
    domainLookupStart: startTimeMs + d * rt.redirect,
    domainLookupEnd: dnsEnd,
    connectStart: dnsEnd,
    secureConnectionStart: connectEnd - d * 0.04,
    connectEnd,
    requestStart: crossOrigin ? 0 : responseStart,   
    responseStart: crossOrigin ? 0 : responseStart,
    responseEnd,
    transferSize: crossOrigin ? 0 : encodedBodySize + ASSUMED_HEADER_BYTES,
    encodedBodySize: crossOrigin ? 0 : encodedBodySize,
    decodedBodySize: crossOrigin ? 0 : encodedBodySize,
  };
  return entry;
}

function probeMarks(clock, count, { startupMs = 119, pendingMs = 227 } = {}) {
  const emitAt = clock.now();
  const lastEnd = emitAt - pendingMs;
  const marks = [];
  let end = lastEnd;
  for (let i = 0; i < count; i++) {
    const step = 1 + Math.max(1, Math.round(clock.rawMs() / Math.max(1, count))); 
    const start = Math.max(startupMs, end - step);
    marks.push({ start, end, duration: end - start });
    end = start - 1;
    if (start <= startupMs) break;
  }
  return marks.reverse();
}

module.exports = { Clock, INTERVAL_US, ASSUMED_HEADER_BYTES, fmix64, resourceTiming, probeMarks };
