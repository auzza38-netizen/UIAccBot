import {
  ExpenseCategory,
  ExpressAccountMapping,
  ExpressDocType,
  ExpressIntegrationConfig,
  Project,
  Receipt,
} from '../types';

export interface ExpressCoaAccount {
  code: string;
  name: string;
  group: 'ASSET' | 'LIABILITY' | 'EXPENSE';
}

export const EXPRESS_STANDARD_COA: ExpressCoaAccount[] = [
  { code: '1111-01', name: 'เงินสดในมือ (Cash / Petty Cash)', group: 'ASSET' },
  { code: '1112-01', name: 'เงินฝากธนาคาร - ออมทรัพย์', group: 'ASSET' },
  { code: '1112-02', name: 'เงินฝากธนาคาร - กระแสรายวัน', group: 'ASSET' },
  { code: '1154-01', name: 'ภาษีซื้อ (Input VAT 7%)', group: 'ASSET' },
  { code: '1154-02', name: 'ภาษีซื้อยังไม่ถึงกำหนด', group: 'ASSET' },
  { code: '2111-01', name: 'เจ้าหนี้การค้าในประเทศ (AP)', group: 'LIABILITY' },
  { code: '2134-01', name: 'ภาษีเงินได้หัก ณ ที่จ่ายค้างจ่าย (ภ.ง.ด.3/53)', group: 'LIABILITY' },
  { code: '5120-01', name: 'ค่าน้ำมันเชื้อเพลิงและพาหนะ', group: 'EXPENSE' },
  { code: '5120-02', name: 'ค่าทางด่วนและที่จอดรถ', group: 'EXPENSE' },
  { code: '5120-03', name: 'ค่าตั๋วโดยสารและรถรับจ้าง', group: 'EXPENSE' },
  { code: '5120-00', name: 'ค่าเดินทางและยานพาหนะ (หมวดคุม)', group: 'EXPENSE' },
  { code: '5130-01', name: 'ค่าที่พักและโรงแรม', group: 'EXPENSE' },
  { code: '5130-02', name: 'ค่าอาหารและเครื่องดื่ม', group: 'EXPENSE' },
  { code: '5130-00', name: 'ค่าที่พักและเบี้ยเลี้ยง (หมวดคุม)', group: 'EXPENSE' },
  { code: '5210-01', name: 'ค่าวัสดุสิ้นเปลืองสำนักงาน', group: 'EXPENSE' },
  { code: '5210-02', name: 'ค่าอุปกรณ์ไอทีและเครื่องมือ', group: 'EXPENSE' },
  { code: '5210-00', name: 'ค่าวัสดุและอุปกรณ์สำนักงาน (หมวดคุม)', group: 'EXPENSE' },
  { code: '5220-01', name: 'ค่าบริการและจ้างทำของ', group: 'EXPENSE' },
  { code: '5220-02', name: 'ค่าที่ปรึกษาและวิชาชีพ', group: 'EXPENSE' },
  { code: '5220-00', name: 'ค่าบริการและจ้างเหมา (หมวดคุม)', group: 'EXPENSE' },
  { code: '5230-01', name: 'ค่าน้ำประปาและค่าไฟฟ้า', group: 'EXPENSE' },
  { code: '5230-02', name: 'ค่าโทรศัพท์และอินเทอร์เน็ต', group: 'EXPENSE' },
  { code: '5230-00', name: 'ค่าสาธารณูปโภคและการสื่อสาร (หมวดคุม)', group: 'EXPENSE' },
  { code: '5390-01', name: 'ค่าใช้จ่ายเบ็ดเตล็ด', group: 'EXPENSE' },
  { code: '5390-00', name: 'ค่าใช้จ่ายดำเนินงานอื่น ๆ (หมวดคุม)', group: 'EXPENSE' },
];

export const DEFAULT_EXPRESS_CONFIG: ExpressIntegrationConfig = {
  configId: 'default_express',
  expressVersion: 'Express_V1_5',
  dataDirectory: 'C:\\ExpressI\\DATA',
  companyCode: 'COMP01',
  localMcpBridgeUrl: 'http://127.0.0.1:3845/mcp',
  defaultVatAccountCode: '1154-01',
  defaultWhtAccountCode: '2134-01',
  defaultCashAccountCode: '1111-01',
  defaultBankAccountCode: '1112-01',
  defaultApAccountCode: '2111-01',
  encoding: 'TIS-620',
};

