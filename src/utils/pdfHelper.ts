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

export async function renderPdfPagesToImages(
  dataUrlOrBase64: string,
  options?: {
    password?: string;
    maxPages?: number;
    maxDim?: number;
    quality?: number;
    onPageRendered?: (pageNumber: number, totalPages: number) => void;
  }
): Promise<Array<{ pageNumber: number; base64DataUrl: string }>> {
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
  const maxDim = options?.maxDim ?? 1750;
  const jpegQuality = options?.quality ?? 0.88;
  const rendered: Array<{ pageNumber: number; base64DataUrl: string }> = [];

  try {
    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const longestSide = Math.max(baseViewport.width, baseViewport.height, 1);
      const targetScale = Math.min(2.4, Math.max(1.25, maxDim / longestSide));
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

      rendered.push({
        pageNumber: pageNum,
        base64DataUrl: canvas.toDataURL('image/jpeg', jpegQuality),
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
