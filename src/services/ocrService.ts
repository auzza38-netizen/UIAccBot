import { auth } from '../firebase';

export async function runRealReceiptOcr(params: {
  imageBase64: string;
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

  const resp = await fetch('/api/ocr/receipt', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      imageBase64: params.imageBase64,
      fileName: params.fileName,
      mimeType: params.mimeType,
      categoryNames: params.categoryNames,
    }),
  });

  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || !payload?.success) {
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

  const resp = await fetch('/api/ocr/statement', {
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
    throw new Error(
      payload?.error || `ไม่สามารถอ่านไฟล์ Statement ด้วย AI OCR ได้ (HTTP ${resp.status})`
    );
  }
  return payload;
}
