import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export class PdfPasswordRequiredError extends Error {
  public readonly kind: 'required' | 'incorrect';
  constructor(kind: 'required' | 'incorrect') {
    super(
      kind === 'incorrect'
        ? 'รหัสผ่านไฟล์ PDF ไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง'
        : 'ไฟล์ PDF นี้มีการตั้งรหัสผ่านป้องกัน กรุณากรอกรหัสผ่านเพื่อปลดล็อก'
    );
    this.name = 'PdfPasswordRequiredError';
    this.kind = kind;
  }
}

export function base64ToUint8Array(dataUrlOrBase64: string): Uint8Array {
  const trimmed = (dataUrlOrBase64 || '').trim();
  const commaIdx = trimmed.indexOf(',');
  const b64 = commaIdx !== -1 ? trimmed.slice(commaIdx + 1).trim() : trimmed;
  if (!b64) return new Uint8Array(0);
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function inspectPdfBase64(dataUrlOrBase64: string): {
  valid: boolean;
  isEncrypted: boolean;
  reason?: string;
} {
  try {
    const bytes = base64ToUint8Array(dataUrlOrBase64);
    if (bytes.length < 16) {
      return { valid: false, isEncrypted: false, reason: 'ไฟล์ PDF ว่างเปล่าหรือมีขนาดเล็กผิดปกติ' };
    }
    const header = String.fromCharCode(...bytes.slice(0, 5));
    if (header !== '%PDF-') {
      return { valid: false, isEncrypted: false, reason: 'ไฟล์ไม่ใช่รูปแบบ PDF มาตรฐานหรือไฟล์เสียหาย' };
    }

    // Scan trailer/catalog bytes for /Encrypt dictionary marker
    const needle = '/Encrypt';
    let isEncrypted = false;
    const textChunkLen = Math.min(bytes.length, 65536);
    const tailStart = Math.max(0, bytes.length - textChunkLen);
    let tailText = '';
    for (let i = tailStart; i < bytes.length; i++) {
      tailText += String.fromCharCode(bytes[i]);
    }
    if (tailText.includes(needle)) {
      isEncrypted = true;
    } else if (bytes.length > textChunkLen) {
      let headText = '';
      for (let i = 0; i < textChunkLen; i++) {
        headText += String.fromCharCode(bytes[i]);
      }
      if (headText.includes(needle)) {
        isEncrypted = true;
      }
    }

    return { valid: true, isEncrypted };
  } catch {
    return { valid: false, isEncrypted: false, reason: 'ไม่สามารถถอดรหัสข้อมูลไฟล์ PDF ได้' };
  }
}

export async function getPdfPageCount(
  dataUrlOrBase64: string,
  password?: string
): Promise<number> {
  const bytes = base64ToUint8Array(dataUrlOrBase64);
  if (bytes.length < 16) {
    throw new Error('ไฟล์ PDF ว่างเปล่าหรือเสียหาย');
  }

  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: bytes,
      password: password || undefined,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      throw new PdfPasswordRequiredError(err?.code === 2 ? 'incorrect' : 'required');
    }
    throw new Error(err?.message || 'ไม่สามารถเปิดไฟล์ PDF ได้');
  }

  const numPages = pdfDoc.numPages || 1;
  try {
    if (typeof (pdfDoc as any).destroy === 'function') {
      await (pdfDoc as any).destroy().catch(() => {});
    } else if (typeof pdfDoc.cleanup === 'function') {
      await pdfDoc.cleanup().catch(() => {});
    }
  } catch {}
  return numPages;
}

async function extractOrderedPageText(page: pdfjsLib.PDFPageProxy): Promise<string> {
  try {
    const content = await page.getTextContent();
    const rawItems = (content?.items || []) as Array<{
      str?: string;
      transform?: number[];
      hasEOL?: boolean;
    }>;
    const chunks = rawItems
      .filter((it) => typeof it.str === 'string' && it.str.trim().length > 0)
      .map((it) => ({
        str: String(it.str || '').trim(),
        x: Array.isArray(it.transform) ? Number(it.transform[4]) || 0 : 0,
        y: Array.isArray(it.transform) ? Number(it.transform[5]) || 0 : 0,
      }));

    if (chunks.length === 0) return '';

    // Sort top-to-bottom (higher Y first in PDF coordinates), grouping close Y values into same line
    chunks.sort((a, b) => {
      if (Math.abs(b.y - a.y) > 4.5) return b.y - a.y;
      return a.x - b.x;
    });

    const lines: string[] = [];
    let currentLineY = chunks[0].y;
    let currentLineTokens: Array<{ str: string; x: number }> = [];

    for (const c of chunks) {
      if (Math.abs(c.y - currentLineY) > 4.5) {
        currentLineTokens.sort((a, b) => a.x - b.x);
        lines.push(currentLineTokens.map((t) => t.str).join(' '));
        currentLineY = c.y;
        currentLineTokens = [{ str: c.str, x: c.x }];
      } else {
        currentLineTokens.push({ str: c.str, x: c.x });
      }
    }
    if (currentLineTokens.length > 0) {
      currentLineTokens.sort((a, b) => a.x - b.x);
      lines.push(currentLineTokens.map((t) => t.str).join(' '));
    }

    const combined = lines.join('\n').trim();
    return combined.length > 6500 ? combined.slice(0, 6500) : combined;
  } catch {
    return '';
  }
}

