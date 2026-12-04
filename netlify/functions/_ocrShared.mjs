import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const require = createRequire(import.meta.url);
const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache = null;

function loadFirebaseProjectId() {
  if (process.env.VITE_FIREBASE_PROJECT_ID) {
    return process.env.VITE_FIREBASE_PROJECT_ID.trim();
  }
  try {
    const bundled = require('../../firebase-applet-config.json');
    if (bundled?.projectId) return String(bundled.projectId).trim();
  } catch {
    // fallback to fs
  }
  try {
    const candidates = [
      path.resolve(process.cwd(), 'firebase-applet-config.json'),
      path.resolve(import.meta.dirname || process.cwd(), '../../firebase-applet-config.json'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'));
        if (parsed?.projectId) return String(parsed.projectId).trim();
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function decodeBase64Url(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
}

async function getGoogleJwks() {
  const now = Date.now();
  if (jwksCache && now < jwksCache.expiresAt) {
    return jwksCache.keys;
  }
  const resp = await fetch(GOOGLE_JWKS_URL);
  if (!resp.ok) {
    throw new Error(`Failed to fetch Google JWKS (${resp.status})`);
  }
  const body = await resp.json();
  const keyMap = {};
  for (const k of body.keys || []) {
    if (k.kid) keyMap[k.kid] = k;
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600_000;
  jwksCache = { keys: keyMap, expiresAt: now + ttlMs };
  return keyMap;
}

export async function verifyFirebaseRequest(req) {
  const projectId = loadFirebaseProjectId();
  if (!projectId) return null;
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header;
  let payload;
  try {
    header = JSON.parse(decodeBase64Url(parts[0]).toString('utf-8'));
    payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf-8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid) return null;
  const jwks = await getGoogleJwks();
  const jwk = jwks[header.kid];
  if (!jwk) return null;

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signingInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf-8');
  const signature = decodeBase64Url(parts[2]);
  if (!crypto.verify('RSA-SHA256', signingInput, publicKey, signature)) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) return null;
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
  if (!payload.sub || typeof payload.sub !== 'string') return null;
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
  if (payload.email_verified !== true) return null;

  return { uid: payload.sub, email: payload.email };
}

export function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function numOrZero(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[,\s฿บาท]/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

const OCR_THAI_MONTHS = {
  'ม.ค.': 1, 'มกราคม': 1, 'มค': 1,
  'ก.พ.': 2, 'กุมภาพันธ์': 2, 'กพ': 2,
  'มี.ค.': 3, 'มีนาคม': 3, 'มีค': 3,
  'เม.ย.': 4, 'เมษายน': 4, 'เมย': 4,
  'พ.ค.': 5, 'พฤษภาคม': 5, 'พค': 5,
  'มิ.ย.': 6, 'มิถุนายน': 6, 'มิย': 6,
  'ก.ค.': 7, 'กรกฎาคม': 7, 'กค': 7,
  'ส.ค.': 8, 'สิงหาคม': 8, 'สค': 8,
  'ก.ย.': 9, 'กันยายน': 9, 'กย': 9,
  'ต.ค.': 10, 'ตุลาคม': 10, 'ตค': 10,
  'พ.ย.': 11, 'พฤศจิกายน': 11, 'พย': 11,
  'ธ.ค.': 12, 'ธันวาคม': 12, 'ธค': 12,
};

function toArabicOcrDigits(str) {
  const thai = '๐๑๒๓๔๕๖๗๘๙';
  return str.replace(/[๐-๙]/g, (c) => String(thai.indexOf(c)));
}

function normalizeOcrYear(rawYear) {
  if (rawYear < 100) {
    return rawYear >= 50 ? 2500 + rawYear - 543 : 2000 + rawYear;
  }
  if (rawYear >= 2400 && rawYear <= 2700) {
    return rawYear - 543;
  }
  if (rawYear >= 2050 && rawYear <= 2099) {
    return rawYear - 43;
  }
  return rawYear;
}

function normalizeOcrDateIso(rawDate) {
  const s = typeof rawDate === 'string' ? toArabicOcrDigits(rawDate).trim() : '';
  if (!s) return new Date().toISOString().slice(0, 10);

  const isoMatch = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const year = normalizeOcrYear(Number(isoMatch[1]));
    return `${year}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const dmyMatch = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = normalizeOcrYear(Number(dmyMatch[3]));
    return `${year}-${month}-${day}`;
  }

  const thaiMatch = s.match(/(\d{1,2})\s+([ก-๙.]+)\s+(\d{2,4})/);
  if (thaiMatch) {
    const day = thaiMatch[1].padStart(2, '0');
    const tok = thaiMatch[2].trim();
    const monthNum = OCR_THAI_MONTHS[tok] || OCR_THAI_MONTHS[tok.replace(/\.$/, '')];
    const year = normalizeOcrYear(Number(thaiMatch[3]));
    if (monthNum) {
      return `${year}-${String(monthNum).padStart(2, '0')}-${day}`;
    }
  }

  return new Date().toISOString().slice(0, 10);
}

export function parseBase64Payload(rawInput, fallbackMimeType, fileName) {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!raw) throw new Error('ไม่พบข้อมูลไฟล์ภาพหรือ PDF สำหรับอ่าน OCR');

  let detectedMime = '';
  let base64Data = raw;
  const dataUrlMatch = raw.match(/^data:([^;]+);base64,([\s\S]+)$/i);
  if (dataUrlMatch) {
    detectedMime = dataUrlMatch[1].trim().toLowerCase();
    base64Data = dataUrlMatch[2].trim();
  }

  let mimeType =
    detectedMime || (typeof fallbackMimeType === 'string' ? fallbackMimeType.trim().toLowerCase() : '');
  if (!mimeType) {
    const fname = typeof fileName === 'string' ? fileName.toLowerCase() : '';
    mimeType = fname.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
  }
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';

  const allowedMimes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
  ]);
  if (!allowedMimes.has(mimeType)) {
    throw new Error(`ไม่รองรับชนิดไฟล์ "${mimeType}" สำหรับการอ่าน OCR (รองรับ JPG, PNG, WebP, PDF)`);
  }

  const cleanB64 = base64Data.replace(/\s+/g, '');
  const buf = Buffer.from(cleanB64, 'base64');
  if (!buf || buf.length < 16) {
    const err = new Error('ข้อมูลไฟล์ว่างเปล่าหรือเสียหาย กรุณาเลือกไฟล์ใหม่อีกครั้ง');
    err.statusCode = 400;
    throw err;
  }

  if (mimeType === 'application/pdf') {
    const header = buf.subarray(0, 5).toString('latin1');
    if (header !== '%PDF-') {
      const err = new Error('ไฟล์ PDF เสียหายหรือไม่ใช่รูปแบบ PDF มาตรฐาน กรุณาตรวจสอบไฟล์ต้นฉบับ');
      err.statusCode = 400;
      throw err;
    }
    if (buf.includes('/Encrypt')) {
      const err = new Error(
        'ไฟล์ PDF นี้มีการเข้ารหัสหรือตั้งรหัสผ่าน/ล็อกสิทธิ์ไว้ (เช่น Bank e-Statement) ระบบไม่สามารถส่งไฟล์ PDF ที่ล็อกอยู่ให้ AI อ่านโดยตรงได้ กรุณาปลดล็อกรหัสผ่านหรืออัปโหลดใหม่'
      );
      err.statusCode = 400;
      throw err;
    }
  }

  return { base64Data: cleanB64, mimeType };
}

function getGeminiClient() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error(
      'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บน Netlify Environment Variables กรุณาตั้งค่าแล้วลองใหม่อีกครั้ง'
    );
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function mapGeminiApiError(err) {
  if (err?.statusCode === 400) {
    return { status: 400, message: err.message };
  }
  if (err?.statusCode === 503 || String(err?.message || '').includes('GEMINI_API_KEY')) {
    return { status: 503, message: err.message };
  }
  const status = Number(err?.status || err?.code) || 500;
  const msg = err?.message || String(err);
  if (status === 400 && /empty,\s*corrupted,\s*or\s*malformed|unable to process input/i.test(msg)) {
    return {
      status: 400,
      message:
        'ไม่สามารถอ่านไฟล์นี้ได้ เนื่องจากไฟล์อาจเสียหาย ว่างเปล่า หรือเป็น PDF ที่มีการเข้ารหัส/ตั้งรหัสผ่าน (เช่น Bank e-Statement) กรุณาปลดล็อกไฟล์ หรือบันทึกเป็นรูปภาพแล้วอัปโหลดใหม่',
    };
  }
  if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
    return { status: 403, message: 'GEMINI_API_KEY ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน' };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(msg)) {
    return { status: 429, message: 'โควตาการใช้งาน Gemini API ชั่วคราวเต็มแล้ว กรุณารอสักครู่' };
  }
  if (status === 504 || /TIMEOUT|ETIMEDOUT/i.test(msg)) {
    return {
      status: 504,
      message: `การอ่านเอกสารใช้เวลานานเกินกำหนด (Timeout: ${msg.slice(0, 140)}) กรุณากด "ลองอ่านภาพใหม่" อีกครั้ง`,
    };
  }
  if (status === 502 && /INCOMPLETE_OCR/.test(msg)) {
    return {
      status: 502,
      message:
        'AI อ่านตัวเลขเงินเข้า-เงินออกจากตาราง Statement ไม่ครบถ้วน ระบบกำลังลองใหม่หรือกรุณากดอ่านใหม่อีกครั้ง',
    };
  }
  if (status === 503 || status === 502 || /UNAVAILABLE|high demand|overloaded|INCOMPLETE_OCR/i.test(msg)) {
    return {
      status: 503,
      message:
        'เซิร์ฟเวอร์ Gemini AI มีผู้ใช้งานหนาแน่นชั่วคราว (503) ระบบได้ลองสลับโมเดลสำรองแล้วยังไม่ว่าง กรุณารอสักครู่แล้วกด "ลองอ่านภาพใหม่"',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: `ไม่สามารถอ่านเอกสารด้วย Gemini Vision OCR ได้: ${msg}`,
  };
}

function isTransientGeminiError(err) {
  const status = Number(err?.status || err?.code || err?.statusCode) || 0;
  const msg = String(err?.message || err || '');
  return (
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|TIMEOUT|ETIMEDOUT|ECONNRESET|fetch failed|INCOMPLETE_OCR/i.test(msg)
  );
}

function withTimeout(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error(`TIMEOUT: ${label} exceeded ${timeoutMs}ms`);
      err.status = 504;
      reject(err);
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateContentWithRetryAndFallback(ai, request, options = {}) {
  const started = Date.now();
  const totalDeadlineMs = 9200;
  const hedgeDelayMs = 4300;
  const validateText = typeof options?.validateText === 'function' ? options.validateText : null;
  const primaryThinking = options?.primaryThinkingLevel ?? ThinkingLevel.LOW;

  const callModel = async (model, thinkingLevel, timeoutMs, fallbackTriggered) => {
    const response = await withTimeout(
      ai.models.generateContent({
        model,
        contents: request.contents,
        config: {
          ...request.config,
          thinkingConfig: { thinkingLevel },
        },
      }),
      timeoutMs,
      model
    );
    if (validateText && !validateText(response?.text || '')) {
      const err = new Error(`INCOMPLETE_OCR: ${model} returned sparse or zero-amount table rows`);
      err.status = 502;
      throw err;
    }
    return { response, modelUsed: model, fallbackTriggered };
  };

  let hedgeTimer;
  let primarySettled = false;

  const primaryPromise = callModel(
    'gemini-4-hydrogen',
    primaryThinking,
    totalDeadlineMs,
    false
  ).finally(() => {
    primarySettled = true;
    if (hedgeTimer) clearTimeout(hedgeTimer);
  });

  const fallbackPromise = new Promise((resolve, reject) => {
    const startFallback = () => {
      const remaining = totalDeadlineMs - (Date.now() - started);
      if (remaining < 1000) {
        const err = new Error('TIMEOUT: Netlify budget exhausted before fallback');
        err.status = 504;
        reject(err);
        return;
      }
      callModel('gemini-3.1-flash-lite', ThinkingLevel.LOW, remaining, true).then(resolve, reject);
    };

    hedgeTimer = setTimeout(() => {
      if (!primarySettled) {
        startFallback();
      }
    }, hedgeDelayMs);

    primaryPromise.catch((err) => {
      if (hedgeTimer) clearTimeout(hedgeTimer);
      if (!isTransientGeminiError(err)) {
        reject(err);
        return;
      }
      startFallback();
    });
  });

  try {
    return await Promise.any([primaryPromise, fallbackPromise]);
  } catch (aggErr) {
    const errors = Array.isArray(aggErr?.errors) ? aggErr.errors : [aggErr];
    const nonTransient = errors.find((e) => e && !isTransientGeminiError(e));
    if (nonTransient) throw nonTransient;
    const picked =
      errors.find((e) => Number(e?.status) === 502) ||
      errors.find((e) => Number(e?.status) === 503) ||
      errors[errors.length - 1];
    throw picked || new Error('TIMEOUT: Gemini OCR failed');
  }
}

function normalizeOcrPaymentMethod(raw, docType) {
  const val = String(raw || '').trim();
  if (!val) {
    return docType === 'other' ? 'ยังไม่ชำระ / เงินเชื่อ' : 'ไม่ระบุ';
  }
  if (/เช็ค|cheque|chq|\bcheck\b/i.test(val)) return 'เช็คธนาคาร';
  if (/ยังไม่ชำระ|รอชำระ|เครดิตเทอม|เงินเชื่อ|credit\s*term|unpaid|invoice|ใบแจ้งหนี้|ครบกำหนด|due\s*date/i.test(val)) {
    return 'ยังไม่ชำระ / เงินเชื่อ';
  }
  if (/ไม่ระบุ|ไม่ได้ระบุ|unspecified|unknown|^none$|^n\/a$/i.test(val)) return 'ไม่ระบุ';
  if (/promptpay|พร้อมเพย์|qr/i.test(val)) return 'QR PromptPay';
  if (/บัตรเครดิต|บัตรเดบิต|credit\s*card|debit\s*card|visa|mastercard|jcb/i.test(val)) return 'บัตรเครดิต';
  if (
    /โอน|ธนาคาร|bank|transfer|ไทยพาณิชย์|กสิกร|กรุงเทพ|กรุงไทย|กรุงศรี|ออมสิน|ทหารไทย|ธนชาต|scb|kbank|bbl|ktb|bay|ttb|gsb|ธ\./i.test(
      val
    )
  ) {
    return 'โอนเงินผ่านธนาคาร';
  }
  if (/เงินสด|cash/i.test(val)) return 'เงินสด';
  if (/เครดิต|credit/i.test(val)) return 'ยังไม่ชำระ / เงินเชื่อ';
  if (/อื่น|other/i.test(val)) return 'อื่นๆ';
  return 'ไม่ระบุ';
}

function isValidThaiTaxId13(digits) {
  if (!/^\d{13}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (13 - i);
  }
  const checkDigit = (11 - (sum % 11)) % 10;
  return checkDigit === Number(digits[12]);
}

function normalizeTextForBuyerMatch(name) {
  return String(name || '')
    .replace(/บริษัท|จำกัด|\(มหาชน\)|ห้างหุ้นส่วนจำกัด|หจก\.|บจก\.|\(ไทยแลนด์\)|\(thailand\)|co\.,?\s*ltd\.?/gi, '')
    .replace(/[\s.()\-_]/g, '')
    .toLowerCase();
}

function bigramsDiceSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const mapA = new Map();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    mapA.set(bg, (mapA.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = mapA.get(bg) || 0;
    if (cnt > 0) {
      hits++;
      mapA.set(bg, cnt - 1);
    }
  }
  return (2 * hits) / (a.length + b.length - 2);
}

function sanitizeTaxIdWithKnownBuyers(rawTaxId, roleLabel, entityName, knownBuyers) {
  let digits = String(rawTaxId || '').replace(/[^0-9]/g, '');
  if (!digits) return { taxId: '' };

  if (digits.length === 18 && isValidThaiTaxId13(digits.slice(0, 13))) {
    digits = digits.slice(0, 13);
  }

  if (digits.length === 13 && isValidThaiTaxId13(digits)) {
    return { taxId: digits };
  }

  if (digits.length === 14) {
    const validDeletes = new Set();
    for (let i = 0; i < digits.length; i++) {
      const cand = digits.slice(0, i) + digits.slice(i + 1);
      if (isValidThaiTaxId13(cand)) {
        validDeletes.add(cand);
      }
    }
    if (roleLabel === 'ผู้ซื้อ' && Array.isArray(knownBuyers) && knownBuyers.length > 0) {
      const kbMatch = knownBuyers.find((kb) => validDeletes.has(kb.taxId));
      if (kbMatch) {
        return {
          taxId: kbMatch.taxId,
          note: `แก้ไขเลขผู้เสียภาษีผู้ซื้อ 14 หลัก (${digits}) เป็น ${kbMatch.taxId} ตาม Check Digit และฐานข้อมูลกิจการผู้ซื้อ`,
        };
      }
    }
    const adjacentDeletes = new Set();
    for (let i = 0; i < digits.length - 1; i++) {
      if (digits[i] === digits[i + 1]) {
        const cand = digits.slice(0, i) + digits.slice(i + 1);
        if (isValidThaiTaxId13(cand)) adjacentDeletes.add(cand);
      }
    }
    const hint = adjacentDeletes.size === 1 ? ` (เลขที่น่าจะถูกต้อง: ${Array.from(adjacentDeletes)[0]})` : '';
    return {
      taxId: digits,
      warning: `เลขประจำตัวผู้เสียภาษี${roleLabel} (${digits}) มี ${digits.length} หลัก (ต้องมี 13 หลัก)${hint} กรุณาตรวจสอบ`,
    };
  }

  return {
    taxId: digits,
    warning:
      digits.length !== 13
        ? `เลขประจำตัวผู้เสียภาษี${roleLabel} (${digits}) มี ${digits.length} หลัก (ต้องมี 13 หลัก) กรุณาตรวจสอบ`
        : `เลขประจำตัวผู้เสียภาษี${roleLabel} (${digits}) ไม่ผ่านการตรวจ Check Digit 13 หลัก (กรุณาตรวจสอบ ${entityName || roleLabel})`,
  };
}

export async function runGeminiReceiptOcr({
  base64Data,
  mimeType,
  extraImages,
  pdfText,
  knownBuyers: rawKnownBuyers,
  fileName,
  categoryNames,
}) {
  const startedAt = Date.now();
  const ai = getGeminiClient();
  const categoryListText =
    Array.isArray(categoryNames) && categoryNames.length > 0
      ? categoryNames.join(', ')
      : 'ค่าวัสดุสิ้นเปลือง, ค่าน้ำมันเชื้อเพลิง, ค่าอาหารและเครื่องดื่ม, ค่าอุปกรณ์ไอทีและเครื่องมือ, ค่าบริการและค่าธรรมเนียม, ค่าใช้จ่ายเบ็ดเตล็ด';

  const knownBuyers = Array.isArray(rawKnownBuyers) ? rawKnownBuyers.slice(0, 5) : [];
  const knownBuyersPromptText =
    knownBuyers.length > 0
      ? `ข้อมูลกิจการผู้ซื้ออ้างอิงในระบบ (ใช้ช่วยตรวจตัวสะกดชื่อภาษาไทย/อังกฤษและเลข 13 หลักเฉพาะเมื่อในบิลปรากฏชื่อคล้ายกันเท่านั้น ห้ามเติมเองถ้าบิลไม่มีชื่อผู้ซื้อหรือเป็นชื่อลูกค้ารายอื่น): ${knownBuyers
          .map((kb) => `${kb.name} (Tax ID: ${kb.taxId})`)
          .join('; ')}`
      : '';

  const systemInstruction = [
    'คุณเป็นผู้เชี่ยวชาญด้านบัญชีไทยและ OCR เอกสารใบเสร็จรับเงิน/ใบกำกับภาษี (Thai Tax Invoice, Handwritten Cash Bill & Receipt OCR).',
    'อ่านตัวเลขและตัวอักษรจากภาพ ชิ้นส่วนขยาย (cropped strips) ข้อความจาก PDF (ถ้ามี) อย่างละเอียดทีละตัวอักษร ห้ามคาดเดาหรือแต่งตัวเลขที่ไม่มีในเอกสารเด็ดขาด.',
    'กฎสำคัญในการแยกแยะข้อมูลเอกสาร:',
    '1. documentType: หากหัวเอกสารหรือเนื้อหามีคำว่า "ใบกำกับภาษี" หรือ "Tax Invoice" (รวมถึง "ใบเสร็จรับเงิน/ใบกำกับภาษี", "ใบส่งของ/ใบกำกับภาษี", "Receipt / Tax Invoice") ให้ตอบ "tax_invoice" เสมอ; หากเป็นใบเสร็จรับเงินทั่วไป/บิลเงินสดที่ไม่มีคำว่าใบกำกับภาษี ให้ตอบ "receipt"; เอกสารอื่นๆ เช่น ใบเสนอราคา/ใบแจ้งหนี้/ใบวางบิล (Invoice ที่ยังไม่ได้รับชำระ) ให้ตอบ "other".',
    '2. receiptNumber: อ่านเลขที่เอกสารจากช่อง "เลขที่ใบกำกับภาษี", "เลขที่ใบเสร็จ", "เลขที่เอกสาร", "เล่มที่/เลขที่", "Invoice No.", "Tax Inv. No.", "Receipt No.", "Doc No." ให้ครบทุกตัวอักษรและตัวเลข ห้ามนำ "รหัสลูกค้า (Customer Code)" หรือ "เลขที่คำสั่งซื้อ (Order No.)" มาใส่แทนเลขที่ใบกำกับภาษี.',
    '3. ผู้ขาย/ผู้ออกเอกสาร (Vendor/Issuer) อยู่ส่วนบนหรือตราประทับ: อ่าน vendorName, vendorTaxId (เฉพาะเลข 13 หลัก ไม่รวมเลขสาขา), vendorAddress.',
    '4. ผู้ซื้อ/ลูกค้า (Customer/Buyer) อยู่ในกรอบ "ลูกค้า / ผู้ซื้อ / นามลูกค้า / Bill To / Sold To / Ship To / Customer / นาม...":',
    '   - อ่าน customerName ทีละพยางค์และวรรณยุกต์อย่างแม่นยำ (ระวังสระ พยัญชนะ และการันต์ไทยที่คล้ายกัน เช่น ย/ล, อย์/อล์, ด/ต และคำทับศัพท์ภาษาอังกฤษ).',
    '   - ค้นหา customerTaxId ให้ทั่วทั้งกรอบข้อมูลลูกค้าและบรรทัดใกล้เคียง (มองหาคำว่า "เลขประจำตัวผู้เสียภาษี", "Tax ID", "TIN", "VAT Reg No.", "สำนักงานใหญ่", "สาขา 00000") นับจำนวนหลักให้ครบ **13 หลักพอดี** (ห้ามเป็น 12 หรือ 14 หลัก และห้ามรวมเลขสาขา 00000 เข้าไปด้วย).',
    '   - อ่าน customerAddress เต็มรูปแบบ หากไม่พบให้ส่ง "".',
    ...(knownBuyersPromptText ? [`   - ${knownBuyersPromptText}`] : []),
    '5. paymentMethod และ paymentDetail (ห้ามเดาวิธีชำระเงินเด็ดขาด!):',
    '   - เลือกตอบ paymentMethod ได้เฉพาะค่าต่อไปนี้เท่านั้น: "เงินสด", "โอนเงินผ่านธนาคาร", "QR PromptPay", "บัตรเครดิต", "เช็คธนาคาร", "ยังไม่ชำระ / เงินเชื่อ", "ไม่ระบุ", "อื่นๆ".',
    '   - หากในเอกสารระบุว่าชำระด้วย **เช็ค / Cheque** (เช่น "เช็คธนาคาร... เลขที่ ...") ให้ตอบ "เช็คธนาคาร" เสมอ (ห้ามตอบ "โอนเงินผ่านธนาคาร" หรือ "อื่นๆ"!) และระบุชื่อธนาคาร/เลขที่เช็คไว้ใน paymentDetail และ ocrNotes.',
    '   - หากเอกสารเป็น **ใบแจ้งหนี้ / ใบวางบิล (Invoice)** ที่มีวันครบกำหนดชำระ (Due Date) และไม่มีตราประทับ "ได้รับเงินแล้ว / Paid" (แม้จะมีข้อมูลบัญชีธนาคารพิมพ์ไว้ท้ายบิลเพื่อให้โอนชำระในอนาคต) ให้ตอบ "ยังไม่ชำระ / เงินเชื่อ" (ห้ามเดาว่า "โอนเงินผ่านธนาคาร"!).',
    '   - หากในบิลไม่ได้ระบุวิธีชำระเงินเลย ให้ตอบ "ไม่ระบุ" (ห้ามเดาว่าเป็นเงินสดหรือโอนเงิน).',
    'กฎสำคัญในการอ่านรายการสินค้า ยอดเงิน และบิลเขียนมือ/บิลยาว:',
    '6. ห้ามคำนวณย้อนกลับ (ห้ามหาร 1.07) เพื่อเปลี่ยน unitPrice หรือ amount ของรายการสินค้าเองเด็ดขาด! ตัวอย่างเช่น บิลน้ำมันที่พิมพ์ราคาต่อลิตรรวม VAT ไว้เท่าใด ต้องส่ง items[].unitPrice ตามตัวเลขที่พิมพ์บนบิลตรงๆ ห้ามหาร 1.07 ถอด VAT เอง.',
    '7. ห้ามแต่งทศนิยม .01 / .02 / .04 เพื่อให้ผลรวมลงตัวหรือชดเชยภาษี! หากในบิลพิมพ์ลงท้าย .00 ให้อ่าน .00 ตามที่พิมพ์จริง และตรวจสอบว่า quantity * unitPrice = amount และผลรวมรายการสอดคล้องกับยอดรวมบนบิล.',
    '8. grandTotal คือ "ยอดรวมสุทธิ / ยอดชำระทั้งสิ้น / รวมเงิน / Net Total / Grand Total" เท่านั้น ห้ามนำเงินสดรับมา (Cash) หรือเงินทอน (Change) มาใส่.',
    '9. สำหรับ "บิลเงินสดเขียนมือ" หรือ "บิลสำเนาคาร์บอน": ระวังเลข 1/7, 3/8, 4/9, 5/6, 0/6, ๐-๙; ให้อ่าน "จำนวนเงินตัวอักษรภาษาไทย" ท้ายบิล (เช่น "สองพันห้าร้อยบาทถ้วน") มาเทียบยืนยันกับ grandTotal เสมอ; หากลายมือไม่ชัดหรือยอดไม่ตรง ให้ตั้ง needsReview = true พร้อมระบุเหตุผล.',
    '10. หากบิลแสดงยอดก่อน VAT (subtotal) และ VAT 7% (vatAmount) แยกไว้ ให้อ่านตรงตามที่พิมพ์ในบิล; เฉพาะกรณีที่บิลระบุรวม VAT 7% แต่ไม่แยกยอดไว้เลย จึงค่อยคำนวณ subtotal = round2(grandTotal / 1.07) และ vatAmount = round2(grandTotal - subtotal) ที่ระดับสรุปท้ายบิลเท่านั้น.',
    '11. วันที่ พ.ศ. (เช่น 29/11/2569, 29 พ.ย. 69, ๒๙ พฤศจิกายน ๒๕๖๙) แปลงเป็น ค.ศ. YYYY-MM-DD เสมอ (พ.ศ. - 543 = ค.ศ.).',
    `12. เลือก suggestedCategory ที่ใกล้เคียงที่สุดจาก: [${categoryListText}].`,
  ].join('\n');

  const isPdf = mimeType === 'application/pdf';
  const baseProperties = {
    documentType: {
      type: Type.STRING,
      description:
        'Use "tax_invoice" if the document contains "ใบกำกับภาษี" or "Tax Invoice" (including "ใบเสร็จรับเงิน/ใบกำกับภาษี"); "receipt" for general receipts without Tax Invoice; "other" for unpaid invoices (ใบแจ้งหนี้/ใบวางบิล) or quotations.',
    },
    documentDate: { type: Type.STRING, description: 'Document date in YYYY-MM-DD (Gregorian)' },
    receiptNumber: {
      type: Type.STRING,
      description:
        'Exact Receipt No. / Tax Invoice No. / Invoice No. Do NOT use Customer Code or Order No. Empty string if absent.',
    },
    vendorName: { type: Type.STRING, description: 'Seller / Issuer company or shop name from document header' },
    vendorTaxId: {
      type: Type.STRING,
      description:
        'Seller 13-digit Tax ID ONLY (13 digits, exclude 5-digit branch code 00000). Empty string if absent.',
    },
    vendorAddress: {
      type: Type.STRING,
      description: 'Full address of the seller/issuer. Empty string if absent.',
    },
    customerName: {
      type: Type.STRING,
      description:
        'Exact Buyer / Customer company or person name from Bill To / Sold To / ชื่อลูกค้า / นามลูกค้า. Verify every Thai vowel and consonant carefully. Empty string if absent.',
    },
    customerTaxId: {
      type: Type.STRING,
      description:
        'Buyer / Customer 13-digit Tax ID ONLY (search near Tax ID / TIN / เลขประจำตัวผู้เสียภาษี / สาขา 00000 in Buyer block; exclude branch code 00000; strictly 13 digits). Empty string if absent.',
    },
    customerAddress: {
      type: Type.STRING,
      description: 'Full address of the buyer/customer. Empty string if absent.',
    },
    subtotal: { type: Type.NUMBER, description: 'Summary amount before VAT & discount printed on the bill' },
    vatAmount: { type: Type.NUMBER, description: 'Summary VAT 7% amount printed on the bill, 0 if no VAT' },
    withholdingTax: { type: Type.NUMBER, description: 'WHT deducted, 0 if none' },
    discount: { type: Type.NUMBER, description: 'Discount amount, 0 if none' },
    grandTotal: { type: Type.NUMBER, description: 'Final Net Total / Grand Total' },
    currency: { type: Type.STRING, description: 'Currency code, default THB' },
    paymentMethod: {
      type: Type.STRING,
      description:
        'Must be one of: "เงินสด", "โอนเงินผ่านธนาคาร", "QR PromptPay", "บัตรเครดิต", "เช็คธนาคาร", "ยังไม่ชำระ / เงินเชื่อ", "ไม่ระบุ", "อื่นๆ". Use "เช็คธนาคาร" if paid by cheque (even with bank name). Use "ยังไม่ชำระ / เงินเชื่อ" for unpaid invoices with Due Date. Use "ไม่ระบุ" if not stated.',
    },
    paymentDetail: {
      type: Type.STRING,
      description: 'Exact payment note/cheque bank+number/due date if printed (e.g. "เช็คธนาคารกรุงเทพ เลขที่ 08213735" or "ครบกำหนด 30/11/2026"), empty string if none.',
    },
    suggestedCategory: { type: Type.STRING, description: 'Best matching expense category from provided list' },
    ocrNotes: { type: Type.STRING },
    needsReview: { type: Type.BOOLEAN },
    reviewReasons: { type: Type.ARRAY, items: { type: Type.STRING } },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          itemName: { type: Type.STRING },
          quantity: { type: Type.NUMBER },
          unitPrice: {
            type: Type.NUMBER,
            description: 'Exact unit price printed on this line item (DO NOT back-calculate / divide by 1.07).',
          },
          amount: {
            type: Type.NUMBER,
            description: 'Exact line amount printed on this line item (verify quantity * unitPrice).',
          },
          pageNumber: { type: Type.INTEGER },
        },
      },
    },
  };

  if (isPdf) {
    baseProperties.totalPagesRead = { type: Type.INTEGER };
    baseProperties.pages = {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          pageNumber: { type: Type.INTEGER },
          pageTitle: { type: Type.STRING },
          documentType: { type: Type.STRING },
          receiptNumber: { type: Type.STRING },
          vendorName: { type: Type.STRING },
          vendorTaxId: { type: Type.STRING },
          vendorAddress: { type: Type.STRING },
          customerName: { type: Type.STRING },
          customerTaxId: { type: Type.STRING },
          customerAddress: { type: Type.STRING },
          documentDate: { type: Type.STRING },
          paymentMethod: { type: Type.STRING },
          subtotal: { type: Type.NUMBER },
          vatAmount: { type: Type.NUMBER },
          grandTotal: { type: Type.NUMBER },
        },
      },
    };
  }

  const contentParts = [{ inlineData: { mimeType, data: base64Data } }];
  const validExtraImages = Array.isArray(extraImages) ? extraImages.slice(0, 4) : [];
  for (let idx = 0; idx < validExtraImages.length; idx++) {
    try {
      const parsedExtra = parseBase64Payload(validExtraImages[idx], 'image/jpeg', `crop_${idx + 1}.jpg`);
      if (parsedExtra.mimeType.startsWith('image/')) {
        contentParts.push({ inlineData: { mimeType: parsedExtra.mimeType, data: parsedExtra.base64Data } });
      }
    } catch {
      // ignore invalid crop
    }
  }

  const pdfTextSnippet = typeof pdfText === 'string' ? pdfText.trim().slice(0, 6500) : '';
  const cropInstruction =
    validExtraImages.length > 0
      ? `\n[หมายเหตุภาพประกอบ: ภาพแรกคือภาพรวมทั้งหมด ส่วนอีก ${validExtraImages.length} ภาพถัดมาเป็นภาพซูมแบบแบ่งช่วงซ้อนทับจากบนลงล่างของบิลเดียวกันเพื่อให้อ่านตัวอักษรไทย เลขผู้เสียภาษี 13 หลัก และทศนิยมรายการสินค้าได้ชัดเจนขึ้น]`
      : '';
  const pdfTextSection = pdfTextSnippet
    ? `\n\n[ข้อความดิบจาก PDF Text Layer — ใช้ตรวจสอบตัวสะกดชื่อบริษัท เลขที่บิล เลขผู้เสียภาษี 13 หลัก และตัวเลขราคาให้ถูกต้อง 100% ควบคู่กับภาพ]:\n"""\n${pdfTextSnippet}\n"""`
    : '';

  contentParts.push({
    text: `อ่านข้อมูลใบเสร็จ/บิลเงินสด/ใบกำกับภาษี/ใบแจ้งหนี้จากไฟล์ "${fileName || 'receipt'}" ให้ครบทุกช่อง ทั้งประเภทเอกสาร เลขที่เอกสาร ชื่อและเลขประจำตัวผู้เสียภาษี 13 หลักและที่อยู่ของทั้งผู้ขายและผู้ซื้อ วันที่ (แปลง พ.ศ. เป็น YYYY-MM-DD) วิธีชำระเงิน (รวมเช็ค/ยังไม่ชำระ/ไม่ระบุ ห้ามเดา) รายการสินค้า (อ่านราคาต่อหน่วยตามจริง ห้ามหาร 1.07 เอง และตรวจ quantity * unitPrice กับผลรวมรายการ) บาทตัวอักษรท้ายบิล และยอดเงิน แล้วส่งกลับเป็น JSON ตาม schema ที่กำหนด${cropInstruction}${pdfTextSection}`,
  });

  const { response, modelUsed, fallbackTriggered } = await generateContentWithRetryAndFallback(
    ai,
    {
      contents: [
        {
          role: 'user',
          parts: contentParts,
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: baseProperties,
          required: [
            'documentType',
            'documentDate',
            'receiptNumber',
            'vendorName',
            'vendorTaxId',
            'vendorAddress',
            'customerName',
            'customerTaxId',
            'customerAddress',
            'subtotal',
            'vatAmount',
            'withholdingTax',
            'discount',
            'grandTotal',
            'paymentMethod',
            'items',
          ],
        },
      },
    },
    { primaryThinkingLevel: ThinkingLevel.MEDIUM }
  );

  const parsed = JSON.parse((response.text || '{}').trim());
  let subtotal = round2(Math.max(0, numOrZero(parsed.subtotal)));
  const vatAmount = round2(Math.max(0, numOrZero(parsed.vatAmount)));
  const withholdingTax = round2(Math.max(0, numOrZero(parsed.withholdingTax)));
  const discount = round2(Math.max(0, numOrZero(parsed.discount)));
  let grandTotal = round2(Math.max(0, numOrZero(parsed.grandTotal)));

  const items = Array.isArray(parsed.items)
    ? parsed.items.map((it) => {
        const qty = numOrZero(it?.quantity) || 1;
        const amt = round2(Math.max(0, numOrZero(it?.amount)));
        const rawUnitP = numOrZero(it?.unitPrice);
        const unitP = rawUnitP > 0 ? Math.round(rawUnitP * 10000) / 10000 : qty > 0 ? round2(amt / qty) : amt;
        return {
          itemName: String(it?.itemName || 'รายการสินค้า/บริการ').trim(),
          quantity: qty,
          unitPrice: unitP,
          amount: amt || round2(qty * unitP),
          pageNumber: Number(it?.pageNumber) || 1,
        };
      })
    : [];

  if (grandTotal === 0 && items.length > 0) {
    const itemsSum = round2(items.reduce((sum, it) => sum + (it.amount || 0), 0));
    grandTotal = round2(Math.max(0, itemsSum - discount + vatAmount - withholdingTax));
  }
  if (subtotal === 0 && grandTotal > 0) {
    subtotal = round2(Math.max(0, grandTotal - vatAmount + discount + withholdingTax));
  }

  const reviewReasons = Array.isArray(parsed.reviewReasons)
    ? parsed.reviewReasons.map((r) => String(r)).filter(Boolean)
    : [];
  let needsReview = Boolean(parsed.needsReview);
  const autoNotes = [];

  for (const it of items) {
    if (it.quantity > 0 && it.unitPrice > 0 && it.amount > 0) {
      const calcLine = round2(it.quantity * it.unitPrice);
      if (Math.abs(calcLine - it.amount) > 0.1) {
        needsReview = true;
        reviewReasons.push(
          `รายการ "${it.itemName}" (${it.quantity} × ${it.unitPrice} = ${calcLine.toLocaleString('th-TH', {
            minimumFractionDigits: 2,
          })}) ไม่ตรงกับยอดบรรทัด (${it.amount.toLocaleString('th-TH', { minimumFractionDigits: 2 })})`
        );
      }
    }
  }

  const expectedNet = round2(subtotal - discount + vatAmount - withholdingTax);
  if (grandTotal > 0 && Math.abs(expectedNet - grandTotal) > 1.0) {
    needsReview = true;
    reviewReasons.push(
      `ยอดคำนวณจากยอดก่อนภาษี + VAT (${expectedNet.toLocaleString('th-TH', {
        minimumFractionDigits: 2,
      })}) ต่างจากยอดสุทธิที่อ่านได้ (${grandTotal.toLocaleString('th-TH', {
        minimumFractionDigits: 2,
      })}) กรุณาตรวจสอบตัวเลขบนบิล`
    );
  }

  if (items.length > 0 && grandTotal > 0) {
    const itemsSum = round2(items.reduce((sum, it) => sum + (it.amount || 0), 0));
    const matchesSubtotal = Math.abs(itemsSum - subtotal) <= 2.0 || Math.abs(itemsSum - discount - subtotal) <= 2.0;
    const matchesGrand = Math.abs(itemsSum - grandTotal) <= 2.0 || Math.abs(itemsSum - discount - grandTotal) <= 2.0;
    const matchesVatIncluded = vatAmount > 0 && Math.abs(itemsSum / 1.07 - subtotal) <= 2.5;
    if (itemsSum > 0 && !matchesSubtotal && !matchesGrand && !matchesVatIncluded) {
      needsReview = true;
      reviewReasons.push(
        `ผลรวมรายการสินค้าย่อย (${itemsSum.toLocaleString('th-TH', {
          minimumFractionDigits: 2,
        })}) ไม่ตรงกับยอดรวมบนบิล (${grandTotal.toLocaleString('th-TH', {
          minimumFractionDigits: 2,
        })}) กรุณาตรวจสอบลายมือ/ตัวเลขอีกครั้ง`
      );
    }
  }

  const rawDocType = String(parsed.documentType || '').trim().toLowerCase();
  const normalizedDocType =
    rawDocType === 'tax_invoice' || rawDocType === 'other'
      ? rawDocType
      : vatAmount > 0 || /tax\s*invoice|ใบกำกับภาษี/.test(rawDocType)
      ? 'tax_invoice'
      : 'receipt';

  const vendorNameStr = String(parsed.vendorName || 'ไม่ระบุชื่อร้าน').trim();
  let customerNameStr = String(parsed.customerName || '').trim();

  const vendorTaxCheck = sanitizeTaxIdWithKnownBuyers(parsed.vendorTaxId, 'ผู้ขาย', vendorNameStr, []);
  if (vendorTaxCheck.warning) {
    needsReview = true;
    reviewReasons.push(vendorTaxCheck.warning);
  }

  const customerTaxCheck = sanitizeTaxIdWithKnownBuyers(
    parsed.customerTaxId,
    'ผู้ซื้อ',
    customerNameStr,
    knownBuyers
  );
  if (customerTaxCheck.note) autoNotes.push(customerTaxCheck.note);
  if (customerTaxCheck.warning) {
    needsReview = true;
    reviewReasons.push(customerTaxCheck.warning);
  }

  if (customerTaxCheck.taxId && knownBuyers.length > 0) {
    const matchedKb = knownBuyers.find((kb) => kb.taxId === customerTaxCheck.taxId);
    if (matchedKb && customerNameStr) {
      const sim = bigramsDiceSimilarity(
        normalizeTextForBuyerMatch(customerNameStr),
        normalizeTextForBuyerMatch(matchedKb.name)
      );
      if (sim >= 0.45 && customerNameStr !== matchedKb.name) {
        autoNotes.push(`ปรับตัวสะกดชื่อผู้ซื้อจาก "${customerNameStr}" -> "${matchedKb.name}" ตามเลขผู้เสียภาษี ${matchedKb.taxId}`);
        customerNameStr = matchedKb.name;
      }
    }
  }

  const paymentMethodVal = normalizeOcrPaymentMethod(parsed.paymentMethod, normalizedDocType);
  const paymentDetailStr = String(parsed.paymentDetail || '').trim();
  const baseNotes =
    String(parsed.ocrNotes || '').trim() ||
    `อ่านเอกสารจริงด้วย Gemini Vision OCR (${fileName || 'receipt'})`;
  const combinedNotes = [
    baseNotes,
    paymentDetailStr ? `รายละเอียดการชำระ/กำหนดชำระ: ${paymentDetailStr}` : '',
    ...autoNotes,
  ]
    .filter(Boolean)
    .join(' | ');

  const pages = Array.isArray(parsed.pages)
    ? parsed.pages.map((p, idx) => ({
        pageNumber: Number(p?.pageNumber) || idx + 1,
        pageTitle: String(p?.pageTitle || `หน้า ${idx + 1}`),
        documentType: String(p?.documentType || '').toLowerCase() === 'tax_invoice' ? 'tax_invoice' : 'receipt',
        receiptNumber: String(p?.receiptNumber || ''),
        vendorName: String(p?.vendorName || '').trim(),
        vendorTaxId: String(p?.vendorTaxId || '').replace(/[^0-9]/g, ''),
        vendorAddress: String(p?.vendorAddress || '').trim(),
        customerName: String(p?.customerName || '').trim(),
        customerTaxId: String(p?.customerTaxId || '').replace(/[^0-9]/g, ''),
        customerAddress: String(p?.customerAddress || '').trim(),
        documentDate: p?.documentDate ? normalizeOcrDateIso(p.documentDate) : '',
        paymentMethod: p?.paymentMethod ? normalizeOcrPaymentMethod(p.paymentMethod) : undefined,
        subtotal: round2(numOrZero(p?.subtotal)),
        vatAmount: round2(numOrZero(p?.vatAmount)),
        grandTotal: round2(numOrZero(p?.grandTotal)),
        items: [],
      }))
    : [];

  return {
    success: true,
    modelUsed,
    fallbackTriggered,
    executionTimeMs: Date.now() - startedAt,
    data: {
      documentType: normalizedDocType,
      documentDate: normalizeOcrDateIso(parsed.documentDate),
      receiptNumber: String(parsed.receiptNumber || '').trim(),
      vendorName: vendorNameStr,
      vendorTaxId: vendorTaxCheck.taxId,
      vendorAddress: String(parsed.vendorAddress || '').trim(),
      customerName: customerNameStr,
      customerTaxId: customerTaxCheck.taxId,
      customerAddress: String(parsed.customerAddress || '').trim(),
      subtotal,
      vatAmount,
      withholdingTax,
      discount,
      grandTotal,
      currency: String(parsed.currency || 'THB').trim() || 'THB',
      paymentMethod: paymentMethodVal,
      paymentDetail: paymentDetailStr,
      suggestedCategory: String(parsed.suggestedCategory || '').trim(),
      totalPagesRead: Number(parsed.totalPagesRead) || Math.max(1, pages.length),
      pages,
      items,
      ocrNotes: combinedNotes,
      needsReview,
      reviewReasons,
    },
  };
}

function isStatementOcrResponseComplete(rawText) {
  try {
    const parsed = JSON.parse(String(rawText || '{}').trim());
    const txs = Array.isArray(parsed?.transactions) ? parsed.transactions : [];
    if (txs.length === 0) return false;
    const nonOpeningTxs = txs.filter((tx) => {
      const desc = String(tx?.description || '').trim();
      return !/^(ยอดยกมา|Brought Forward|Beginning Balance|ยอดเริ่มต้น)/i.test(desc);
    });
    const rowsToCheck = nonOpeningTxs.length > 0 ? nonOpeningTxs : txs;
    const rowsWithNumbers = rowsToCheck.filter((tx) => {
      const d = Math.abs(numOrZero(tx?.debitAmount ?? tx?.debit ?? tx?.withdrawalAmount));
      const c = Math.abs(numOrZero(tx?.creditAmount ?? tx?.credit ?? tx?.depositAmount));
      const b = numOrZero(tx?.balance ?? tx?.runningBalance);
      return d > 0 || c > 0 || b !== 0;
    });
    if (rowsToCheck.length >= 2) {
      return rowsWithNumbers.length > 0;
    }
    return (
      rowsWithNumbers.length > 0 ||
      numOrZero(parsed?.openingBalance) !== 0 ||
      numOrZero(parsed?.closingBalance) !== 0
    );
  } catch {
    return false;
  }
}

export async function runGeminiStatementOcr({ base64Data, mimeType, fileName }) {
  const startedAt = Date.now();
  const ai = getGeminiClient();

  const systemInstruction = [
    'คุณเป็นผู้เชี่ยวชาญด้านบัญชีและการอ่าน Bank Statement ธนาคารไทยทุกธนาคาร (KBank กสิกรไทย, SCB ไทยพาณิชย์, BBL กรุงเทพ, KTB กรุงไทย, BAY กรุงศรี, TTB ทหารไทยธนชาต, GSB ออมสิน, BAAC ธ.ก.ส., UOB).',
    'อ่านตัวเลขเงินทุกแถวในตารางเดินบัญชีตามจริงอย่างแม่นยำ ห้ามข้ามตัวเลข ห้ามใส่ 0 แทนตัวเลขที่พิมพ์อยู่ในตารางเด็ดขาด:',
    '1. ข้อมูลหัวกระดาษ (ตรวจสอบทั้งส่วนบนและส่วนล่างของหน้าต่อเนื่องด้วย): อ่าน bankName, bankCode (KBANK/SCB/BBL/KTB/BAY/TTB/GSB/OTHER), accountNumber (เลขที่บัญชี เช่น xxx-x-xxxxx-x), accountName, branchName, statementPeriodStart, statementPeriodEnd.',
    '2. สำหรับแถวรายการแต่ละแถว (transactions): อ่านให้ครบทุกช่อง ได้แก่ date (แปลงเป็น YYYY-MM-DD เช่น 14-07-26 หรือ 14/07/2569 -> 2026-07-14), time, description (รายการและรายละเอียดคู่โอน/อ้างอิง), channel (ช่องทาง เช่น K PLUS / Internet / ATM / CDM), debitAmount (จำนวนเงินถอน/โอนออก/จ่ายเป็นเลขบวก หรือ 0), creditAmount (จำนวนเงินฝาก/รับโอนเข้าเป็นเลขบวก หรือ 0), balance (ยอดคงเหลือประจำแถว เป็นเลขจริงทั้งบวกหรือติดลบ OD).',
    '3. กรณี Bank Statement ที่รวมคอลัมน์ "ถอนเงิน / ฝากเงิน" ไว้ในช่องเดียว (เช่น KBank K-eStatement): ให้ดูคอลัมน์ย่อย/เครื่องหมาย +/- หรือคำอธิบายรายการ ("รับโอน/ฝาก/ดอกเบี้ยรับ" = creditAmount, "โอนเงิน/ชำระเงิน/ถอน/ค่าธรรมเนียม" = debitAmount) และตรวจสอบความถูกต้องกับยอดคงเหลือ (balance) ที่เพิ่มขึ้นหรือลดลงจากแถวก่อนหน้าเสมอ.',
    '4. แถว "ยอดยกมา / Brought Forward" ให้ใส่ debitAmount = 0, creditAmount = 0 และใส่ยอดเงินยกมาลงใน balance และ openingBalance.',
    '5. ส่ง openingBalance, closingBalance (ยอดคงเหลือแถวสุดท้ายของหน้า), totalDebit และ totalCredit ให้ถูกต้องครบถ้วน.',
  ].join('\n');

  const { response, modelUsed, fallbackTriggered } = await generateContentWithRetryAndFallback(
    ai,
    {
      contents: [
        {
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: base64Data } },
            {
              text: `อ่านข้อมูลหัวบัญชีและรายการเดินบัญชีทุกแถวจาก Bank Statement ไฟล์ "${fileName || 'statement'}" ให้ครบทุกตัวเลข (เงินออก debitAmount, เงินเข้า creditAmount, ยอดคงเหลือ balance, รายละเอียด description, เลขที่บัญชี accountNumber) ส่งกลับเป็น JSON ตาม schema ที่กำหนด`,
            },
          ],
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            bankName: { type: Type.STRING, description: 'Bank name in Thai or English, e.g. ธนาคารกสิกรไทย / Kasikornbank' },
            bankCode: { type: Type.STRING, description: 'Short bank code: KBANK, SCB, BBL, KTB, BAY, TTB, GSB, OTHER' },
            accountNumber: { type: Type.STRING, description: 'Bank account number printed in page header (เลขที่บัญชี), empty string if absent' },
            accountName: { type: Type.STRING, description: 'Account holder name printed on page header' },
            branchName: { type: Type.STRING, description: 'Branch name if printed' },
            statementPeriodStart: { type: Type.STRING, description: 'Period start YYYY-MM-DD' },
            statementPeriodEnd: { type: Type.STRING, description: 'Period end YYYY-MM-DD' },
            openingBalance: { type: Type.NUMBER, description: 'Opening / Brought Forward balance (ยอดยกมา) as number' },
            closingBalance: { type: Type.NUMBER, description: 'Closing balance / balance of the last row (ยอดคงเหลือยกไป) as number' },
            totalDebit: { type: Type.NUMBER, description: 'Sum of all withdrawals (เงินออกรวม) on this page/statement' },
            totalCredit: { type: Type.NUMBER, description: 'Sum of all deposits (เงินเข้ารวม) on this page/statement' },
            totalPagesRead: { type: Type.INTEGER },
            ocrNotes: { type: Type.STRING },
            transactions: {
              type: Type.ARRAY,
              description: 'Every transaction row in table order including Brought Forward (ยอดยกมา)',
              items: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING, description: 'Transaction date normalized to Gregorian YYYY-MM-DD' },
                  time: { type: Type.STRING, description: 'Time HH:mm if printed, otherwise empty string' },
                  description: { type: Type.STRING, description: 'Exact Thai/English transaction description + details (รายการ/รายละเอียด)' },
                  channel: { type: Type.STRING, description: 'Channel such as K PLUS, Internet, ATM, Branch' },
                  debitAmount: { type: Type.NUMBER, description: 'Withdrawal / Transfer-out / Payment / Fee amount (เงินออก) as positive number, 0 if deposit' },
                  creditAmount: { type: Type.NUMBER, description: 'Deposit / Transfer-in / Interest amount (เงินเข้า) as positive number, 0 if withdrawal' },
                  balance: { type: Type.NUMBER, description: 'Exact running balance printed on this row (ยอดคงเหลือ)' },
                  referenceNo: { type: Type.STRING, description: 'Reference / cheque / terminal number if present' },
                },
                required: ['date', 'description', 'debitAmount', 'creditAmount', 'balance'],
              },
            },
          },
          required: [
            'bankName',
            'bankCode',
            'accountNumber',
            'openingBalance',
            'closingBalance',
            'totalDebit',
            'totalCredit',
            'transactions',
          ],
        },
      },
    },
    { validateText: isStatementOcrResponseComplete }
  );

  const parsed = JSON.parse((response.text || '{}').trim());
  const transactions = Array.isArray(parsed.transactions)
    ? parsed.transactions.map((tx, idx) => ({
        id: `tx_ocr_${Date.now()}_${idx}`,
        date: normalizeOcrDateIso(tx?.date),
        time: String(tx?.time || ''),
        description: String(tx?.description || 'รายการเดินบัญชี').trim(),
        channel: String(tx?.channel || '').trim(),
        debitAmount: round2(Math.max(0, numOrZero(tx?.debitAmount))),
        creditAmount: round2(Math.max(0, numOrZero(tx?.creditAmount))),
        balance: round2(numOrZero(tx?.balance)),
        referenceNo: String(tx?.referenceNo || '').trim(),
      }))
    : [];

  return {
    success: true,
    modelUsed,
    fallbackTriggered,
    executionTimeMs: Date.now() - startedAt,
    data: {
      bankName: String(parsed.bankName || 'ธนาคารทั่วไป').trim(),
      bankCode: String(parsed.bankCode || 'KBANK').trim().toUpperCase(),
      accountNumber: String(parsed.accountNumber || '').trim(),
      accountName: String(parsed.accountName || '').trim(),
      branchName: String(parsed.branchName || '').trim(),
      statementPeriodStart: parsed.statementPeriodStart
        ? normalizeOcrDateIso(parsed.statementPeriodStart)
        : '',
      statementPeriodEnd: parsed.statementPeriodEnd
        ? normalizeOcrDateIso(parsed.statementPeriodEnd)
        : '',
      openingBalance: round2(numOrZero(parsed.openingBalance)),
      closingBalance: round2(numOrZero(parsed.closingBalance)),
      totalDebit: round2(numOrZero(parsed.totalDebit)),
      totalCredit: round2(numOrZero(parsed.totalCredit)),
      totalPagesRead: Number(parsed.totalPagesRead) || 1,
      ocrNotes:
        String(parsed.ocrNotes || '').trim() ||
        `อ่าน Statement จริงด้วย Gemini Vision OCR (${fileName || 'statement'})`,
      transactions,
    },
  };
}