interface PresetCoaRule {
  expressAccountCode: string;
  expressAccountName: string;
  expressDocType: ExpressDocType;
  expressCreditAccountCode: string;
}

const CATEGORY_COA_PRESETS: Record<string, PresetCoaRule> = {
  'cat-main-transport': {
    expressAccountCode: '5120-00',
    expressAccountName: 'ค่าเดินทางและยานพาหนะ',
    expressDocType: 'PV',
    expressCreditAccountCode: '1111-01',
  },
  'cat-fuel': {
    expressAccountCode: '5120-01',
    expressAccountName: 'ค่าน้ำมันเชื้อเพลิงและพาหนะ',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-toll': {
    expressAccountCode: '5120-02',
    expressAccountName: 'ค่าทางด่วนและที่จอดรถ',
    expressDocType: 'PC',
    expressCreditAccountCode: '1111-01',
  },
  'cat-fare': {
    expressAccountCode: '5120-03',
    expressAccountName: 'ค่าตั๋วโดยสารและรถรับจ้าง',
    expressDocType: 'PC',
    expressCreditAccountCode: '1111-01',
  },
  'cat-main-stay': {
    expressAccountCode: '5130-00',
    expressAccountName: 'ค่าที่พักและเบี้ยเลี้ยง',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-hotel': {
    expressAccountCode: '5130-01',
    expressAccountName: 'ค่าที่พักและโรงแรม',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-food': {
    expressAccountCode: '5130-02',
    expressAccountName: 'ค่าอาหารและเครื่องดื่ม',
    expressDocType: 'PC',
    expressCreditAccountCode: '1111-01',
  },
  'cat-main-supplies': {
    expressAccountCode: '5210-00',
    expressAccountName: 'ค่าวัสดุและอุปกรณ์สำนักงาน',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-supplies': {
    expressAccountCode: '5210-01',
    expressAccountName: 'ค่าวัสดุสิ้นเปลืองสำนักงาน',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-hardware': {
    expressAccountCode: '5210-02',
    expressAccountName: 'ค่าอุปกรณ์ไอทีและเครื่องมือ',
    expressDocType: 'AP',
    expressCreditAccountCode: '2111-01',
  },
  'cat-main-service': {
    expressAccountCode: '5220-00',
    expressAccountName: 'ค่าบริการและจ้างเหมา',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-service': {
    expressAccountCode: '5220-01',
    expressAccountName: 'ค่าบริการและจ้างทำของ',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-consultant': {
    expressAccountCode: '5220-02',
    expressAccountName: 'ค่าที่ปรึกษาและวิชาชีพ',
    expressDocType: 'AP',
    expressCreditAccountCode: '2111-01',
  },
  'cat-main-utilities': {
    expressAccountCode: '5230-00',
    expressAccountName: 'ค่าสาธารณูปโภคและการสื่อสาร',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-utilities': {
    expressAccountCode: '5230-01',
    expressAccountName: 'ค่าน้ำประปาและค่าไฟฟ้า',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-telecom': {
    expressAccountCode: '5230-02',
    expressAccountName: 'ค่าโทรศัพท์และอินเทอร์เน็ต',
    expressDocType: 'PV',
    expressCreditAccountCode: '1112-01',
  },
  'cat-main-other': {
    expressAccountCode: '5390-00',
    expressAccountName: 'ค่าใช้จ่ายดำเนินงานอื่น ๆ',
    expressDocType: 'PV',
    expressCreditAccountCode: '1111-01',
  },
  'cat-other': {
    expressAccountCode: '5390-01',
    expressAccountName: 'ค่าใช้จ่ายเบ็ดเตล็ด',
    expressDocType: 'PC',
    expressCreditAccountCode: '1111-01',
  },
};

export function buildDefaultExpressMapping(
  category: ExpenseCategory,
  config: ExpressIntegrationConfig = DEFAULT_EXPRESS_CONFIG
): ExpressAccountMapping {
  const preset = CATEGORY_COA_PRESETS[category.categoryId];
  return {
    categoryId: category.categoryId,
    categoryName: category.categoryName,
    expressAccountCode: preset?.expressAccountCode || '5390-01',
    expressAccountName: preset?.expressAccountName || category.categoryName,
    expressVatAccountCode: config.defaultVatAccountCode || '1154-01',
    expressWhtAccountCode: config.defaultWhtAccountCode || '2134-01',
    expressCreditAccountCode:
      preset?.expressCreditAccountCode || config.defaultBankAccountCode || '1112-01',
    expressDocType: preset?.expressDocType || 'PV',
    expressDepartmentCode: '',
  };
}