export async function getPdfPageText(
  dataUrlOrBase64: string,
  pageNumber: number = 1,
  password?: string
): Promise<string> {
  try {
    const bytes = base64ToUint8Array(dataUrlOrBase64);
    if (bytes.length < 16) return '';
    const loadingTask = pdfjsLib.getDocument({
      data: bytes,
      password: password || undefined,
    });
    const pdfDoc = await loadingTask.promise;
    try {
      if (pageNumber < 1 || pageNumber > pdfDoc.numPages) return '';
      const page = await pdfDoc.getPage(pageNumber);
      return await extractOrderedPageText(page);
    } finally {
      if (typeof (pdfDoc as any).destroy === 'function') {
        await (pdfDoc as any).destroy().catch(() => {});
      } else if (typeof pdfDoc.cleanup === 'function') {
        await pdfDoc.cleanup().catch(() => {});
      }
    }
  } catch {
    return '';
  }
}

export async function renderPdfPagesToImages(
  dataUrlOrBase64: string,
  options?: {
    password?: string;
    maxPages?: number;
    maxDim?: number;
    quality?: number;
    onPageRendered?: (pageNumber: number, totalPages: number) => void;
  }
): Promise<Array<{ pageNumber: number; base64DataUrl: string; extractedText?: string }>> {
  const bytes = base64ToUint8Array(dataUrlOrBase64);
  if (bytes.length < 16) {
    throw new Error('ไฟล์ PDF ว่างเปล่าหรือเสียหาย');
  }

  let pdfDoc: pdfjsLib.PDFDocumentProxy;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: bytes,
      password: options?.password || undefined,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err: any) {
    if (err?.name === 'PasswordException') {
      throw new PdfPasswordRequiredError(err?.code === 2 ? 'incorrect' : 'required');
    }
    throw new Error(err?.message || 'ไม่สามารถเปิดไฟล์ PDF ได้');
  }

  const totalPages = pdfDoc.numPages;
  const maxPages = Math.min(totalPages, options?.maxPages ?? 30);
  const targetWidth = options?.maxDim ?? 1650;
  const jpegQuality = options?.quality ?? 0.9;
  const rendered: Array<{ pageNumber: number; base64DataUrl: string; extractedText?: string }> = [];

  try {
    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      // Width-aware scaling so tall/narrow thermal PDFs still render crisp (>=1500px wide),
      // while capping maximum canvas height at 4200px to stay safely under browser canvas limits.
      const widthScale = targetWidth / Math.max(baseViewport.width, 1);
      const maxHeightScale = 4200 / Math.max(baseViewport.height, 1);
      const targetScale = Math.min(2.8, maxHeightScale, Math.max(1.5, widthScale));
      const viewport = page.getViewport({ scale: targetScale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: ctx,
        viewport,
        canvas,
      }).promise;

      const extractedText = await extractOrderedPageText(page);

      rendered.push({
        pageNumber: pageNum,
        base64DataUrl: canvas.toDataURL('image/jpeg', jpegQuality),
        extractedText: extractedText || undefined,
      });
      options?.onPageRendered?.(pageNum, maxPages);
    }
  } finally {
    if (typeof (pdfDoc as any).destroy === 'function') {
      await (pdfDoc as any).destroy().catch(() => {});
    } else if (typeof pdfDoc.cleanup === 'function') {
      await pdfDoc.cleanup().catch(() => {});
    }
  }

  if (rendered.length === 0) {
    throw new Error('ไม่พบหน้าเอกสารภายในไฟล์ PDF');
  }

  return rendered;
}

/**
 * For long/tall receipts (height / width > 1.75) or very dense A4 pages,
 * produces overlapping high-resolution horizontal strip crops alongside the overview image
 * so Gemini Vision reads small Thai vowels, 13-digit Tax IDs, and decimal totals clearly.
 */
