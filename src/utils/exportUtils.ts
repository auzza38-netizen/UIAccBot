import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ExpenseCategory,
  ExpressAccountMapping,
  ExpressIntegrationConfig,
  Project,
  Receipt,
} from '../types';
import {
  DEFAULT_EXPRESS_CONFIG,
  ExpressJournalVoucher,
  buildDefaultExpressMapping,
  buildExpressVouchers,
  downloadExpressFile,
  generateExpressImportText,
} from './expressAccounting';
import { formatCurrency } from './formatters';

export type ExportFormatMode = 'express_accounting' | 'standard_report';

export interface ExportContext {
  receipts: Receipt[];
  projectsMap: Record<string, Project>;
  categoriesMap: Record<string, ExpenseCategory>;
  expressMappingsMap?: Record<string, ExpressAccountMapping>;
  expressConfig?: ExpressIntegrationConfig | null;
  title?: string;
  mode?: ExportFormatMode;
  encoding?: 'TIS-620' | 'UTF-8';
}

function resolveVouchersContext({
  receipts,
  projectsMap,
  categoriesMap,
  expressMappingsMap = {},
  expressConfig,
}: ExportContext): {
  config: ExpressIntegrationConfig;
  mappingsMap: Record<string, ExpressAccountMapping>;
  vouchers: ExpressJournalVoucher[];
} {
  const config = expressConfig || DEFAULT_EXPRESS_CONFIG;
  const mappingsMap: Record<string, ExpressAccountMapping> = { ...expressMappingsMap };

  Object.values(categoriesMap).forEach((cat) => {
    if (!mappingsMap[cat.categoryId]) {
      mappingsMap[cat.categoryId] = buildDefaultExpressMapping(cat, config);
    }
  });

  const vouchers = buildExpressVouchers(
    receipts,
    mappingsMap,
    projectsMap,
    categoriesMap,
    config
  );

  return { config, mappingsMap, vouchers };
}

/**
 * Export Receipts & Express Accounting Double-Entry Package to Excel (.xlsx)
 */
