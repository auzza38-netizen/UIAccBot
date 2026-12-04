import { auth } from '../firebase';

async function fetchOcrWithTransientRetry(url: string, init: RequestInit): Promise<Response> {
  let resp = await fetch(url, init);
  if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    resp = await fetch(url, init);
  }
  return resp;
}

export async function runRealReceiptOcr(params: {
  imageBase64: string;
  extraImages?: string[];
  pdfText?: string;
  knownBuyers?: Array<{ name: string; taxId: string; address?: string }>;
  fileName?: string;
  mimeType?: string;
  categoryNames?: string[];
}): Promise<{
  success: boolean;
  modelUsed: string;
  fallbackTriggered: boolean;
  executionTimeMs: number;
  data: any;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('กรุณาเข้าสู่ระบบก่อนใช้งานระบบอ่านเอกสาร OCR');
  }
  const idToken = await user.getIdToken();

  const resp = await fetchOcrWithTransientRetry('/api/ocr/receipt', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      imageBase64: params.imageBase64,
      extraImages: Array.isArray(params.extraImages) && params.extraImages.length > 0 ? params.extraImages : undefined,
      pdfText: params.pdfText ? params.pdfText : undefined,
      knownBuyers: Array.isArray(params.knownBuyers) && params.knownBuyers.length > 0 ? params.knownBuyers : undefined,
      fileName: params.fileName,
      mimeType: params.mimeType,
      categoryNames: params.categoryNames,
    }),
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || !payload?.success) {
    if (resp.status === 404) {
      throw new Error(
        'ไม่พบ API อ่านใบเสร็จ (HTTP 404) — หากคุณเปิดผ่านโฮสต์แบบ Static (เช่น Netlify Drop ที่อัปโหลดเฉพาะโฟลเดอร์ dist) ระบบจะไม่มีเซิร์ฟเวอร์อ่าน OCR กรุณาใช้งานผ่านแอปบน AI Studio หรือ Deploy Netlify แบบเต็มโปรเจกต์พร้อมตั้งค่า GEMINI_API_KEY'
      );
    }
    if (resp.status === 504) {
      throw new Error(
        'การประมวลผล AI OCR ใช้เวลานานเกินกำหนดของเซิร์ฟเวอร์ (HTTP 504) กรุณาลองกด "ลองอ่านภาพใหม่" อีกครั้ง หรือใช้ไฟล์ภาพ/PDF ที่มีขนาดเล็กลง'
      );
    }
    throw new Error(
      payload?.error || `ไม่สามารถอ่านใบเสร็จด้วย AI OCR ได้ (HTTP ${resp.status})`
    );
  }
  return payload;
}

export async function runRealStatementOcr(params: {
  imageBase64: string;
  fileName?: string;
  mimeType?: string;
}): Promise<{
  success: boolean;
  modelUsed: string;
  executionTimeMs?: number;
  data: any;
}> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('กรุณาเข้าสู่ระบบก่อนใช้งานระบบอ่าน Statement');
  }
  const idToken = await user.getIdToken();

  const resp = await fetchOcrWithTransientRetry('/api/ocr/statement', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      imageBase64: params.imageBase64,
      fileName: params.fileName,
      mimeType: params.mimeType,
    }),
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || !payload?.success) {
    if (resp.status === 404) {
      throw new Error(
        'ไม่พบ API อ่าน Statement (HTTP 404) — หากคุณเปิดผ่านโฮสต์แบบ Static (เช่น Netlify Drop) ระบบจะไม่มีเซิร์ฟเวอร์อ่าน OCR กรุณาใช้งานผ่านแอปบน AI Studio หรือ Deploy Netlify แบบเต็มโปรเจกต์พร้อมตั้งค่า GEMINI_API_KEY'
      );
    }
    if (resp.status === 504) {
      throw new Error(
        'การอ่านไฟล์ Statement ใช้เวลานานเกินกำหนดของเซิร์ฟเวอร์ (HTTP 504) กรุณาลองใหม่อีกครั้ง หรือแบ่งช่วงเดือนของไฟล์ PDF ให้สั้นลง'
      );
    }
    throw new Error(
      payload?.error || `ไม่สามารถอ่านไฟล์ Statement ด้วย AI OCR ได้ (HTTP ${resp.status})`
    );
  }
  return payload;
}