export interface ExpressVoucherLine {
  seq: number;
  accountCode: string;
  accountName: string;
  description: string;
  debit: number;
  credit: number;
}

export interface ExpressJournalVoucher {
  receiptId: string;
  voucherNo: string;
  docType: ExpressDocType;
  docDate: string;
  departmentCode: string;
  projectCode: string;
  receiptNumber: string;
  vendorName: string;
  vendorTaxId: string;
  vendorAddress: string;
  hasPurchaseVat: boolean;
  taxBase: number;
  vatAmount: number;
  whtAmount: number;
  netPayable: number;
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
  lines: ExpressVoucherLine[];
}

export interface ExpressValidationIssue {
  voucherNo: string;
  receiptNumber: string;
  severity: 'error' | 'warning';
  message: string;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function resolveCreditByPaymentMethod(
  paymentMethod: string | undefined,
  mappingCreditCode: string,
  config: ExpressIntegrationConfig
): { code: string; name: string } {
  const pm = (paymentMethod || '').toLowerCase();
  let code = mappingCreditCode || config.defaultCashAccountCode || '1111-01';
  if (pm.includes('เชื่อ') || pm.includes('ยังไม่ชำระ') || pm.includes('เจ้าหนี้') || pm.includes('เครดิตเทอม')) {
    code = config.defaultApAccountCode || '2111-01';
  } else if (
    pm.includes('โอน') ||
    pm.includes('ธนาคาร') ||
    pm.includes('เช็ค') ||
    pm.includes('cheque') ||
    pm.includes('promptpay') ||
    pm.includes('บัตร')
  ) {
    code = config.defaultBankAccountCode || '1112-01';
  } else if (pm.includes('เงินสด')) {
    code = config.defaultCashAccountCode || '1111-01';
  }
  const matched = EXPRESS_STANDARD_COA.find((a) => a.code === code);
  return {
    code,
    name: matched?.name || (code.startsWith('2111') ? 'เจ้าหนี้การค้าในประเทศ' : 'เงินสด / เงินฝากธนาคาร'),
  };
}

export function buildExpressVouchers(
  receipts: Receipt[],
  mappingsMap: Record<string, ExpressAccountMapping>,
  projectsMap: Record<string, Project>,
  categoriesMap: Record<string, ExpenseCategory>,
  config: ExpressIntegrationConfig = DEFAULT_EXPRESS_CONFIG
): ExpressJournalVoucher[] {
  return receipts.map((r, index) => {
    const cat = categoriesMap[r.categoryId];
    const mapping =
      mappingsMap[r.categoryId] ||
      buildDefaultExpressMapping(
        cat || {
          categoryId: r.categoryId || 'cat-other',
          categoryName: 'ค่าใช้จ่ายเบ็ดเตล็ด',
          isActive: true,
          createdAt: '',
        },
        config
      );

    const project = r.projectId ? projectsMap[r.projectId] : undefined;
    const deptCode = (mapping.expressDepartmentCode || project?.projectCode || 'GEN').slice(0, 10);
    const docDate = (r.documentDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const yymm = docDate.replace(/-/g, '').slice(2, 6) || '2601';
    const docType: ExpressDocType = mapping.expressDocType || 'PV';
    const voucherNo = `${docType}${yymm}${String(index + 1).padStart(3, '0')}`;

    const vat = round2(Math.max(0, r.vatAmount || 0));
    const wht = round2(Math.max(0, r.withholdingTax || 0));
    const discount = round2(Math.max(0, r.discount || 0));
    const grandTotal = round2(Math.max(0, r.grandTotal || 0));
    let netExpense = round2(Math.max(0, (r.subtotal || 0) - discount));
    if (netExpense === 0 && grandTotal > 0) {
      netExpense = round2(Math.max(0, grandTotal - vat + wht));
    }

    const creditAcc = resolveCreditByPaymentMethod(
      r.paymentMethod,
      mapping.expressCreditAccountCode,
      config
    );
    const netPayable = round2(Math.max(0, netExpense + vat - wht));
    const docRef = (r.receiptNumber || `DOC-${index + 1}`).slice(0, 15);
    const vendorName = (r.vendorName || 'ผู้จำหน่ายทั่วไป').slice(0, 60);
    const vendorTaxId = (r.vendorTaxId || '').replace(/\D/g, '').slice(0, 13);

    const lines: ExpressVoucherLine[] = [
      {
        seq: 1,
        accountCode: mapping.expressAccountCode || '5390-01',
        accountName: mapping.expressAccountName || 'ค่าใช้จ่ายดำเนินงาน',
        description: `${vendorName} (${docRef})`.slice(0, 60),
        debit: netExpense,
        credit: 0,
      },
    ];

    if (vat > 0) {
      lines.push({
        seq: lines.length + 1,
        accountCode: mapping.expressVatAccountCode || config.defaultVatAccountCode || '1154-01',
        accountName: 'ภาษีซื้อ (Input VAT 7%)',
        description: `ภาษีซื้อ ${docRef} ${vendorName}`.slice(0, 60),
        debit: vat,
        credit: 0,
      });
    }

    if (wht > 0) {
      lines.push({
        seq: lines.length + 1,
        accountCode: mapping.expressWhtAccountCode || config.defaultWhtAccountCode || '2134-01',
        accountName: 'ภาษีหัก ณ ที่จ่ายค้างจ่าย',
        description: `หัก ณ ที่จ่าย ${docRef} ${vendorName}`.slice(0, 60),
        debit: 0,
        credit: wht,
      });
    }

    lines.push({
      seq: lines.length + 1,
      accountCode: creditAcc.code,
      accountName: creditAcc.name,
      description: `จ่ายชำระ ${vendorName} (${docRef})`.slice(0, 60),
      debit: 0,
      credit: netPayable,
    });

    const totalDebit = round2(lines.reduce((s, l) => s + l.debit, 0));
    const totalCredit = round2(lines.reduce((s, l) => s + l.credit, 0));

    return {
      receiptId: r.receiptId,
      voucherNo,
      docType,
      docDate,
      departmentCode: deptCode,
      projectCode: project?.projectCode || '-',
      receiptNumber: docRef,
      vendorName,
      vendorTaxId,
      vendorAddress: (r.vendorAddress || '').slice(0, 120),
      hasPurchaseVat: vat > 0,
      taxBase: netExpense,
      vatAmount: vat,
      whtAmount: wht,
      netPayable,
      totalDebit,
      totalCredit,
      isBalanced: Math.abs(totalDebit - totalCredit) <= 0.01,
      lines,
    };
  });
}

export function validateExpressVouchers(vouchers: ExpressJournalVoucher[]): ExpressValidationIssue[] {
  const issues: ExpressValidationIssue[] = [];
  for (const v of vouchers) {
    if (!v.isBalanced) {
      issues.push({
        voucherNo: v.voucherNo,
        receiptNumber: v.receiptNumber,
        severity: 'error',
        message: `ยอดเดบิต (${v.totalDebit.toFixed(2)}) ไม่เท่ากับเครดิต (${v.totalCredit.toFixed(2)})`,
      });
    }
    if (v.hasPurchaseVat && v.vendorTaxId.length !== 13) {
      issues.push({
        voucherNo: v.voucherNo,
        receiptNumber: v.receiptNumber,
        severity: 'warning',
        message: `มียอดภาษีซื้อ ${v.vatAmount.toFixed(2)} บาท แต่เลขผู้เสียภาษี (${v.vendorTaxId || 'ว่าง'}) ไม่ครบ 13 หลักสำหรับแฟ้ม ISVAT.DBF`,
      });
    }
    if (!v.docDate || !/^\d{4}-\d{2}-\d{2}$/.test(v.docDate)) {
      issues.push({
        voucherNo: v.voucherNo,
        receiptNumber: v.receiptNumber,
        severity: 'error',
        message: 'รูปแบบวันที่เอกสารไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)',
      });
    }
  }
  return issues;
}

export function generateExpressImportText(
  vouchers: ExpressJournalVoucher[],
  format: 'express_csv' | 'gljrnl_txt'
): string {
  if (format === 'express_csv') {
    const header = 'VOUCHER,VOUDAT,DOCTYP,SEQ,ACCNUM,ACCNAM,DEPCOD,DESCRIP,DEBIT,CREDIT,VENDOR,TAXID';
    const rows = [header];
    for (const v of vouchers) {
      for (const l of v.lines) {
        rows.push(
          [
            v.voucherNo,
            v.docDate,
            v.docType,
            String(l.seq),
            l.accountCode,
            l.accountName,
            v.departmentCode,
            l.description,
            l.debit.toFixed(2),
            l.credit.toFixed(2),
            v.vendorName,
            v.vendorTaxId,
          ]
            .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
            .join(',')
        );
      }
    }
    return rows.join('\r\n');
  }

  const lines: string[] = ['#GLJRNL'];
  for (const v of vouchers) {
    for (const l of v.lines) {
      lines.push(
        [
          v.voucherNo,
          v.docDate.replace(/-/g, ''),
          v.departmentCode,
          l.accountCode,
          l.description.replace(/\t/g, ' '),
          l.debit.toFixed(2),
          l.credit.toFixed(2),
        ].join('\t')
      );
    }
  }

  const vatVouchers = vouchers.filter((v) => v.hasPurchaseVat);
  if (vatVouchers.length > 0) {
    lines.push('#ISVAT');
    for (const v of vatVouchers) {
      lines.push(
        [
          v.docDate.replace(/-/g, '').slice(0, 6),
          v.docDate.replace(/-/g, ''),
          v.receiptNumber,
          v.vendorName.replace(/\t/g, ' '),
          v.vendorTaxId,
          v.taxBase.toFixed(2),
          v.vatAmount.toFixed(2),
        ].join('\t')
      );
    }
  }

  const uniqueVendors = new Map<string, ExpressJournalVoucher>();
  for (const v of vouchers) {
    const key = v.vendorTaxId || v.vendorName;
    if (!uniqueVendors.has(key)) uniqueVendors.set(key, v);
  }
  if (uniqueVendors.size > 0) {
    lines.push('#APMAS');
    let supIdx = 1;
    for (const v of uniqueVendors.values()) {
      lines.push(
        [
          `SUP${String(supIdx).padStart(4, '0')}`,
          v.vendorName.replace(/\t/g, ' '),
          v.vendorTaxId,
          v.vendorAddress.replace(/[\r\n\t]+/g, ' '),
        ].join('\t')
      );
      supIdx++;
    }
  }

  return lines.join('\r\n');
}

/**
 * Pure TypeScript Unicode -> Windows-874 / TIS-620 byte encoder
 * for compatibility with legacy Express Accounting V1.0 / V1.5 DBF & TXT import.
 */
export function encodeTis620Bytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0x7f) {
      bytes.push(code);
    } else if (code >= 0x0e01 && code <= 0x0e5b) {
      bytes.push(code - 0x0e00 + 0xa0);
    } else if (code === 0x20ac) {
      bytes.push(0x80);
    } else {
      bytes.push(0x3f); // '?' fallback for unrepresentable characters
    }
  }
  return new Uint8Array(bytes);
}