export function exportReceiptsToExcel(ctx: ExportContext) {
  const {
    receipts,
    projectsMap,
    categoriesMap,
    title = 'รายงานสรุปบัญชี_Express',
  } = ctx;

  const { mappingsMap, vouchers } = resolveVouchersContext(ctx);
  const voucherByReceiptId = new Map<string, ExpressJournalVoucher>();
  vouchers.forEach((v) => voucherByReceiptId.set(v.receiptId, v));

  // ==================== SHEET 1: ใบเสร็จรับเงิน + รหัสบัญชี Express ====================
  const rows = receipts.map((r, idx) => {
    const project = projectsMap[r.projectId];
    const category = categoriesMap[r.categoryId];
    const mapping =
      mappingsMap[r.categoryId] ||
      buildDefaultExpressMapping(
        category || {
          categoryId: r.categoryId || 'cat-other',
          categoryName: 'ไม่ระบุ',
          isActive: true,
          createdAt: '',
        }
      );
    const voucher = voucherByReceiptId.get(r.receiptId);

    const itemsSummary =
      r.items && r.items.length > 0
        ? r.items
            .map(
              (it) =>
                `${it.itemName}${
                  it.quantity ? ` (${it.quantity} x ${formatCurrency(it.unitPrice || 0, false)})` : ''
                }`
            )
            .join('; ')
        : r.vendorName
        ? `ค่าใช้จ่ายตามใบเสร็จ (${r.vendorName})`
        : '-';

    return {
      'ลำดับ': idx + 1,
      'เลขที่ใบสำคัญ Express': voucher?.voucherNo || '-',
      'ประเภทเอกสาร Express': mapping.expressDocType,
      'รหัสบัญชี Express (Dr.)': mapping.expressAccountCode,
      'ชื่อบัญชี Express': mapping.expressAccountName,
      'รหัสแผนก/ฝ่าย Express': voucher?.departmentCode || '-',
      'วันที่เอกสาร': r.documentDate,
      'วันที่บันทึก': r.uploadDate,
      'รหัสโครงการ': project ? project.projectCode : '-',
      'ชื่อโครงการ / หน่วยงาน': project ? project.clientName : '-',
      'ชื่อลูกค้า หรือ หน่วยงาน (ผู้ซื้อในบิล)':
        r.customerName || (project ? project.clientName : '-'),
      'เลขผู้เสียภาษีผู้ซื้อ': r.customerTaxId || '-',
      'ที่อยู่ผู้ซื้อ / ลูกค้า (ในบิล)': r.customerAddress || '-',
      'เลขที่ใบเสร็จ': r.receiptNumber || 'ไม่มีเลขที่',
      'ชื่อร้านค้า / ผู้ขาย': r.vendorName || '-',
      'เลขประจำตัวผู้เสียภาษีผู้ขาย': r.vendorTaxId || '-',
      'ที่อยู่ร้านค้า / ผู้ขาย (ในบิล)': r.vendorAddress || '-',
      'หมวดหมู่': category ? category.categoryName : 'ไม่ระบุ',
      'รายการสินค้า / บริการ': itemsSummary,
      'จำนวนรายการย่อย': r.items?.length || 1,
      'ยอดก่อนภาษี (บาท)': r.subtotal || 0,
      'ภาษีมูลค่าเพิ่ม VAT (บาท)': r.vatAmount || 0,
      'หัก ณ ที่จ่าย (บาท)': r.withholdingTax || 0,
      'ส่วนลด (บาท)': r.discount || 0,
      'ยอดสุทธิ (บาท)': r.grandTotal || 0,
      'วิธีชำระเงิน': r.paymentMethod || '-',
      'ผู้บันทึก': r.uploadedByEmail || '-',
      'สถานะการตรวจสอบ':
        r.verificationStatus === 'verified'
          ? 'ตรวจสอบแล้ว'
          : r.verificationStatus === 'needs_review'
          ? 'รอการตรวจสอบ'
          : 'ฉบับร่าง',
      'สถานะการอนุมัติ':
        r.approvalStatus === 'approved'
          ? 'อนุมัติแล้ว'
          : r.approvalStatus === 'pending'
          ? 'รออนุมัติ'
          : r.approvalStatus === 'rejected'
          ? 'ไม่อนุมัติ'
          : 'ฉบับร่าง',
      'หมายเหตุ': r.notes || '',
    };
  });

  const totalSubtotal = receipts.reduce((sum, r) => sum + (r.subtotal || 0), 0);
  const totalVat = receipts.reduce((sum, r) => sum + (r.vatAmount || 0), 0);
  const totalWht = receipts.reduce((sum, r) => sum + (r.withholdingTax || 0), 0);
  const totalDiscount = receipts.reduce((sum, r) => sum + (r.discount || 0), 0);
  const totalGrand = receipts.reduce((sum, r) => sum + (r.grandTotal || 0), 0);
  const totalItemCount = receipts.reduce((sum, r) => sum + (r.items?.length || 1), 0);

  const summaryRow = {
    'ลำดับ': 'รวมทั้งสิ้น',
    'เลขที่ใบสำคัญ Express': `${vouchers.length} ใบสำคัญ`,
    'ประเภทเอกสาร Express': '',
    'รหัสบัญชี Express (Dr.)': '',
    'ชื่อบัญชี Express': '',
    'รหัสแผนก/ฝ่าย Express': '',
    'วันที่เอกสาร': `${receipts.length} ใบ`,
    'วันที่บันทึก': '',
    'รหัสโครงการ': '',
    'ชื่อโครงการ / หน่วยงาน': '',
    'ชื่อลูกค้า หรือ หน่วยงาน (ผู้ซื้อในบิล)': '',
    'เลขผู้เสียภาษีผู้ซื้อ': '',
    'ที่อยู่ผู้ซื้อ / ลูกค้า (ในบิล)': '',
    'เลขที่ใบเสร็จ': '',
    'ชื่อร้านค้า / ผู้ขาย': '',
    'เลขประจำตัวผู้เสียภาษีผู้ขาย': '',
    'ที่อยู่ร้านค้า / ผู้ขาย (ในบิล)': '',
    'หมวดหมู่': '',
    'รายการสินค้า / บริการ': `รวมรายการย่อยทั้งหมด ${totalItemCount} รายการ`,
    'จำนวนรายการย่อย': totalItemCount,
    'ยอดก่อนภาษี (บาท)': totalSubtotal,
    'ภาษีมูลค่าเพิ่ม VAT (บาท)': totalVat,
    'หัก ณ ที่จ่าย (บาท)': totalWht,
    'ส่วนลด (บาท)': totalDiscount,
    'ยอดสุทธิ (บาท)': totalGrand,
    'วิธีชำระเงิน': '',
    'ผู้บันทึก': '',
    'สถานะการตรวจสอบ': '',
    'สถานะการอนุมัติ': '',
    'หมายเหตุ': '',
  };

  const workbook = XLSX.utils.book_new();

  // ==================== SHEET 2: Express_GLJRNL_ลงบัญชีคู่ ====================
  const gljrnlRows: Array<Record<string, unknown>> = [];
  let sumDr = 0;
  let sumCr = 0;

  vouchers.forEach((v) => {
    v.lines.forEach((l) => {
      sumDr += l.debit;
      sumCr += l.credit;
      gljrnlRows.push({
        VOUCHER: v.voucherNo,
        VOUDAT: v.docDate,
        DOCTYP: v.docType,
        SEQ: l.seq,
        ACCNUM: l.accountCode,
        ACCNAM: l.accountName,
        DEPCOD: v.departmentCode,
        DESCRIP: l.description,
        DEBIT: l.debit,
        CREDIT: l.credit,
        VENDOR: v.vendorName,
        TAXID: v.vendorTaxId,
        REF_DOC: v.receiptNumber,
        BALANCED: v.isBalanced ? 'OK' : 'UNBALANCED',
      });
    });
  });

  gljrnlRows.push({
    VOUCHER: 'TOTAL',
    VOUDAT: `${vouchers.length} ใบสำคัญ`,
    DOCTYP: '',
    SEQ: '',
    ACCNUM: '',
    ACCNAM: 'รวมเดบิต / เครดิต (GLJRNL)',
    DEPCOD: '',
    DESCRIP: '',
    DEBIT: Math.round(sumDr * 100) / 100,
    CREDIT: Math.round(sumCr * 100) / 100,
    VENDOR: '',
    TAXID: '',
    REF_DOC: '',
    BALANCED: Math.abs(sumDr - sumCr) <= 0.01 ? 'BALANCED' : 'DIFF',
  });

  const gljrnlSheet = XLSX.utils.json_to_sheet(gljrnlRows);
  gljrnlSheet['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 8 },
    { wch: 6 },
    { wch: 14 },
    { wch: 30 },
    { wch: 12 },
    { wch: 36 },
    { wch: 15 },
    { wch: 15 },
    { wch: 28 },
    { wch: 16 },
    { wch: 16 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(workbook, gljrnlSheet, 'Express_GLJRNL_ลงบัญชีคู่');

  // ==================== SHEET 3: Express_ISVAT_ภาษีซื้อ ====================
  const vatVouchers = vouchers.filter((v) => v.hasPurchaseVat);
  const isvatRows: Array<Record<string, unknown>> = vatVouchers.map((v, i) => ({
    ลำดับ: i + 1,
    VATPRD: v.docDate.replace(/-/g, '').slice(0, 6),
    DOCDAT: v.docDate,
    DOCNUM: v.receiptNumber,
    VOUCHER: v.voucherNo,
    DESCRIP: v.vendorName,
    TAXID: v.vendorTaxId || '',
    AMT01: v.taxBase,
    VAT01: v.vatAmount,
    TOTAL_INC_VAT: Math.round((v.taxBase + v.vatAmount) * 100) / 100,
  }));

  isvatRows.push({
    ลำดับ: 'รวมทั้งสิ้น',
    VATPRD: `${vatVouchers.length} ฉบับ`,
    DOCDAT: '',
    DOCNUM: '',
    VOUCHER: '',
    DESCRIP: 'รวมรายงานภาษีซื้อ (ISVAT.DBF)',
    TAXID: '',
    AMT01: Math.round(vatVouchers.reduce((s, v) => s + v.taxBase, 0) * 100) / 100,
    VAT01: Math.round(vatVouchers.reduce((s, v) => s + v.vatAmount, 0) * 100) / 100,
    TOTAL_INC_VAT:
      Math.round(vatVouchers.reduce((s, v) => s + v.taxBase + v.vatAmount, 0) * 100) / 100,
  });

  const isvatSheet = XLSX.utils.json_to_sheet(isvatRows);
  isvatSheet['!cols'] = [
    { wch: 10 },
    { wch: 10 },
    { wch: 12 },
    { wch: 18 },
    { wch: 14 },
    { wch: 30 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(workbook, isvatSheet, 'Express_ISVAT_ภาษีซื้อ');

  // ==================== SHEET 4: Express_APMAS_เจ้าหนี้ ====================
  const uniqueVendors = new Map<string, ExpressJournalVoucher>();
  vouchers.forEach((v) => {
    const key = v.vendorTaxId || v.vendorName;
    if (key && !uniqueVendors.has(key)) uniqueVendors.set(key, v);
  });

  const apmasRows = Array.from(uniqueVendors.values()).map((v, idx) => ({
    SUPCOD: `SUP${String(idx + 1).padStart(4, '0')}`,
    SUPNAM: v.vendorName,
    TAXID: v.vendorTaxId || '',
    ADDR01: v.vendorAddress || '',
    DEFAULT_DEPCOD: v.departmentCode,
  }));
  const apmasSheet = XLSX.utils.json_to_sheet(apmasRows);
  apmasSheet['!cols'] = [
    { wch: 12 },
    { wch: 32 },
    { wch: 16 },
    { wch: 44 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(workbook, apmasSheet, 'Express_APMAS_เจ้าหนี้');

  // ==================== SHEET 5: Express_GLACC_ผังบัญชี ====================
  const glaccRows = Object.values(mappingsMap).map((m) => ({
    ACCNUM: m.expressAccountCode,
    ACCNAM: m.expressAccountName,
    DOCTYPE: m.expressDocType,
    VAT_ACC: m.expressVatAccountCode || '1154-01',
    WHT_ACC: m.expressWhtAccountCode || '2134-01',
    CREDIT_ACC: m.expressCreditAccountCode,
    DEPCOD: m.expressDepartmentCode || '',
    UIACCBOT_CAT_ID: m.categoryId,
    UIACCBOT_CAT_NAME: m.categoryName,
  }));
  const glaccSheet = XLSX.utils.json_to_sheet(glaccRows);
  glaccSheet['!cols'] = [
    { wch: 14 },
    { wch: 32 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 20 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(workbook, glaccSheet, 'Express_GLACC_ผังบัญชี');

  // ==================== SHEET 6: ใบเสร็จรับเงิน ====================
  const worksheet = XLSX.utils.json_to_sheet([...rows, summaryRow]);
  worksheet['!cols'] = [
    { wch: 8 },
    { wch: 16 },
    { wch: 12 },
    { wch: 16 },
    { wch: 26 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 24 },
    { wch: 28 },
    { wch: 18 },
    { wch: 36 },
    { wch: 18 },
    { wch: 28 },
    { wch: 18 },
    { wch: 36 },
    { wch: 20 },
    { wch: 35 },
    { wch: 14 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 24 },
    { wch: 16 },
    { wch: 16 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(workbook, worksheet, 'ใบเสร็จรับเงิน');

  // ==================== SHEET 7: รายละเอียดสินค้า_LineItems ====================
  const lineItemRows: Record<string, unknown>[] = [];
  receipts.forEach((r) => {
    const project = projectsMap[r.projectId];
    const category = categoriesMap[r.categoryId];
    const voucher = voucherByReceiptId.get(r.receiptId);

    if (r.items && r.items.length > 0) {
      r.items.forEach((item) => {
        lineItemRows.push({
          'ลำดับ': lineItemRows.length + 1,
          'เลขที่ใบสำคัญ Express': voucher?.voucherNo || '-',
          'เลขที่ใบเสร็จ': r.receiptNumber || 'ไม่มีเลขที่',
          'วันที่เอกสาร': r.documentDate,
          'รหัสโครงการ': project ? project.projectCode : '-',
          'ชื่อโครงการ / หน่วยงาน': project ? project.clientName : '-',
          'ชื่อลูกค้า หรือ หน่วยงาน (ผู้ซื้อในบิล)':
            r.customerName || (project ? project.clientName : '-'),
          'เลขผู้เสียภาษีผู้ซื้อ': r.customerTaxId || '-',
          'ที่อยู่ผู้ซื้อ / ลูกค้า (ในบิล)': r.customerAddress || '-',
          'ชื่อร้านค้า / ผู้ขาย': r.vendorName || '-',
          'เลขประจำตัวผู้เสียภาษีผู้ขาย': r.vendorTaxId || '-',
          'ที่อยู่ร้านค้า / ผู้ขาย (ในบิล)': r.vendorAddress || '-',
          'หมวดหมู่': category ? category.categoryName : 'ไม่ระบุ',
          'หน้าที่ตรวจพบ (PDF)': item.pageNumber || 1,
          'ชื่อสินค้า / บริการ': item.itemName,
          'จำนวน': item.quantity || 1,
          'ราคาต่อหน่วย (บาท)': item.unitPrice || 0,
          'รวมเป็นเงิน (บาท)':
            item.amount || (item.quantity && item.unitPrice ? item.quantity * item.unitPrice : 0),
          'ยอดสุทธิใบเสร็จ (บาท)': r.grandTotal || 0,
          'ผู้บันทึก': r.uploadedByEmail || '-',
          'สถานะการอนุมัติ':
            r.approvalStatus === 'approved'
              ? 'อนุมัติแล้ว'
              : r.approvalStatus === 'pending'
              ? 'รออนุมัติ'
              : 'ฉบับร่าง',
        });
      });
    } else {
      lineItemRows.push({
        'ลำดับ': lineItemRows.length + 1,
        'เลขที่ใบสำคัญ Express': voucher?.voucherNo || '-',
        'เลขที่ใบเสร็จ': r.receiptNumber || 'ไม่มีเลขที่',
        'วันที่เอกสาร': r.documentDate,
        'รหัสโครงการ': project ? project.projectCode : '-',
        'ชื่อโครงการ / หน่วยงาน': project ? project.clientName : '-',
        'ชื่อลูกค้า หรือ หน่วยงาน (ผู้ซื้อในบิล)':
          r.customerName || (project ? project.clientName : '-'),
        'เลขผู้เสียภาษีผู้ซื้อ': r.customerTaxId || '-',
        'ที่อยู่ผู้ซื้อ / ลูกค้า (ในบิล)': r.customerAddress || '-',
        'ชื่อร้านค้า / ผู้ขาย': r.vendorName || '-',
        'เลขประจำตัวผู้เสียภาษีผู้ขาย': r.vendorTaxId || '-',
        'ที่อยู่ร้านค้า / ผู้ขาย (ในบิล)': r.vendorAddress || '-',
        'หมวดหมู่': category ? category.categoryName : 'ไม่ระบุ',
        'หน้าที่ตรวจพบ (PDF)': 1,
        'ชื่อสินค้า / บริการ': r.vendorName
          ? `ค่าใช้จ่ายตามใบเสร็จ (${r.vendorName})`
          : 'ไม่ระบุรายการย่อย',
        'จำนวน': 1,
        'ราคาต่อหน่วย (บาท)': r.grandTotal || 0,
        'รวมเป็นเงิน (บาท)': r.grandTotal || 0,
        'ยอดสุทธิใบเสร็จ (บาท)': r.grandTotal || 0,
        'ผู้บันทึก': r.uploadedByEmail || '-',
        'สถานะการอนุมัติ':
          r.approvalStatus === 'approved'
            ? 'อนุมัติแล้ว'
            : r.approvalStatus === 'pending'
            ? 'รออนุมัติ'
            : 'ฉบับร่าง',
      });
    }
  });

  const totalLineItemAmount = lineItemRows.reduce(
    (sum, item) => sum + (Number(item['รวมเป็นเงิน (บาท)']) || 0),
    0
  );

  lineItemRows.push({
    'ลำดับ': 'รวมทั้งสิ้น',
    'เลขที่ใบสำคัญ Express': '',
    'เลขที่ใบเสร็จ': `${lineItemRows.length} รายการ`,
    'วันที่เอกสาร': '',
    'รหัสโครงการ': '',
    'ชื่อโครงการ / หน่วยงาน': '',
    'ชื่อลูกค้า หรือ หน่วยงาน (ผู้ซื้อในบิล)': '',
    'เลขผู้เสียภาษีผู้ซื้อ': '',
    'ที่อยู่ผู้ซื้อ / ลูกค้า (ในบิล)': '',
    'ชื่อร้านค้า / ผู้ขาย': '',
    'เลขประจำตัวผู้เสียภาษีผู้ขาย': '',
    'ที่อยู่ร้านค้า / ผู้ขาย (ในบิล)': '',
    'หมวดหมู่': '',
    'หน้าที่ตรวจพบ (PDF)': '',
    'ชื่อสินค้า / บริการ': '',
    'จำนวน': lineItemRows.reduce((sum, item) => sum + (Number(item['จำนวน']) || 0), 0),
    'ราคาต่อหน่วย (บาท)': '',
    'รวมเป็นเงิน (บาท)': totalLineItemAmount,
    'ยอดสุทธิใบเสร็จ (บาท)': totalGrand,
    'ผู้บันทึก': '',
    'สถานะการอนุมัติ': '',
  });

  const lineItemWorksheet = XLSX.utils.json_to_sheet(lineItemRows);
  XLSX.utils.book_append_sheet(workbook, lineItemWorksheet, 'รายละเอียดสินค้า_LineItems');

  // ==================== SHEET 8: สรุปยอดคีย์ตาม_User ====================
  const userMap: Record<
    string,
    { count: number; total: number; vat: number; approved: number; pending: number }
  > = {};
  receipts.forEach((r) => {
    const u = r.uploadedByEmail || 'Unknown';
    if (!userMap[u]) userMap[u] = { count: 0, total: 0, vat: 0, approved: 0, pending: 0 };
    userMap[u].count += 1;
    userMap[u].total += r.grandTotal || 0;
    userMap[u].vat += r.vatAmount || 0;
    if (r.approvalStatus === 'approved') userMap[u].approved += 1;
    else if (r.approvalStatus === 'pending') userMap[u].pending += 1;
  });

  const userRows: Record<string, unknown>[] = Object.entries(userMap)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([email, d], idx) => ({
      'ลำดับ': idx + 1,
      'ผู้บันทึกข้อมูล (Email)': email,
      'จำนวนใบเสร็จ (ใบ)': d.count,
      'ยอดเงินรวมที่คีย์ (บาท)': d.total,
      'ภาษี VAT รวม (บาท)': d.vat,
      'อนุมัติแล้ว (ใบ)': d.approved,
      'รออนุมัติ (ใบ)': d.pending,
      'สัดส่วนการคีย์ (%)': totalGrand > 0 ? ((d.total / totalGrand) * 100).toFixed(1) + '%' : '0%',
      'ยอดเฉลี่ยต่อใบ (บาท)': d.count > 0 ? Math.round(d.total / d.count) : 0,
    }));

  userRows.push({
    'ลำดับ': 'รวมทั้งสิ้น',
    'ผู้บันทึกข้อมูล (Email)': `${Object.keys(userMap).length} คน`,
    'จำนวนใบเสร็จ (ใบ)': receipts.length,
    'ยอดเงินรวมที่คีย์ (บาท)': totalGrand,
    'ภาษี VAT รวม (บาท)': totalVat,
    'อนุมัติแล้ว (ใบ)': Object.values(userMap).reduce((s, x) => s + x.approved, 0),
    'รออนุมัติ (ใบ)': Object.values(userMap).reduce((s, x) => s + x.pending, 0),
    'สัดส่วนการคีย์ (%)': '100.0%',
    'ยอดเฉลี่ยต่อใบ (บาท)': receipts.length > 0 ? Math.round(totalGrand / receipts.length) : 0,
  });

  const userWorksheet = XLSX.utils.json_to_sheet(userRows);
  XLSX.utils.book_append_sheet(workbook, userWorksheet, 'สรุปยอดคีย์ตาม_User');

  const safeTitle = title.replace(/[/\\?%*:|"<>]/g, '_');
  const fileName = `${safeTitle}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(workbook, fileName);
}

/**
 * Export Receipts to CSV — supports both Express Accounting GLJRNL Import CSV and Full Receipt CSV
 */
export function exportReceiptsToCSV(ctx: ExportContext) {
  const {
    receipts,
    projectsMap,
    categoriesMap,
    title = 'receipt_report',
    mode = 'express_accounting',
    encoding,
  } = ctx;

  const { config, vouchers, mappingsMap } = resolveVouchersContext(ctx);
  const effectiveEncoding = encoding || config.encoding || 'TIS-620';
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (mode === 'express_accounting') {
    const csvBody = generateExpressImportText(vouchers, 'express_csv');
    downloadExpressFile(
      `Express_GLJRNL_${dateStamp}.csv`,
      csvBody,
      effectiveEncoding,
      'text/csv'
    );
    return;
  }

  const voucherByReceiptId = new Map<string, ExpressJournalVoucher>();
  vouchers.forEach((v) => voucherByReceiptId.set(v.receiptId, v));

  const headers = [
    'ลำดับ',
    'เลขที่ใบสำคัญ Express',
    'รหัสบัญชี Express',
    'ประเภทเอกสาร Express',
    'วันที่เอกสาร',
    'รหัสโครงการ',
    'ชื่อโครงการ / หน่วยงาน',
    'ชื่อลูกค้า หรือ หน่วยงาน (ผู้ซื้อในบิล)',
    'เลขผู้เสียภาษีผู้ซื้อ',
    'ที่อยู่ผู้ซื้อ / ลูกค้า (ในบิล)',
    'เลขที่ใบเสร็จ',
    'ชื่อร้านค้า / ผู้ขาย',
    'เลขประจำตัวผู้เสียภาษีผู้ขาย',
    'ที่อยู่ร้านค้า / ผู้ขาย (ในบิล)',
    'หมวดหมู่',
    'รายการสินค้า/บริการ',
    'จำนวนรายการย่อย',
    'ยอดก่อนภาษี',
    'ภาษี VAT',
    'หัก ณ ที่จ่าย',
    'ยอดสุทธิ',
    'ผู้บันทึก',
    'สถานะการอนุมัติ',
  ];

  const lines = receipts.map((r, idx) => {
    const project = projectsMap[r.projectId];
    const category = categoriesMap[r.categoryId];
    const mapping = mappingsMap[r.categoryId];
    const voucher = voucherByReceiptId.get(r.receiptId);

    const itemsSummary =
      r.items && r.items.length > 0
        ? r.items
            .map((it) => `${it.itemName}${it.quantity ? ` (${it.quantity} x ${it.unitPrice || 0})` : ''}`)
            .join('; ')
        : r.vendorName
        ? `ค่าใช้จ่ายตามใบเสร็จ (${r.vendorName})`
        : '-';

    const customerDisplay = r.customerName || project?.clientName || '';

    const values = [
      idx + 1,
      `"${voucher?.voucherNo || ''}"`,
      `"${mapping?.expressAccountCode || ''}"`,
      `"${mapping?.expressDocType || 'PV'}"`,
      r.documentDate,
      `"${project?.projectCode || ''}"`,
      `"${(project?.clientName || '').replace(/"/g, '""')}"`,
      `"${customerDisplay.replace(/"/g, '""')}"`,
      `"${(r.customerTaxId || '').replace(/"/g, '""')}"`,
      `"${(r.customerAddress || '').replace(/"/g, '""')}"`,
      `"${(r.receiptNumber || '').replace(/"/g, '""')}"`,
      `"${(r.vendorName || '').replace(/"/g, '""')}"`,
      `"${(r.vendorTaxId || '').replace(/"/g, '""')}"`,
      `"${(r.vendorAddress || '').replace(/"/g, '""')}"`,
      `"${category?.categoryName || ''}"`,
      `"${itemsSummary.replace(/"/g, '""')}"`,
      r.items?.length || 1,
      r.subtotal || 0,
      r.vatAmount || 0,
      r.withholdingTax || 0,
      r.grandTotal || 0,
      `"${r.uploadedByEmail || ''}"`,
      r.approvalStatus === 'approved' ? 'อนุมัติแล้ว' : 'รออนุมัติ',
    ];

    return values.join(',');
  });

  const csvContent = [headers.join(','), ...lines].join('\r\n');
  downloadExpressFile(`${title}_${dateStamp}.csv`, csvContent, 'UTF-8', 'text/csv');
}

/**
 * Export Express Accounting Batch .TXT (#GLJRNL + #ISVAT + #APMAS)
 */
export function exportExpressBatchTxt(ctx: ExportContext) {
  const { config, vouchers } = resolveVouchersContext(ctx);
  const effectiveEncoding = ctx.encoding || config.encoding || 'TIS-620';
  const dateStamp = new Date().toISOString().slice(0, 10);
  const content = generateExpressImportText(vouchers, 'gljrnl_txt');
  downloadExpressFile(
    `Express_GLJRNL_ISVAT_${dateStamp}.txt`,
    content,
    effectiveEncoding,
    'text/plain'
  );
}

/**
 * Export Express Purchase VAT Ledger CSV (ISVAT.DBF)
 */
export function exportExpressVatCSV(ctx: ExportContext) {
  const { config, vouchers } = resolveVouchersContext(ctx);
  const effectiveEncoding = ctx.encoding || config.encoding || 'TIS-620';
  const vatVouchers = vouchers.filter((v) => v.hasPurchaseVat);
  const headers = 'VATPRD,DOCDAT,DOCNUM,VOUCHER,DESCRIP,TAXID,AMT01,VAT01';
  const rows = vatVouchers.map((v) =>
    [
      v.docDate.replace(/-/g, '').slice(0, 6),
      v.docDate.replace(/-/g, ''),
      v.receiptNumber,
      v.voucherNo,
      v.vendorName,
      v.vendorTaxId,
      v.taxBase.toFixed(2),
      v.vatAmount.toFixed(2),
    ]
      .map((c) => `"${String(c).replace(/"/g, '""')}"`)
      .join(',')
  );
  const dateStamp = new Date().toISOString().slice(0, 10);
  downloadExpressFile(
    `Express_ISVAT_${dateStamp}.csv`,
    [headers, ...rows].join('\r\n'),
    effectiveEncoding,
    'text/csv'
  );
}

function truncateCanvasText(
  ctx2d: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  const str = String(text ?? '');
  if (ctx2d.measureText(str).width <= maxWidth) return str;
  let trimmed = str;
  while (trimmed.length > 1 && ctx2d.measureText(trimmed + '...').width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed + '...';
}

/**
 * Export Crisp Thai Express Accounting & Expense Report PDF
 * Uses high-DPI offscreen canvas rendering so Thai fonts, vowels, and tone marks render cleanly.
 */
export async function exportReceiptsToPDF(ctx: ExportContext) {
  const {
    receipts,
    title = 'UiAccBot รายงานสรุปบัญชีและใบสำคัญ Express',
  } = ctx;

  const { config, vouchers } = resolveVouchersContext(ctx);
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    autoTable(doc, {
      head: [['Voucher', 'Date', 'Vendor', 'Account', 'Dr.', 'Cr.']],
      body: vouchers.flatMap((v) =>
        v.lines.map((l) => [
          v.voucherNo,
          v.docDate,
          v.vendorName,
          l.accountCode,
          l.debit.toFixed(2),
          l.credit.toFixed(2),
        ])
      ),
    });
    doc.save(`UiAccBot_Express_${new Date().toISOString().slice(0, 10)}.pdf`);
    return;
  }

  try {
    if ('fonts' in document) {
      await document.fonts.ready;
    }
  } catch {
    // ignore
  }

  // Build flat printable rows from Express double-entry vouchers
  interface PdfRow {
    voucherNo: string;
    docDate: string;
    refDoc: string;
    vendor: string;
    taxId: string;
    accCode: string;
    accDesc: string;
    debit: string;
    credit: string;
    isFirstOfVoucher: boolean;
  }

  const pdfRows: PdfRow[] = [];
  vouchers.forEach((v) => {
    v.lines.forEach((l, idx) => {
      pdfRows.push({
        voucherNo: idx === 0 ? v.voucherNo : '',
        docDate: idx === 0 ? v.docDate : '',
        refDoc: idx === 0 ? v.receiptNumber : '',
        vendor: idx === 0 ? v.vendorName : '',
        taxId: idx === 0 ? v.vendorTaxId || '-' : '',
        accCode: l.accountCode,
        accDesc: `${l.accountName} · ${l.description}`,
        debit: l.debit > 0 ? formatCurrency(l.debit, false) : '-',
        credit: l.credit > 0 ? formatCurrency(l.credit, false) : '-',
        isFirstOfVoucher: idx === 0,
      });
    });
  });

  const totalDebit = vouchers.reduce((s, v) => s + v.totalDebit, 0);
  const totalCredit = vouchers.reduce((s, v) => s + v.totalCredit, 0);
  const totalVat = vouchers.reduce((s, v) => s + v.vatAmount, 0);
  const totalWht = vouchers.reduce((s, v) => s + v.whtAmount, 0);

  // A4 Landscape 1684 x 1190 px
  const W = 1684;
  const H = 1190;
  const marginX = 56;
  const tableWidth = W - marginX * 2;
  const rowH = 34;

  const colDefs = [
    { label: 'เลขที่ใบสำคัญ', width: 140, align: 'left' as const },
    { label: 'วันที่', width: 112, align: 'left' as const },
    { label: 'เลขที่เอกสาร', width: 145, align: 'left' as const },
    { label: 'ผู้ขาย / TAX ID', width: 255, align: 'left' as const },
    { label: 'รหัสบัญชี', width: 120, align: 'left' as const },
    { label: 'ชื่อบัญชี Express / คำอธิบายรายการ', width: 510, align: 'left' as const },
    { label: 'เดบิต (Dr.)', width: 145, align: 'right' as const },
    { label: 'เครดิต (Cr.)', width: 145, align: 'right' as const },
  ];

  // Paginate rows cleanly
  const firstPageRowsCap = 21;
  const nextPageRowsCap = 25;
  const pages: PdfRow[][] = [];
  if (pdfRows.length === 0) {
    pages.push([]);
  } else {
    let cursor = 0;
    pages.push(pdfRows.slice(cursor, cursor + firstPageRowsCap));
    cursor += firstPageRowsCap;
    while (cursor < pdfRows.length) {
      pages.push(pdfRows.slice(cursor, cursor + nextPageRowsCap));
      cursor += nextPageRowsCap;
    }
  }

  const totalPages = pages.length;

  pages.forEach((pageRows, pageIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext('2d');
    if (!c) return;

    // White page background
    c.fillStyle = '#FFFFFF';
    c.fillRect(0, 0, W, H);

    // Top Header Band
    c.fillStyle = '#0F172A';
    c.fillRect(0, 0, W, pageIdx === 0 ? 132 : 84);

    c.fillStyle = '#FFFFFF';
    c.font = 'bold 28px "Anuphan", "Google Sans", sans-serif';
    c.fillText('UiAccBot · รายงานบัญชีและใบสำคัญลงบัญชี Express (GLJRNL / ISVAT)', marginX, 46);

    c.fillStyle = '#94A3B8';
    c.font = '16px "Google Sans", "Anuphan", sans-serif';
    c.fillText(
      `${title}  |  Express: ${config.expressVersion} (${config.encoding})  |  พิมพ์เมื่อ ${new Date().toLocaleString('th-TH')}`,
      marginX,
      74
    );

    let y = pageIdx === 0 ? 156 : 108;

    // KPI Summary Strip on Page 1
    if (pageIdx === 0) {
      const kpis = [
        { label: 'จำนวนใบเสร็จ / ใบสำคัญ', value: `${receipts.length} ใบ / ${vouchers.length} Voucher` },
        { label: 'ยอดรวมเดบิต (Dr.)', value: formatCurrency(totalDebit) },
        { label: 'ยอดรวมเครดิต (Cr.)', value: formatCurrency(totalCredit) },
        { label: 'ภาษีซื้อ (ISVAT) / หัก ณ ที่จ่าย', value: `${formatCurrency(totalVat)} / ${formatCurrency(totalWht)}` },
      ];
      const boxGap = 16;
      const boxW = (tableWidth - boxGap * 3) / 4;
      kpis.forEach((k, idx) => {
        const bx = marginX + idx * (boxW + boxGap);
        c.fillStyle = '#F8FAFC';
        c.strokeStyle = '#E2E8F0';
        c.lineWidth = 1.5;
        c.fillRect(bx, y, boxW, 74);
        c.strokeRect(bx, y, boxW, 74);

        c.fillStyle = '#64748B';
        c.font = '15px "Google Sans", "Anuphan", sans-serif';
        c.fillText(k.label, bx + 16, y + 26);

        c.fillStyle = idx === 1 || idx === 2 ? '#0F766E' : '#0F172A';
        c.font = 'bold 21px "JetBrains Mono", "Anuphan", monospace';
        c.fillText(k.value, bx + 16, y + 56);
      });
      y += 98;
    }

    // Table Header
    c.fillStyle = '#0F766E';
    c.fillRect(marginX, y, tableWidth, 40);
    c.fillStyle = '#FFFFFF';
    c.font = 'bold 16px "Anuphan", "Google Sans", sans-serif';
    let cx = marginX;
    colDefs.forEach((col) => {
      if (col.align === 'right') {
        const wText = c.measureText(col.label).width;
        c.fillText(col.label, cx + col.width - 12 - wText, y + 26);
      } else {
        c.fillText(col.label, cx + 10, y + 26);
      }
      cx += col.width;
    });
    y += 40;

    // Table Rows
    if (pageRows.length === 0) {
      c.fillStyle = '#64748B';
      c.font = '18px "Google Sans", sans-serif';
      c.fillText('ไม่พบข้อมูลใบเสร็จในช่วงตัวกรองที่เลือก', marginX + 20, y + 48);
    } else {
      pageRows.forEach((r, rIdx) => {
        c.fillStyle = r.isFirstOfVoucher ? '#FFFFFF' : '#F8FAFC';
        c.fillRect(marginX, y, tableWidth, rowH);

        c.strokeStyle = r.isFirstOfVoucher && rIdx > 0 ? '#CBD5E1' : '#E2E8F0';
        c.lineWidth = r.isFirstOfVoucher && rIdx > 0 ? 1.5 : 1;
        c.beginPath();
        c.moveTo(marginX, y);
        c.lineTo(marginX + tableWidth, y);
        c.stroke();

        const cells = [
          r.voucherNo,
          r.docDate,
          r.refDoc,
          r.vendor ? `${r.vendor}${r.taxId && r.taxId !== '-' ? ` (${r.taxId})` : ''}` : '',
          r.accCode,
          r.accDesc,
          r.debit,
          r.credit,
        ];

        let cellX = marginX;
        colDefs.forEach((col, cIdx) => {
          const isNumericCol = cIdx === 0 || cIdx === 1 || cIdx === 4 || cIdx >= 6;
          c.fillStyle = cIdx === 0 || cIdx === 4 ? '#0F172A' : '#334155';
          c.font = isNumericCol
            ? `${cIdx >= 6 || cIdx === 0 ? 'bold ' : ''}14px "JetBrains Mono", "Anuphan", monospace`
            : '14px "Google Sans", "Anuphan", sans-serif';

          const fitted = truncateCanvasText(c, cells[cIdx], col.width - 18);
          if (col.align === 'right') {
            const tw = c.measureText(fitted).width;
            c.fillText(fitted, cellX + col.width - 12 - tw, y + 22);
          } else {
            c.fillText(fitted, cellX + 10, y + 22);
          }
          cellX += col.width;
        });

        y += rowH;
      });
    }

    // Grand Total Row on Final Page
    if (pageIdx === totalPages - 1) {
      c.fillStyle = '#ECFDF5';
      c.fillRect(marginX, y, tableWidth, 40);
      c.strokeStyle = '#0F766E';
      c.lineWidth = 2;
      c.strokeRect(marginX, y, tableWidth, 40);

      c.fillStyle = '#0F172A';
      c.font = 'bold 16px "Anuphan", "Google Sans", sans-serif';
      c.fillText(
        `รวมทั้งสิ้น ${vouchers.length} ใบสำคัญ (สมดุล Dr. = Cr.)`,
        marginX + 12,
        y + 26
      );

      const drStr = formatCurrency(totalDebit, false);
      const crStr = formatCurrency(totalCredit, false);
      c.fillStyle = '#0F766E';
      c.font = 'bold 16px "JetBrains Mono", monospace';
      const drX = marginX + colDefs.slice(0, 6).reduce((s, d) => s + d.width, 0);
      const crX = drX + colDefs[6].width;
      c.fillText(drStr, drX + colDefs[6].width - 12 - c.measureText(drStr).width, y + 26);
      c.fillText(crStr, crX + colDefs[7].width - 12 - c.measureText(crStr).width, y + 26);
    }

    // Footer
    c.fillStyle = '#94A3B8';
    c.font = '14px "Google Sans", "Anuphan", sans-serif';
    c.fillText(
      `UiAccBot Accounting Export · Format: Express ${config.expressVersion} (${config.encoding})`,
      marginX,
      H - 28
    );
    const pageLabel = `หน้า ${pageIdx + 1} / ${totalPages}`;
    c.fillText(pageLabel, W - marginX - c.measureText(pageLabel).width, H - 28);

    const imgData = canvas.toDataURL('image/png');
    if (pageIdx > 0) doc.addPage('a4', 'landscape');
    doc.addImage(imgData, 'PNG', 0, 0, 297, 210);
  });

  const safeTitle = title.replace(/[/\\?%*:|"<>]/g, '_').replace(/\s+/g, '_');
  doc.save(`${safeTitle}_${new Date().toISOString().slice(0, 10)}.pdf`);
}
