import {
  verifyFirebaseRequest,
  jsonResponse,
  parseBase64Payload,
  mapGeminiApiError,
  runGeminiReceiptOcr,
} from './_ocrShared.mjs';

export default async function handler(req) {
  if (req.method !== 'POST') {
    return jsonResponse(405, { success: false, error: 'Method Not Allowed' });
  }
  const user = await verifyFirebaseRequest(req);
  if (!user) {
    return jsonResponse(401, {
      success: false,
      error: 'กรุณาเข้าสู่ระบบด้วยบัญชีผู้ใช้งานที่ยืนยันตัวตนแล้วก่อนใช้ OCR',
    });
  }

  try {
    const body = await req.json();
    const { imageBase64, extraImages, pdfText, knownBuyers, mimeType, fileName, categoryNames } = body || {};
    const parsed = parseBase64Payload(imageBase64, mimeType, fileName);
    const safeKnownBuyers = Array.isArray(knownBuyers)
      ? knownBuyers
          .slice(0, 5)
          .map((kb) => ({
            name: String(kb?.name || '').trim(),
            taxId: String(kb?.taxId || '').replace(/[^0-9]/g, ''),
            address: String(kb?.address || '').trim(),
          }))
          .filter((kb) => kb.name && kb.taxId.length === 13)
      : [];

    const result = await runGeminiReceiptOcr({
      base64Data: parsed.base64Data,
      mimeType: parsed.mimeType,
      extraImages: Array.isArray(extraImages) ? extraImages.map((x) => String(x)) : undefined,
      pdfText: typeof pdfText === 'string' ? pdfText : undefined,
      knownBuyers: safeKnownBuyers,
      fileName: typeof fileName === 'string' ? fileName : undefined,
      categoryNames: Array.isArray(categoryNames) ? categoryNames.map(String) : undefined,
    });
    return jsonResponse(200, result);
  } catch (err) {
    const mapped = mapGeminiApiError(err);
    return jsonResponse(mapped.status, { success: false, error: mapped.message });
  }
}