export function downloadExpressFile(
  filename: string,
  content: string,
  encoding: 'TIS-620' | 'UTF-8',
  mimeType = 'text/plain'
) {
  let blob: Blob;
  if (encoding === 'TIS-620') {
    const rawBytes = encodeTis620Bytes(content);
    const bufferCopy = new ArrayBuffer(rawBytes.byteLength);
    new Uint8Array(bufferCopy).set(rawBytes);
    blob = new Blob([bufferCopy], { type: `${mimeType};charset=tis-620` });
  } else {
    blob = new Blob(['\uFEFF' + content], { type: `${mimeType};charset=utf-8` });
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function generateMcpClientConfig(
  cloudMcpUrl: string,
  config: ExpressIntegrationConfig
): string {
  const payload = {
    mcpServers: {
      'uiaccbot-cloud-accounting': {
        transport: 'streamable-http',
        url: cloudMcpUrl,
        headers: {
          Authorization: 'Bearer <YOUR_MCP_API_TOKEN_FROM_ENV>',
        },
      },
      'express-accounting-local-dbf': {
        command: 'node',
        args: ['C:\\ExpressMCP\\express-mcp-bridge.mjs', '--stdio'],
        env: {
          EXPRESS_DATA_DIR: config.dataDirectory || 'C:\\ExpressI\\DATA',
        },
      },
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function generateExpressMcpBridgeScript(config: ExpressIntegrationConfig): string {
  const safeDefaultDir = (config.dataDirectory || 'C:\\ExpressI\\DATA').replace(/\\/g, '\\\\');
  return `#!/usr/bin/env node
/**
 * UiAccBot <-> Express Accounting Local MCP Bridge (Zero Dependencies, Node >= 18)
 * -------------------------------------------------------------------------------
 * Runs locally on the Windows PC or LAN server where Express .DBF files live.
 * Supports:
 *   1) stdio transport for Claude Desktop / Cursor:
 *      node express-mcp-bridge.mjs --stdio
 *   2) Local HTTP MCP JSON-RPC 2.0 server (127.0.0.1:3845/mcp):
 *      set EXPRESS_DATA_DIR=${config.dataDirectory || 'C:\\ExpressI\\DATA'}
 *      set BRIDGE_TOKEN=change-me-local-secret
 *      node express-mcp-bridge.mjs
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';

const EXPRESS_DATA_DIR = path.resolve(process.env.EXPRESS_DATA_DIR || '${safeDefaultDir}');
const BRIDGE_PORT = Number(process.env.BRIDGE_PORT || 3845);
const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_TOKEN = (process.env.BRIDGE_TOKEN || '').trim();

function decodeTis620(buf) {
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b === 0x00) break;
    if (b <= 0x7f) {
      out += String.fromCharCode(b);
    } else if (b >= 0xa1 && b <= 0xfb) {
      out += String.fromCharCode(b - 0xa0 + 0x0e00);
    } else {
      out += ' ';
    }
  }
  return out.trim();
}

function encodeTis620(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c <= 0x7f) bytes.push(c);
    else if (c >= 0x0e01 && c <= 0x0e5b) bytes.push(c - 0x0e00 + 0xa0);
    else bytes.push(0x3f);
  }
  return Buffer.from(bytes);
}

function resolveConfinedPath(relativeTarget) {
  const cleanName = String(relativeTarget || '').trim();
  if (!cleanName || cleanName.includes('..') || path.isAbsolute(cleanName)) {
    throw new Error('Invalid file name: path traversal or absolute path is not allowed');
  }
  const resolved = path.resolve(EXPRESS_DATA_DIR, cleanName);
  const baseWithSep = EXPRESS_DATA_DIR.endsWith(path.sep)
    ? EXPRESS_DATA_DIR
    : EXPRESS_DATA_DIR + path.sep;
  if (!resolved.startsWith(baseWithSep)) {
    throw new Error('Access denied outside EXPRESS_DATA_DIR');
  }
  return resolved;
}

function parseDbfBuffer(buf, maxRows = 50) {
  if (buf.length < 32) throw new Error('Invalid DBF header');
  const recordCount = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recordLen = buf.readUInt16LE(10);

  const fields = [];
  let offset = 32;
  while (offset + 32 <= headerLen && buf[offset] !== 0x0d) {
    const name = buf.subarray(offset, offset + 11).toString('ascii').replace(/\\0.*$/, '').trim();
    const type = String.fromCharCode(buf[offset + 11]);
    const length = buf[offset + 16];
    const decimals = buf[offset + 17];
    if (name && length > 0) {
      fields.push({ name, type, length, decimals });
    }
    offset += 32;
  }

  const rows = [];
  const limit = Math.min(recordCount, Math.max(1, Math.min(200, maxRows)));
  let cursor = headerLen;
  for (let r = 0; r < limit && cursor + recordLen <= buf.length; r++) {
    const deletedFlag = buf[cursor];
    let fieldCursor = cursor + 1;
    const row = {};
    for (const f of fields) {
      const slice = buf.subarray(fieldCursor, fieldCursor + f.length);
      const valStr = decodeTis620(slice);
      if (f.type === 'N' || f.type === 'F') {
        row[f.name] = valStr === '' ? 0 : Number(valStr);
      } else {
        row[f.name] = valStr;
      }
      fieldCursor += f.length;
    }
    if (deletedFlag !== 0x2a) {
      rows.push(row);
    }
    cursor += recordLen;
  }

  return { recordCount, headerLen, recordLen, fields, rows };
}

const LOCAL_TOOLS = [
  {
    name: 'express_local_list_dbf_tables',
    description: 'แสดงรายชื่อไฟล์ .DBF ทั้งหมดในโฟลเดอร์โปรแกรมบัญชี Express (EXPRESS_DATA_DIR)',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'express_local_read_dbf',
    description: 'อ่านโครงสร้างและข้อมูลจากไฟล์ .DBF ของ Express (เช่น GLACC.DBF, APMAS.DBF, ISVAT.DBF, GLJRNL.DBF)',
    inputSchema: {
      type: 'object',
      required: ['fileName'],
      properties: {
        fileName: { type: 'string', description: 'ชื่อไฟล์ .DBF เช่น GLACC.DBF' },
        limit: { type: 'number', description: 'จำนวนแถวสูงสุด (1-200)' },
      },
    },
  },
  {
    name: 'express_local_write_import_batch',
    description: 'บันทึกไฟล์ชุดนำเข้าลงโฟลเดอร์ UIACCBOT_IMPORT ภายใน EXPRESS_DATA_DIR (ไม่เขียนทับ DBF จริงโดยตรง)',
    inputSchema: {
      type: 'object',
      required: ['fileName', 'content'],
      properties: {
        fileName: { type: 'string', description: 'ชื่อไฟล์ .TXT หรือ .CSV' },
        content: { type: 'string', description: 'ข้อมูลชุดนำเข้า Express' },
        encoding: { type: 'string', enum: ['TIS-620', 'UTF-8'] },
      },
    },
  },
];

function executeLocalTool(name, args = {}) {
  switch (name) {
    case 'express_local_list_dbf_tables': {
      if (!fs.existsSync(EXPRESS_DATA_DIR)) {
        throw new Error('ไม่พบโฟลเดอร์ EXPRESS_DATA_DIR: ' + EXPRESS_DATA_DIR);
      }
      const entries = fs.readdirSync(EXPRESS_DATA_DIR, { withFileTypes: true });
      const dbfFiles = entries
        .filter((e) => e.isFile() && /\\.dbf$/i.test(e.name))
        .map((e) => {
          const stat = fs.statSync(path.join(EXPRESS_DATA_DIR, e.name));
          return { fileName: e.name, sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString() };
        })
        .sort((a, b) => a.fileName.localeCompare(b.fileName));
      return { dataDirectory: EXPRESS_DATA_DIR, count: dbfFiles.length, files: dbfFiles };
    }

    case 'express_local_read_dbf': {
      const fileName = String(args.fileName || '');
      if (!/^[a-zA-Z0-9_\\-]+\\.dbf$/i.test(fileName)) {
        throw new Error('รองรับเฉพาะชื่อไฟล์ .DBF ในระดับโฟลเดอร์หลักเท่านั้น');
      }
      const fullPath = resolveConfinedPath(fileName);
      const buf = fs.readFileSync(fullPath);
      const limit = Number(args.limit || 50);
      return { fileName, ...parseDbfBuffer(buf, limit) };
    }

    case 'express_local_write_import_batch': {
      const fileName = String(args.fileName || '');
      if (!/^[a-zA-Z0-9_\\-]+\\.(txt|csv)$/i.test(fileName)) {
        throw new Error('ชื่อไฟล์ต้องลงท้ายด้วย .txt หรือ .csv และไม่มีอักขระพิเศษ');
      }
      const importDir = path.join(EXPRESS_DATA_DIR, 'UIACCBOT_IMPORT');
      fs.mkdirSync(importDir, { recursive: true });
      const targetPath = resolveConfinedPath(path.join('UIACCBOT_IMPORT', fileName));
      const content = String(args.content || '');
      const encoding = args.encoding === 'UTF-8' ? 'UTF-8' : 'TIS-620';
      const payload = encoding === 'TIS-620' ? encodeTis620(content) : Buffer.from('\\uFEFF' + content, 'utf-8');
      fs.writeFileSync(targetPath, payload);
      return { savedPath: targetPath, bytes: payload.length, encoding };
    }

    default:
      throw new Error('Unknown local tool: ' + name);
  }
}

function handleJsonRpc(msg) {
  const id = msg?.id ?? null;
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid JSON-RPC 2.0' } };
  }
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
  try {
    switch (msg.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'express-accounting-local-bridge', version: '1.0.0' },
          },
        };
      case 'notifications/initialized':
        return null;
      case 'ping':
        return { jsonrpc: '2.0', id, result: { ok: true, dataDirectory: EXPRESS_DATA_DIR } };
      case 'tools/list':
        return { jsonrpc: '2.0', id, result: { tools: LOCAL_TOOLS } };
      case 'tools/call': {
        const resultData = executeLocalTool(String(params.name || ''), params.arguments || {});
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(resultData, null, 2) }],
            structuredContent: resultData,
            isError: false,
          },
        };
      }
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } };
    }
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err?.message || 'Bridge error' },
    };
  }
}

if (process.argv.includes('--stdio')) {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (line) => {
    if (!line.trim()) return;
    try {
      const reqObj = JSON.parse(line);
      const resObj = handleJsonRpc(reqObj);
      if (resObj) process.stdout.write(JSON.stringify(resObj) + '\\n');
    } catch {
      process.stdout.write(
        JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\\n'
      );
    }
  });
} else {
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (BRIDGE_TOKEN) {
      const auth = String(req.headers.authorization || '');
      if (auth !== 'Bearer ' + BRIDGE_TOKEN) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid BRIDGE_TOKEN' }));
        return;
      }
    }
    if (req.url === '/mcp' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ name: 'express-accounting-local-bridge', dataDirectory: EXPRESS_DATA_DIR }));
      return;
    }
    if (req.url === '/mcp' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 2_000_000) req.destroy();
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body);
          const out = handleJsonRpc(parsed);
          res.writeHead(out ? 200 : 204, { 'Content-Type': 'application/json' });
          if (out) res.end(JSON.stringify(out));
          else res.end();
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON' } }));
        }
      });
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(BRIDGE_PORT, BRIDGE_HOST, () => {
    console.log(\`Express MCP Local Bridge listening at http://\${BRIDGE_HOST}:\${BRIDGE_PORT}/mcp\`);
    console.log(\`Confined EXPRESS_DATA_DIR: \${EXPRESS_DATA_DIR}\`);
  });
}
`;
}

export function isValidHttpEndpointUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function callMcpServer<T = unknown>(
  endpointUrl: string,
  method: string,
  params: Record<string, unknown> = {},
  bearerToken?: string
): Promise<T> {
  if (!endpointUrl.startsWith('/') && !isValidHttpEndpointUrl(endpointUrl)) {
    throw new Error('URL ของ MCP Server ต้องขึ้นต้นด้วย http://, https:// หรือ / เท่านั้น');
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (bearerToken) {
    headers['Authorization'] = `Bearer ${bearerToken}`;
  }

  let response: globalThis.Response;
  try {
    response = await fetch(endpointUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params,
      }),
    });
  } catch (err: any) {
    const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
    const isInIframe = typeof window !== 'undefined' && window.self !== window.top;
    const isLocalHttp = /^http:\/\/(127\.0\.0\.1|localhost)/i.test(endpointUrl);

    if (isLocalHttp) {
      const reasons = [
        '1) ยังไม่ได้ดาวน์โหลดและรันไฟล์ express-mcp-bridge.mjs บนเครื่อง Windows (node express-mcp-bridge.mjs)',
      ];
      if (isHttpsPage && isInIframe) {
        reasons.push(
          '2) หน้าเว็บกำลังทำงานบน HTTPS ภายใน iframe ซึ่งเบราว์เซอร์บล็อกการเรียก http://127.0.0.1 โดยอัตโนมัติ (แนะนำให้เปิดแอปในแท็บใหม่ หรือใช้ Cloudflare Tunnel/ngrok เป็น URL https:// หรือกด "ส่งออก Express .TXT (TIS-620)" แทน)'
        );
      } else if (isHttpsPage) {
        reasons.push(
          '2) เบราว์เซอร์บล็อกการเรียกจาก HTTPS ไปยัง HTTP localhost (Private Network Access) กรุณาอนุญาต Local Network Access ในเบราว์เซอร์ หรือดาวน์โหลดไฟล์ .TXT (TIS-620) นำเข้าโปรแกรม Express โดยตรง'
        );
      }
      throw new Error(`เชื่อมต่อ ${endpointUrl} ไม่ได้ — ${reasons.join(' | ')}`);
    }
    throw new Error(err?.message || 'ไม่สามารถเชื่อมต่อ MCP Server ได้');
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const errMsg =
      data?.error?.message || data?.error || `MCP Server ตอบกลับสถานะ HTTP ${response.status}`;
    throw new Error(String(errMsg));
  }
  if (data?.error) {
    throw new Error(data.error.message || 'MCP JSON-RPC error');
  }
  return data?.result as T;
}