export async function buildOcrImagePayloads(dataUrl: string): Promise<{
  primaryImage: string;
  extraImages: string[];
}> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    return { primaryImage: dataUrl, extraImages: [] };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const w = img.width;
      const h = img.height;
      const aspect = h / Math.max(w, 1);

      if (aspect <= 1.75 || h < 1500) {
        resolve({ primaryImage: dataUrl, extraImages: [] });
        return;
      }

      // Compute number of overlapping horizontal slices (2 to 4 strips)
      const sliceCount = aspect > 3.2 ? 4 : aspect > 2.3 ? 3 : 2;
      const sliceHeight = Math.ceil(h / sliceCount);
      const overlap = Math.round(sliceHeight * 0.18);
      const outWidth = Math.min(Math.max(w, 1100), 1650);

      // Overview image (scaled cleanly within 2200px tall so layout context is intact)
      let overviewImage = dataUrl;
      if (h > 2400 || w > 1800) {
        const scale = Math.min(2200 / h, 1600 / w, 1);
        const ow = Math.max(1, Math.round(w * scale));
        const oh = Math.max(1, Math.round(h * scale));
        const oCanvas = document.createElement('canvas');
        oCanvas.width = ow;
        oCanvas.height = oh;
        const oCtx = oCanvas.getContext('2d');
        if (oCtx) {
          oCtx.fillStyle = '#FFFFFF';
          oCtx.fillRect(0, 0, ow, oh);
          oCtx.drawImage(img, 0, 0, ow, oh);
          overviewImage = oCanvas.toDataURL('image/jpeg', 0.86);
        }
      }

      const extraImages: string[] = [];
      const maxCombinedChars = 4_200_000;
      let totalChars = overviewImage.length;

      for (let i = 0; i < sliceCount; i++) {
        const srcY = Math.max(0, i * sliceHeight - (i === 0 ? 0 : overlap));
        const srcBottom = Math.min(h, (i + 1) * sliceHeight + (i === sliceCount - 1 ? 0 : overlap));
        const srcH = Math.max(1, srcBottom - srcY);
        const targetH = Math.round((srcH * outWidth) / Math.max(w, 1));

        const canvas = document.createElement('canvas');
        canvas.width = outWidth;
        canvas.height = Math.max(1, targetH);
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, srcY, w, srcH, 0, 0, canvas.width, canvas.height);

        let sliceDataUrl = canvas.toDataURL('image/jpeg', 0.88);
        if (totalChars + sliceDataUrl.length > maxCombinedChars) {
          sliceDataUrl = canvas.toDataURL('image/jpeg', 0.72);
        }
        if (totalChars + sliceDataUrl.length <= maxCombinedChars) {
          extraImages.push(sliceDataUrl);
          totalChars += sliceDataUrl.length;
        }
      }

      resolve({
        primaryImage: overviewImage,
        extraImages,
      });
    };
    img.onerror = () => resolve({ primaryImage: dataUrl, extraImages: [] });
    img.src = dataUrl;
  });
}

/**
 * Ensures a receipt image Data URL fits safely within Firestore's field size limits (<= 390KB).
 * If a PDF Data URL exceeds maxLength, renders its first page as a compressed JPEG thumbnail.
 */
export async function compressImageDataUrlForStorage(
  dataUrl: string,
  maxLength: number = 390000
): Promise<string> {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  if (dataUrl.length <= maxLength) return dataUrl;

  if (dataUrl.startsWith('data:application/pdf')) {
    try {
      const pages = await renderPdfPagesToImages(dataUrl, {
        maxPages: 1,
        maxDim: 1200,
        quality: 0.78,
      });
      if (pages[0]?.base64DataUrl) {
        return compressImageDataUrlForStorage(pages[0].base64DataUrl, maxLength);
      }
    } catch {
      return '';
    }
    return '';
  }

  if (!dataUrl.startsWith('data:image/')) return '';

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const steps: Array<{ maxDim: number; quality: number }> = [
        { maxDim: 1500, quality: 0.8 },
        { maxDim: 1280, quality: 0.72 },
        { maxDim: 1080, quality: 0.65 },
        { maxDim: 900, quality: 0.58 },
      ];

      for (const step of steps) {
        let w = img.width;
        let h = img.height;
        if (w > step.maxDim || h > step.maxDim) {
          if (w > h) {
            h = Math.round((h * step.maxDim) / w);
            w = step.maxDim;
          } else {
            w = Math.round((w * step.maxDim) / h);
            h = step.maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, w);
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const encoded = canvas.toDataURL('image/jpeg', step.quality);
        if (encoded.length <= maxLength) {
          resolve(encoded);
          return;
        }
      }
      resolve('');
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}
