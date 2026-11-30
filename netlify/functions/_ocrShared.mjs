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

function normalizeOcrDateIso(rawDate) {
  const s = typeof rawDate === 'string' ? rawDate.trim() : '';
  if (!s) return new Date().toISOString().slice(0, 10);

  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    let year = Number(isoMatch[1]);
    if (year >= 2400) year -= 543;
    return `${year}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  const dmyMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    let year = Number(dmyMatch[3]);
    if (year < 100) {
      year = year >= 50 ? 2500 + year - 543 : 2000 + year;
    } else if (year >= 2400) {
      year -= 543;
    }
    return `${year}-${month}-${day}`;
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
  return { base64Data, mimeType };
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
  if (err?.statusCode === 503 || String(err?.message || '').includes('GEMINI_API_KEY')) {
    return { status: 503, message: err.message };
  }
  const status = Number(err?.status || err?.code) || 500;
  const msg = err?.message || String(err);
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
  if (status === 503 || status === 502 || /UNAVAILABLE|high demand|overloaded/i.test(msg)) {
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
    /UNAVAILABLE|RESOURCE_EXHAUSTED|high demand|overloaded|TIMEOUT|ETIMEDOUT|ECONNRESET|fetch failed/i.test(msg)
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

async function generateContentWithRetryAndFallback(ai, request) {
  const started = Date.now();
  const totalDeadlineMs = 9200;
  const hedgeDelayMs = 2600;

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
    return { response, modelUsed: model, fallbackTriggered };
  };

  let hedgeTimer;
  let primarySettled = false;

  const primaryPromise = callModel(
    'gemini-4-hydrogen',
    ThinkingLevel.LOW,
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
      callModel('gemini-3.1-flash-lite', ThinkingLevel.MINIMAL, remaining, true).then(resolve, reject);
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
    const picked = errors.find((e) => Number(e?.status) === 503) || errors[errors.length - 1];
    throw picked || new Error('TIMEOUT: Gemini OCR failed');
  }
}

function normalizeOcrPaymentMethod(raw) {
  const val = String(raw || '').trim();
  if (!val) return 'เงินสด';
  if (/promptpay|qr/i.test(val)) return 'QR PromptPay';
  if (/บัตรเครดิต|credit\s*card|visa|mastercard|jcb/i.test(val)) return 'บัตรเครดิต';
  if (
    /โอน|ธนาคาร|bank|transfer|ไทยพาณิชย์|กสิกร|กรุงเทพ|กรุงไทย|กรุงศรี|ออมสิน|ทหารไทย|ธนชาต|scb|kbank|bbl|ktb|bay|ttb|gsb|ธ\./i.test(
      val
    )
  ) {
    return 'โอนเงินผ่านธนาคาร';
  }
  if (/เงินสด|cash/i.test(val)) return 'เงินสด';
  if (/เช็ค|cheque|check|เครดิต|credit|เงินเชื่อ|อื่น|other/i.test(val)) return 'อื่นๆ';
  return 'เงินสด';
}

export async function runGeminiReceiptOcr({ base64Data, mimeType, fileName, categoryNames }) {
  const startedAt = Date.now();
  const ai = getGeminiClient();
  const categoryListText =
    Array.isArray(categoryNames) && categoryNames.length > 0
      ? categoryNames.join(', ')
      : 'ค่าวัสดุสิ้นเปลือง, ค่าน้ำมันเชื้อเพลิง, ค่าอาหารและเครื่องดื่ม, ค่าอุปกรณ์ไอทีและเครื่องมือ, ค่าบริการและค่าธรรมเนียม, ค่าใช้จ่ายเบ็ดเตล็ด';

  const systemInstruction = [
    'คุณเป็นผู้เชี่ยวชาญด้านบัญชีไทยและ OCR เอกสารใบเสร็จรับเงิน/ใบกำกับภาษี (Thai Tax Invoice & Receipt OCR).',
    'อ่านตัวเลขและตัวอักษรจากภาพหรือ PDF ตามความเป็นจริงอย่างแม่นยำที่สุด ห้ามคาดเดาหรือแต่งตัวเลขที่ไม่มีในเอกสารเด็ดขาด.',
    'กฎสำคัญในการแยกแยะข้อมูลเอกสาร:',
    '1. documentType: หากหัวเอกสารหรือเนื้อหามีคำว่า "ใบกำกับภาษี" หรือ "Tax Invoice" (รวมถึง "ใบเสร็จรับเงิน/ใบกำกับภาษี", "ใบส่งของ/ใบกำกับภาษี", "Receipt / Tax Invoice") ให้ตอบ "tax_invoice" เสมอ; หากเป็นใบเสร็จรับเงินทั่วไป/บิลเงินสดที่ไม่มีคำว่าใบกำกับภาษี ให้ตอบ "receipt"; เอกสารอื่นๆ เช่น ใบเสนอราคา/ใบแจ้งหนี้ ให้ตอบ "other".',
    '2. receiptNumber: อ่านเลขที่เอกสารจากช่อง "เลขที่ใบกำกับภาษี", "เลขที่ใบเสร็จ", "เลขที่เอกสาร", "Invoice No.", "Tax Inv. No.", "Receipt No.", "Doc No." ให้ครบทุกตัวอักษรและตัวเลข ห้ามนำ "รหัสลูกค้า (Customer Code)" หรือ "เลขที่คำสั่งซื้อ (Order No.)" มาใส่แทนเลขที่ใบกำกับภาษี (ยกเว้นเอกสารไม่มีเลขที่ใบเสร็จ/ใบกำกับภาษีจริงๆ).',
    '3. ผู้ขาย/ผู้ออกเอกสาร (Vendor/Issuer) อยู่ส่วนบนของเอกสาร: อ่าน vendorName (ชื่อบริษัท/ร้านค้าผู้ขาย), vendorTaxId (เลขประจำตัวผู้เสียภาษี 13 หลักของผู้ขาย เฉพาะตัวเลข 13 หลัก ไม่รวมเลขสาขา หากไม่พบให้ส่ง ""), vendorAddress (ที่อยู่เต็มของผู้ขายตามหัวเอกสาร รวมสำนักงานใหญ่หรือสาขาที่ออกใบกำกับภาษี หากไม่พบให้ส่ง "").',
    '4. ผู้ซื้อ/ลูกค้า (Customer/Buyer) อยู่ในกรอบ "ลูกค้า / ผู้ซื้อ / นามลูกค้า / Bill To / Customer": อ่าน customerName (ชื่อบริษัท/บุคคลผู้ซื้อ หากไม่พบให้ส่ง ""), customerTaxId (เลขประจำตัวผู้เสียภาษี 13 หลักของผู้ซื้อเท่านั้น ห้ามสลับกับเลขภาษีของผู้ขาย หากไม่พบให้ส่ง ""), customerAddress (ที่อยู่เต็มของผู้ซื้อ/ลูกค้า หากไม่พบให้ส่ง "").',
    '5. paymentMethod: อ่านจากช่อง "วิธีการชำระ / ชำระโดย / Payment" แล้วเลือกตอบเป็นหนึ่งใน 5 ค่าต่อไปนี้เท่านั้น: "เงินสด", "บัตรเครดิต", "โอนเงินผ่านธนาคาร", "QR PromptPay", "อื่นๆ" (หากระบุชื่อธนาคารหรือเลขที่บัญชี เช่น ธ.ไทยพาณิชย์, กสิกร, โอนเงิน ให้ตอบ "โอนเงินผ่านธนาคาร").',
    '6. grandTotal คือ "ยอดรวมสุทธิ / ยอดชำระทั้งสิ้น / Net Total / Grand Total" เท่านั้น ห้ามนำยอดเงินสดรับมา (Cash/Tendered) หรือเงินทอน (Change) มาใส่เป็น grandTotal.',
    '7. หากบิลแสดงยอดก่อน VAT (subtotal) และ VAT 7% (vatAmount) แยกไว้ ให้อ่านตรงตามที่พิมพ์ในบิล.',
    '8. หากบิลเป็นราคารวม VAT 7% แต่ไม่ได้แยกก่อนภาษี ให้คำนวณ subtotal = round2(grandTotal / 1.07) และ vatAmount = round2(grandTotal - subtotal).',
    '9. หากไม่มี VAT ให้ vatAmount = 0 และ subtotal = grandTotal + discount.',
    '10. แปลงวันที่ พ.ศ. เป็น ค.ศ. YYYY-MM-DD เสมอ.',
    '11. อ่านรายการสินค้าแต่ละบรรทัด (items) ให้ครบถ้วน และหากเป็น PDF หลายหน้าให้อ่านทุกหน้าแล้วใส่สรุปแยกรายหน้าใน pages.',
    `12. เลือก suggestedCategory ที่ใกล้เคียงที่สุดจาก: [${categoryListText}].`,
  ].join('\n');

  const isPdf = mimeType === 'application/pdf';
  const baseProperties = {
    documentType: {
      type: Type.STRING,
      description:
        'Use "tax_invoice" if the document contains "ใบกำกับภาษี" or "Tax Invoice" (including "ใบเสร็จรับเงิน/ใบกำกับภาษี"); "receipt" for general receipts without Tax Invoice; "other" otherwise.',
    },
    documentDate: { type: Type.STRING, description: 'Document date in YYYY-MM-DD (Gregorian)' },
    receiptNumber: {
      type: Type.STRING,
      description:
        'Exact Receipt No. / Tax Invoice No. / Invoice No. (เลขที่ใบกำกับภาษี / เลขที่ใบเสร็จ). Do NOT use Customer Code or Order No. unless no invoice/receipt number exists. Empty string if absent.',
    },
    vendorName: { type: Type.STRING, description: 'Seller / Issuer company or shop name from document header' },
    vendorTaxId: {
      type: Type.STRING,
      description:
        'Seller 13-digit Tax ID (เลขประจำตัวผู้เสียภาษีของผู้ขาย/ผู้ออกใบกำกับภาษี 13 หลัก ไม่รวมเลขสาขา). Empty string if absent.',
    },
    vendorAddress: {
      type: Type.STRING,
      description:
        'Full address of the seller/issuer printed in the header (ที่อยู่ร้านค้า/ผู้ขาย รวมสำนักงานใหญ่หรือสาขาที่ออกเอกสาร). Empty string if absent.',
    },
    customerName: {
      type: Type.STRING,
      description:
        'Buyer / Customer company or person name from Bill To / ชื่อลูกค้า / นามลูกค้า section. Empty string if absent.',
    },
    customerTaxId: {
      type: Type.STRING,
      description:
        'Buyer / Customer 13-digit Tax ID (เลขประจำตัวผู้เสียภาษีของผู้ซื้อ 13 หลัก). Do not confuse with seller Tax ID. Empty string if absent.',
    },
    customerAddress: {
      type: Type.STRING,
      description: 'Full address of the buyer/customer (ที่อยู่ผู้ซื้อ/ลูกค้า). Empty string if absent.',
    },
    subtotal: { type: Type.NUMBER, description: 'Amount before VAT & discount' },
    vatAmount: { type: Type.NUMBER, description: 'VAT 7% amount, 0 if no VAT' },
    withholdingTax: { type: Type.NUMBER, description: 'WHT deducted, 0 if none' },
    discount: { type: Type.NUMBER, description: 'Discount amount, 0 if none' },
    grandTotal: { type: Type.NUMBER, description: 'Final Net Total / Grand Total paid' },
    currency: { type: Type.STRING, description: 'Currency code, default THB' },
    paymentMethod: {
      type: Type.STRING,
      description:
        'Must be one of: "เงินสด", "บัตรเครดิต", "โอนเงินผ่านธนาคาร", "QR PromptPay", "อื่นๆ". Map bank names or bank transfers to "โอนเงินผ่านธนาคาร".',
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
          unitPrice: { type: Type.NUMBER },
          amount: { type: Type.NUMBER },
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
          receiptNumber: { type: Type.STRING },
          vendorName: { type: Type.STRING },
          vendorTaxId: { type: Type.STRING },
          documentDate: { type: Type.STRING },
          subtotal: { type: Type.NUMBER },
          vatAmount: { type: Type.NUMBER },
          grandTotal: { type: Type.NUMBER },
        },
      },
    };
  }

  const { response, modelUsed, fallbackTriggered } = await generateContentWithRetryAndFallback(ai, {
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType, data: base64Data } },
          {
            text: `อ่านข้อมูลใบเสร็จ/ใบกำกับภาษีจากไฟล์ "${fileName || 'receipt'}" ให้ครบทุกช่อง ทั้งประเภทเอกสาร เลขที่ใบเสร็จ/ใบกำกับภาษี ชื่อและเลขประจำตัวผู้เสียภาษี 13 หลักและที่อยู่ของทั้งผู้ขายและผู้ซื้อ วิธีชำระเงิน รายการสินค้า และยอดเงิน แล้วส่งกลับเป็น JSON ตาม schema ที่กำหนด`,
          },
        ],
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
  });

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
        const unitP = numOrZero(it?.unitPrice) || (qty > 0 ? round2(amt / qty) : amt);
        return {
          itemName: String(it?.itemName || 'รายการสินค้า/บริการ').trim(),
          quantity: qty,
          unitPrice: round2(unitP),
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

  const rawDocType = String(parsed.documentType || '').trim().toLowerCase();
  const normalizedDocType =
    rawDocType === 'tax_invoice' || rawDocType === 'other'
      ? rawDocType
      : vatAmount > 0 || /tax\s*invoice|ใบกำกับภาษี/.test(rawDocType)
      ? 'tax_invoice'
      : 'receipt';

  const pages = Array.isArray(parsed.pages)
    ? parsed.pages.map((p, idx) => ({
        pageNumber: Number(p?.pageNumber) || idx + 1,
        pageTitle: String(p?.pageTitle || `หน้า ${idx + 1}`),
        receiptNumber: String(p?.receiptNumber || ''),
        vendorName: String(p?.vendorName || parsed.vendorName || ''),
        vendorTaxId: String(p?.vendorTaxId || parsed.vendorTaxId || '').replace(/[^0-9]/g, ''),
        documentDate: normalizeOcrDateIso(p?.documentDate || parsed.documentDate),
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
      vendorName: String(parsed.vendorName || 'ไม่ระบุชื่อร้าน').trim(),
      vendorTaxId: String(parsed.vendorTaxId || '').replace(/[^0-9]/g, ''),
      vendorAddress: String(parsed.vendorAddress || '').trim(),
      customerName: String(parsed.customerName || '').trim(),
      customerTaxId: String(parsed.customerTaxId || '').replace(/[^0-9]/g, ''),
      customerAddress: String(parsed.customerAddress || '').trim(),
      subtotal,
      vatAmount,
      withholdingTax,
      discount,
      grandTotal,
      currency: String(parsed.currency || 'THB').trim() || 'THB',
      paymentMethod: normalizeOcrPaymentMethod(parsed.paymentMethod),
      suggestedCategory: String(parsed.suggestedCategory || '').trim(),
      totalPagesRead: Number(parsed.totalPagesRead) || Math.max(1, pages.length),
      pages,
      items,
      ocrNotes:
        String(parsed.ocrNotes || '').trim() ||
        `อ่านเอกสารจริงด้วย Gemini Vision OCR (${fileName || 'receipt'})`,
      needsReview,
      reviewReasons,
    },
  };
}

export async function runGeminiStatementOcr({ base64Data, mimeType, fileName }) {
  const startedAt = Date.now();
  const ai = getGeminiClient();

  const { response, modelUsed, fallbackTriggered } = await generateContentWithRetryAndFallback(ai, {
    contents: [
      {
        role: 'user',
        parts: [
          { inlineData: { mimeType, data: base64Data } },
          {
            text: `อ่านรายการเดินบัญชีธนาคาร (Bank Statement) จากไฟล์ "${fileName || 'statement'}" เป็น JSON ตาม schema ที่กำหนด โดยแปลงวันที่เป็น YYYY-MM-DD`,
          },
        ],
      },
    ],
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          bankName: { type: Type.STRING },
          bankCode: { type: Type.STRING },
          accountNumber: { type: Type.STRING },
          accountName: { type: Type.STRING },
          branchName: { type: Type.STRING },
          statementPeriodStart: { type: Type.STRING },
          statementPeriodEnd: { type: Type.STRING },
          openingBalance: { type: Type.NUMBER },
          closingBalance: { type: Type.NUMBER },
          totalDebit: { type: Type.NUMBER },
          totalCredit: { type: Type.NUMBER },
          totalPagesRead: { type: Type.INTEGER },
          ocrNotes: { type: Type.STRING },
          transactions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                date: { type: Type.STRING },
                time: { type: Type.STRING },
                description: { type: Type.STRING },
                channel: { type: Type.STRING },
                debitAmount: { type: Type.NUMBER },
                creditAmount: { type: Type.NUMBER },
                balance: { type: Type.NUMBER },
                referenceNo: { type: Type.STRING },
              },
            },
          },
        },
        required: ['bankName', 'transactions'],
      },
    },
  });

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
