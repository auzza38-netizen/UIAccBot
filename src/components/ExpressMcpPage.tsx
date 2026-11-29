import React, { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { auth } from '../firebase';
import {
  ExpressAccountMapping,
  ExpressDocType,
  ExpressIntegrationConfig,
} from '../types';
import {
  DEFAULT_EXPRESS_CONFIG,
  EXPRESS_STANDARD_COA,
  buildDefaultExpressMapping,
  buildExpressVouchers,
  callMcpServer,
  downloadExpressFile,
  generateExpressImportText,
  generateExpressMcpBridgeScript,
  generateMcpClientConfig,
  isValidHttpEndpointUrl,
  validateExpressVouchers,
} from '../utils/expressAccounting';
import { formatCurrency } from '../utils/formatters';
import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Play,
  PlugZap,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Terminal,
} from 'lucide-react';

type ExpressTabId = 'vouchers' | 'coa' | 'bridge' | 'runner';

export const ExpressMcpPage: React.FC = () => {
  const { isAdmin } = useAuth();
  const {
    receipts,
    categories,
    projects,
    projectsMap,
    categoriesMap,
    expressMappingsMap,
    expressConfig,
    saveAllExpressMappings,
    saveExpressConfig,
  } = useData();

  const [subTab, setSubTab] = useState<ExpressTabId>('vouchers');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Voucher Filter State
  const [receiptScope, setReceiptScope] = useState<'approved' | 'all'>('approved');
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');

  // Local Editable Copy of Express Integration Config
  const [cfgDraft, setCfgDraft] = useState<ExpressIntegrationConfig>(
    expressConfig || DEFAULT_EXPRESS_CONFIG
  );
  useEffect(() => {
    if (expressConfig) {
      setCfgDraft(expressConfig);
    }
  }, [expressConfig]);

  // Local Editable Copy of Chart of Accounts Mapping
  const resolvedMappings = useMemo(() => {
    const out: Record<string, ExpressAccountMapping> = {};
    categories.forEach((cat) => {
      out[cat.categoryId] =
        expressMappingsMap[cat.categoryId] || buildDefaultExpressMapping(cat, cfgDraft);
    });
    return out;
  }, [categories, expressMappingsMap, cfgDraft]);

  const [mappingDrafts, setMappingDrafts] = useState<Record<string, ExpressAccountMapping>>({});
  useEffect(() => {
    setMappingDrafts(resolvedMappings);
  }, [resolvedMappings]);

  // Cloud MCP & Local Bridge Test State
  const [localBridgeToken, setLocalBridgeToken] = useState<string>('');
  const [cloudPingStatus, setCloudPingStatus] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
  }>({ loading: false });
  const [localBridgeStatus, setLocalBridgeStatus] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
    dbfCount?: number;
  }>({ loading: false });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sendingToBridge, setSendingToBridge] = useState<boolean>(false);

  // Live MCP Tool Runner State
  const [runnerTarget, setRunnerTarget] = useState<'cloud' | 'local'>('cloud');
  const [selectedTool, setSelectedTool] = useState<string>('express_build_journal_vouchers');
  const [dbfFileNameArg, setDbfFileNameArg] = useState<string>('GLACC.DBF');
  const [runnerOutput, setRunnerOutput] = useState<string>('');
  const [runnerLoading, setRunnerLoading] = useState<boolean>(false);

  const cloudMcpUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/mcp` : '/api/mcp';

  const filteredReceipts = useMemo(() => {
    return receipts.filter((r) => {
      if (receiptScope === 'approved' && r.approvalStatus !== 'approved') return false;
      if (selectedProjectId !== 'all' && r.projectId !== selectedProjectId) return false;
      return true;
    });
  }, [receipts, receiptScope, selectedProjectId]);

  const vouchers = useMemo(
    () =>
      buildExpressVouchers(
        filteredReceipts,
        mappingDrafts,
        projectsMap,
        categoriesMap,
        cfgDraft
      ),
    [filteredReceipts, mappingDrafts, projectsMap, categoriesMap, cfgDraft]
  );

  const validationIssues = useMemo(() => validateExpressVouchers(vouchers), [vouchers]);

  const voucherSummary = useMemo(() => {
    const totalDebit = vouchers.reduce((s, v) => s + v.totalDebit, 0);
    const totalVat = vouchers.reduce((s, v) => s + v.vatAmount, 0);
    const vatCount = vouchers.filter((v) => v.hasPurchaseVat).length;
    const balancedCount = vouchers.filter((v) => v.isBalanced).length;
    return { totalDebit, totalVat, vatCount, balancedCount };
  }, [vouchers]);

  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const updateMappingField = (
    categoryId: string,
    patch: Partial<ExpressAccountMapping>
  ) => {
    setMappingDrafts((prev) => {
      const current = prev[categoryId];
      if (!current) return prev;
      return {
        ...prev,
        [categoryId]: { ...current, ...patch },
      };
    });
  };

  const handleResetMappingsToDefault = () => {
    const resetMap: Record<string, ExpressAccountMapping> = {};
    categories.forEach((cat) => {
      resetMap[cat.categoryId] = buildDefaultExpressMapping(cat, cfgDraft);
    });
    setMappingDrafts(resetMap);
    setNotice({
      type: 'success',
      text: 'รีเซ็ตตารางผังบัญชีเป็นค่ามาตรฐาน Express เรียบร้อย (กรุณากดบันทึกเข้า Firebase เพื่อยืนยัน)',
    });
  };

  const handleSaveAllMappings = async () => {
    setNotice(null);
    try {
      const list = Object.values(mappingDrafts);
      await saveAllExpressMappings(list);
      setNotice({
        type: 'success',
        text: `บันทึกการจับคู่ผังบัญชี Express จำนวน ${list.length} หมวดหมู่เข้า Firebase เรียบร้อยแล้ว`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'ไม่สามารถบันทึกผังบัญชี Express ได้',
      });
    }
  };

  const handleSaveExpressConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (
      cfgDraft.localMcpBridgeUrl &&
      !isValidHttpEndpointUrl(cfgDraft.localMcpBridgeUrl.trim())
    ) {
      setNotice({
        type: 'error',
        text: 'Local Bridge URL ต้องขึ้นต้นด้วย http:// หรือ https:// เท่านั้น',
      });
      return;
    }
    try {
      await saveExpressConfig({
        ...cfgDraft,
        configId: cfgDraft.configId || 'default_express',
        dataDirectory: cfgDraft.dataDirectory.trim() || 'C:\\ExpressI\\DATA',
        localMcpBridgeUrl:
          cfgDraft.localMcpBridgeUrl.trim() || 'http://127.0.0.1:3845/mcp',
      });
      setNotice({
        type: 'success',
        text: 'บันทึกการตั้งค่า Express Accounting และ MCP Bridge ลง Firebase เรียบร้อยแล้ว',
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text: err?.message || 'ไม่สามารถบันทึกการตั้งค่าได้',
      });
    }
  };

  const handlePingCloudMcp = async () => {
    setCloudPingStatus({ loading: true });
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) {
        throw new Error('ไม่พบ Firebase ID Token ของผู้ใช้ปัจจุบัน');
      }
      const pingRes = await callMcpServer<{ server?: string; authMode?: string }>(
        '/api/mcp',
        'ping',
        {},
        idToken
      );
      const toolsRes = await callMcpServer<{ tools?: Array<{ name: string }> }>(
        '/api/mcp',
        'tools/list',
        {},
        idToken
      );
      setCloudPingStatus({
        loading: false,
        ok: true,
        message: `เชื่อมต่อสำเร็จ (${pingRes.server || 'uiaccbot-express-mcp'}) · พบ ${
          toolsRes.tools?.length || 0
        } MCP Tools พร้อมใช้งาน`,
      });
    } catch (err: any) {
      setCloudPingStatus({
        loading: false,
        ok: false,
        message: err?.message || 'เชื่อมต่อ Cloud MCP ไม่สำเร็จ',
      });
    }
  };

  const handleTestLocalBridge = async () => {
    setLocalBridgeStatus({ loading: true });
    try {
      const url = cfgDraft.localMcpBridgeUrl.trim();
      if (!isValidHttpEndpointUrl(url)) {
        throw new Error('URL ของ Local Express Bridge ไม่ถูกต้อง');
      }
      await callMcpServer(url, 'ping', {}, localBridgeToken.trim() || undefined);
      const dbfResult = await callMcpServer<{
        structuredContent?: { count?: number; dataDirectory?: string };
      }>(
        url,
        'tools/call',
        { name: 'express_local_list_dbf_tables', arguments: {} },
        localBridgeToken.trim() || undefined
      );
      const dbfCount = dbfResult?.structuredContent?.count ?? 0;
      const dir = dbfResult?.structuredContent?.dataDirectory || cfgDraft.dataDirectory;
      setLocalBridgeStatus({
        loading: false,
        ok: true,
        dbfCount,
        message: `เชื่อมต่อ Express Bridge สำเร็จ · พบไฟล์ .DBF จำนวน ${dbfCount} ตารางใน ${dir}`,
      });
    } catch (err: any) {
      setLocalBridgeStatus({
        loading: false,
        ok: false,
        message:
          (err?.message || 'เชื่อมต่อไม่ได้') +
          ' (กรุณารัน node express-mcp-bridge.mjs บนเครื่องที่มีโปรแกรม Express)',
      });
    }
  };

  const handleSendImportBatchToLocalBridge = async () => {
    if (vouchers.length === 0) return;
    setSendingToBridge(true);
    setNotice(null);
    try {
      const url = cfgDraft.localMcpBridgeUrl.trim();
      if (!isValidHttpEndpointUrl(url)) {
        throw new Error('URL ของ Local Express Bridge ไม่ถูกต้อง');
      }
      const content = generateExpressImportText(vouchers, 'gljrnl_txt');
      const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const fileName = `UIACCBOT_GLJRNL_${stamp}.txt`;
      const result = await callMcpServer<{
        structuredContent?: { savedPath?: string; encoding?: string };
      }>(
        url,
        'tools/call',
        {
          name: 'express_local_write_import_batch',
          arguments: {
            fileName,
            content,
            encoding: cfgDraft.encoding,
          },
        },
        localBridgeToken.trim() || undefined
      );
      const savedPath = result?.structuredContent?.savedPath || fileName;
      setNotice({
        type: 'success',
        text: `ส่งชุดใบสำคัญ ${vouchers.length} รายการไปบันทึกที่เครื่อง Express แล้ว: ${savedPath}`,
      });
    } catch (err: any) {
      setNotice({
        type: 'error',
        text:
          'ส่งไปยัง Local Express Bridge ไม่สำเร็จ: ' +
          (err?.message || 'ตรวจสอบว่าเปิด express-mcp-bridge.mjs แล้ว'),
      });
    } finally {
      setSendingToBridge(false);
    }
  };

  const handleRunMcpTool = async () => {
    setRunnerLoading(true);
    setRunnerOutput('');
    try {
      const receiptSample = filteredReceipts.slice(0, 20).map((r) => ({
        receiptId: r.receiptId,
        receiptNumber: r.receiptNumber,
        documentDate: r.documentDate,
        documentType: r.documentType,
        vendorName: r.vendorName,
        vendorTaxId: r.vendorTaxId,
        categoryId: r.categoryId,
        projectCode: r.projectId ? projectsMap[r.projectId]?.projectCode || '' : '',
        subtotal: r.subtotal,
        vatAmount: r.vatAmount,
        withholdingTax: r.withholdingTax,
        discount: r.discount,
        grandTotal: r.grandTotal,
        paymentMethod: r.paymentMethod,
      }));
      const mappingSample = Object.values(mappingDrafts);

      if (runnerTarget === 'cloud') {
        const idToken = await auth.currentUser?.getIdToken();
        if (!idToken) throw new Error('กรุณาเข้าสู่ระบบก่อนเรียก Cloud MCP');

        let res: unknown;
        if (selectedTool === 'tools/list') {
          res = await callMcpServer('/api/mcp', 'tools/list', {}, idToken);
        } else if (selectedTool === 'resources/read:dbf') {
          res = await callMcpServer(
            '/api/mcp',
            'resources/read',
            { uri: 'express://schema/dbf-tables' },
            idToken
          );
        } else {
          const toolArgs: Record<string, unknown> =
            selectedTool === 'express_get_chart_of_accounts'
              ? { groupFilter: 'ALL' }
              : selectedTool === 'express_generate_mcp_bridge_package'
              ? {
                  expressDataDir: cfgDraft.dataDirectory,
                  cloudEndpointUrl: cloudMcpUrl,
                }
              : selectedTool === 'express_generate_import_text'
              ? {
                  receipts: receiptSample,
                  mappings: mappingSample,
                  format: 'gljrnl_txt',
                }
              : {
                  receipts: receiptSample,
                  mappings: mappingSample,
                };

          res = await callMcpServer(
            '/api/mcp',
            'tools/call',
            { name: selectedTool, arguments: toolArgs },
            idToken
          );
        }
        setRunnerOutput(JSON.stringify(res, null, 2));
      } else {
        const url = cfgDraft.localMcpBridgeUrl.trim();
        const token = localBridgeToken.trim() || undefined;
        let res: unknown;
        if (selectedTool === 'express_local_read_dbf') {
          res = await callMcpServer(
            url,
            'tools/call',
            {
              name: 'express_local_read_dbf',
              arguments: { fileName: dbfFileNameArg.trim() || 'GLACC.DBF', limit: 25 },
            },
            token
          );
        } else {
          res = await callMcpServer(
            url,
            'tools/call',
            { name: 'express_local_list_dbf_tables', arguments: {} },
            token
          );
        }
        setRunnerOutput(JSON.stringify(res, null, 2));
      }
    } catch (err: any) {
      setRunnerOutput(JSON.stringify({ error: err?.message || String(err) }, null, 2));
    } finally {
      setRunnerLoading(false);
    }
  };

  const mcpClientJson = useMemo(
    () => generateMcpClientConfig(cloudMcpUrl, cfgDraft),
    [cloudMcpUrl, cfgDraft]
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            เชื่อมต่อ MCP และโปรแกรมบัญชี Express
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-1">
            จับคู่ผังบัญชี Express (GLACC) แปลงใบเสร็จเป็นคู่บัญชี Dr./Cr. ตรวจสอบภาษีซื้อ (ISVAT.DBF)
            และเชื่อมต่อผ่าน Model Context Protocol (MCP)
          </p>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
          {[
            { id: 'vouchers' as const, label: 'แปลงคู่บัญชี & ส่งออก', icon: FileSpreadsheet },
            { id: 'coa' as const, label: 'ผังบัญชี Express', icon: BookOpenCheck },
            { id: 'bridge' as const, label: 'เชื่อมต่อ MCP & Bridge', icon: PlugZap },
            { id: 'runner' as const, label: 'ทดสอบ MCP Tools', icon: Terminal },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F766E] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2.5 ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span className="break-all">{notice.text}</span>
        </div>
      )}

      {/* ==================== TAB 1: DOUBLE-ENTRY VOUCHERS & EXPORT ==================== */}
      {subTab === 'vouchers' && (
        <div className="space-y-5">
          {/* Controls & Summary */}
          <div className="bg-white border border-slate-200/80 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  ขอบเขตเอกสารใบเสร็จ
                </label>
                <select
                  value={receiptScope}
                  onChange={(e) => setReceiptScope(e.target.value as 'approved' | 'all')}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-teal-600"
                >
                  <option value="approved">เฉพาะใบเสร็จที่อนุมัติแล้ว (แนะนำ)</option>
                  <option value="all">ใบเสร็จทั้งหมดในระบบ ({receipts.length})</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  กรองตามโครงการ
                </label>
                <select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-teal-600"
                >
                  <option value="all">ทุกโครงการ</option>
                  {projects.map((p) => (
                    <option key={p.projectId} value={p.projectId}>
                      {p.projectCode} · {p.clientName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() =>
                  downloadExpressFile(
                    `express_gljrnl_${new Date().toISOString().slice(0, 10)}.txt`,
                    generateExpressImportText(vouchers, 'gljrnl_txt'),
                    cfgDraft.encoding,
                    'text/plain'
                  )
                }
                disabled={vouchers.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F172A] hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-teal-400" />
                <span>ส่งออก Express .TXT ({cfgDraft.encoding})</span>
              </button>

              <button
                onClick={() =>
                  downloadExpressFile(
                    `express_vouchers_${new Date().toISOString().slice(0, 10)}.csv`,
                    generateExpressImportText(vouchers, 'express_csv'),
                    cfgDraft.encoding,
                    'text/csv'
                  )
                }
                disabled={vouchers.length === 0}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 text-slate-800 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-teal-700" />
                <span>ส่งออก .CSV</span>
              </button>

              <button
                onClick={handleSendImportBatchToLocalBridge}
                disabled={vouchers.length === 0 || sendingToBridge}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F766E] hover:bg-[#0D645D] disabled:opacity-50 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                {sendingToBridge ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>ส่งเข้า Local Express Bridge</span>
              </button>
            </div>
          </div>

          {/* 3 Clean KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200/80 rounded-xl p-4">
              <p className="text-xs text-slate-500">ใบสำคัญจ่ายพร้อมลงบัญชี (GLJRNL)</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
                {vouchers.length} ฉบับ
              </p>
              <p className="text-[11px] text-emerald-700 mt-1">
                สมดุล Dr./Cr. ครบถ้วน {voucherSummary.balancedCount}/{vouchers.length} ฉบับ
              </p>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-xl p-4">
              <p className="text-xs text-slate-500">ยอดรวมเดบิต / เครดิต (Balanced)</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
                {formatCurrency(voucherSummary.totalDebit)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                รหัสเข้ารหัสไฟล์: <span className="font-mono font-semibold">{cfgDraft.encoding}</span>
              </p>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-xl p-4">
              <p className="text-xs text-slate-500">รายการภาษีซื้อ (ISVAT.DBF)</p>
              <p className="font-mono tabular-nums text-2xl font-bold text-teal-700 mt-1">
                {formatCurrency(voucherSummary.totalVat)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                พบใบกำกับภาษีซื้อจำนวน {voucherSummary.vatCount} ฉบับ
              </p>
            </div>
          </div>

          {/* Validation Alerts */}
          {validationIssues.length > 0 && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <span>
                  ผลการตรวจทานความพร้อมก่อนนำเข้า Express ({validationIssues.length} ข้อสังเกต)
                </span>
              </div>
              <ul className="space-y-1 text-xs text-amber-900 pl-6 list-disc">
                {validationIssues.slice(0, 6).map((issue, idx) => (
                  <li key={idx}>
                    <span className="font-mono font-semibold">{issue.voucherNo}</span> (
                    {issue.receiptNumber}): {issue.message}
                  </li>
                ))}
                {validationIssues.length > 6 && (
                  <li className="text-amber-700">
                    และอีก {validationIssues.length - 6} รายการ
                  </li>
                )}
              </ul>
            </div>
          )}

          {/* Double-Entry Journal Preview Table */}
          <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/80 flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-900">
                ตัวอย่างการลงบัญชีคู่สำหรับ Express (Double-Entry Journal Preview)
              </h2>
              <span className="text-[11px] text-slate-500">
                เวอร์ชันเป้าหมาย: <span className="font-mono font-semibold">{cfgDraft.expressVersion}</span>
              </span>
            </div>

            {vouchers.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                ไม่พบใบเสร็จในขอบเขตที่เลือก (ลองเปลี่ยนเป็น "ใบเสร็จทั้งหมด" หรืออนุมัติใบเสร็จก่อน)
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2.5 px-4 font-semibold">เลขที่ใบสำคัญ / วันที่</th>
                      <th className="py-2.5 px-4 font-semibold">ผู้จำหน่าย / เอกสาร</th>
                      <th className="py-2.5 px-4 font-semibold">รหัสบัญชี Express</th>
                      <th className="py-2.5 px-4 font-semibold">ชื่อบัญชี &amp; คำอธิบาย</th>
                      <th className="py-2.5 px-4 font-semibold text-right">เดบิต (Dr.)</th>
                      <th className="py-2.5 px-4 font-semibold text-right">เครดิต (Cr.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {vouchers.slice(0, 40).map((v) => (
                      <React.Fragment key={v.voucherNo}>
                        {v.lines.map((line, lIdx) => (
                          <tr
                            key={`${v.voucherNo}-${line.seq}`}
                            className={lIdx === 0 ? 'bg-white' : 'bg-slate-50/40'}
                          >
                            {lIdx === 0 ? (
                              <td
                                rowSpan={v.lines.length}
                                className="py-3 px-4 align-top border-r border-slate-100 whitespace-nowrap"
                              >
                                <div className="font-mono font-bold text-slate-900">
                                  {v.voucherNo}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                                  {v.docDate}
                                </div>
                                <div className="text-[11px] text-teal-700 font-medium mt-1">
                                  ฝ่าย/โครงการ: {v.departmentCode}
                                </div>
                              </td>
                            ) : null}
                            {lIdx === 0 ? (
                              <td
                                rowSpan={v.lines.length}
                                className="py-3 px-4 align-top border-r border-slate-100 max-w-[220px]"
                              >
                                <div className="font-semibold text-slate-900 truncate">
                                  {v.vendorName}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                                  Ref: {v.receiptNumber}
                                </div>
                                {v.vendorTaxId && (
                                  <div className="font-mono text-[11px] text-slate-500">
                                    TAX: {v.vendorTaxId}
                                  </div>
                                )}
                              </td>
                            ) : null}
                            <td className="py-2 px-4 font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {line.accountCode}
                            </td>
                            <td className="py-2 px-4 text-slate-700">
                              <span className="font-medium text-slate-900">{line.accountName}</span>
                              <span className="block text-[11px] text-slate-500">
                                {line.description}
                              </span>
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                              {line.debit > 0 ? formatCurrency(line.debit, false) : '-'}
                            </td>
                            <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                              {line.credit > 0 ? formatCurrency(line.credit, false) : '-'}
                            </td>
                          </tr>
                        ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 2: EXPRESS CHART OF ACCOUNTS MAPPING ==================== */}
      {subTab === 'coa' && (
        <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900">
                ตารางจับคู่หมวดหมู่ UiAccBot กับผังบัญชีโปรแกรม Express (GLACC.DBF)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                กำหนดรหัสผังบัญชีค่าใช้จ่าย ประเภทใบสำคัญ (PV/PC/AP/JV) และบัญชีคู่ค้าเริ่มต้น
              </p>
            </div>
            {isAdmin && (
              <div className="flex items-center gap-2">
                <button
                  onClick={handleResetMappingsToDefault}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>ค่ามาตรฐาน Express</span>
                </button>
                <button
                  onClick={handleSaveAllMappings}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F766E] hover:bg-[#0D645D] text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>บันทึกผังบัญชีทั้งหมด</span>
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4 font-semibold">หมวดหมู่ใน UiAccBot</th>
                  <th className="py-2.5 px-4 font-semibold">รหัสบัญชี Express (Dr.)</th>
                  <th className="py-2.5 px-4 font-semibold">ชื่อบัญชีในผัง Express</th>
                  <th className="py-2.5 px-4 font-semibold">ประเภทใบสำคัญ</th>
                  <th className="py-2.5 px-4 font-semibold">บัญชีเครดิตเริ่มต้น (Cr.)</th>
                  <th className="py-2.5 px-4 font-semibold">รหัสแผนก/ฝ่าย</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {categories.map((cat) => {
                  const m = mappingDrafts[cat.categoryId] || buildDefaultExpressMapping(cat, cfgDraft);
                  return (
                    <tr key={cat.categoryId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{cat.categoryName}</div>
                        <div className="text-[11px] font-mono text-slate-400">
                          {cat.categoryId}
                        </div>
                      </td>
                      <td className="py-2.5 px-4">
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={m.expressAccountCode}
                          onChange={(e) =>
                            updateMappingField(cat.categoryId, {
                              expressAccountCode: e.target.value,
                            })
                          }
                          list="express-coa-codes"
                          className="w-32 px-2.5 py-1.5 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:bg-white focus:border-teal-600 disabled:opacity-70"
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={m.expressAccountName}
                          onChange={(e) =>
                            updateMappingField(cat.categoryId, {
                              expressAccountName: e.target.value,
                            })
                          }
                          className="w-full min-w-[200px] px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:bg-white focus:border-teal-600 disabled:opacity-70"
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <select
                          disabled={!isAdmin}
                          value={m.expressDocType}
                          onChange={(e) =>
                            updateMappingField(cat.categoryId, {
                              expressDocType: e.target.value as ExpressDocType,
                            })
                          }
                          className="px-2.5 py-1.5 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600 disabled:opacity-70"
                        >
                          <option value="PV">PV (ใบสำคัญจ่าย)</option>
                          <option value="PC">PC (เงินสดย่อย)</option>
                          <option value="AP">AP (ตั้งเจ้าหนี้)</option>
                          <option value="JV">JV (รายวันทั่วไป)</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-4">
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={m.expressCreditAccountCode}
                          onChange={(e) =>
                            updateMappingField(cat.categoryId, {
                              expressCreditAccountCode: e.target.value,
                            })
                          }
                          list="express-credit-codes"
                          className="w-28 px-2.5 py-1.5 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:bg-white focus:border-teal-600 disabled:opacity-70"
                        />
                      </td>
                      <td className="py-2.5 px-4">
                        <input
                          type="text"
                          disabled={!isAdmin}
                          value={m.expressDepartmentCode || ''}
                          placeholder="รหัสโครงการ"
                          onChange={(e) =>
                            updateMappingField(cat.categoryId, {
                              expressDepartmentCode: e.target.value,
                            })
                          }
                          className="w-28 px-2.5 py-1.5 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:bg-white focus:border-teal-600 disabled:opacity-70"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <datalist id="express-coa-codes">
              {EXPRESS_STANDARD_COA.filter((a) => a.group === 'EXPENSE').map((a) => (
                <option key={a.code} value={a.code}>
                  {a.name}
                </option>
              ))}
            </datalist>
            <datalist id="express-credit-codes">
              {EXPRESS_STANDARD_COA.filter((a) => a.group !== 'EXPENSE').map((a) => (
                <option key={a.code} value={a.code}>
                  {a.name}
                </option>
              ))}
            </datalist>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: CLOUD MCP & LOCAL WINDOWS BRIDGE ==================== */}
      {subTab === 'bridge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Cloud MCP Server */}
          <div className="lg:col-span-6 space-y-5">
            <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    1. Cloud MCP Endpoint (UiAccBot MCP Server)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    ให้บริการ MCP JSON-RPC 2.0 สำหรับแปลงใบเสร็จเป็นคู่บัญชี Express และตรวจสอบภาษีซื้อ
                  </p>
                </div>
                <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0" />
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
                <span className="text-[11px] font-medium text-slate-500 block">
                  MCP HTTP Endpoint URL
                </span>
                <div className="flex items-center justify-between gap-2">
                  <code className="text-xs font-mono text-slate-900 break-all">{cloudMcpUrl}</code>
                  <button
                    onClick={() => handleCopyText('cloud-url', cloudMcpUrl)}
                    className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200/60 rounded-md cursor-pointer shrink-0"
                    title="คัดลอก URL"
                  >
                    {copiedId === 'cloud-url' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  onClick={handlePingCloudMcp}
                  disabled={cloudPingStatus.loading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  {cloudPingStatus.loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-400" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-teal-400" />
                  )}
                  <span>ทดสอบ Ping Cloud MCP</span>
                </button>
              </div>

              {cloudPingStatus.message && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    cloudPingStatus.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {cloudPingStatus.message}
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-800">
                    ตัวอย่างไฟล์ mcp_config.json (สำหรับ Claude Desktop / Cursor)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleCopyText('mcp-json', mcpClientJson)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-[11px] font-semibold cursor-pointer"
                    >
                      {copiedId === 'mcp-json' ? (
                        <Check className="w-3 h-3 text-emerald-600" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>คัดลอก JSON</span>
                    </button>
                    <button
                      onClick={() =>
                        downloadExpressFile('mcp_config.json', mcpClientJson, 'UTF-8', 'application/json')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 rounded-md text-[11px] font-semibold cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>ดาวน์โหลด</span>
                    </button>
                  </div>
                </div>
                <pre className="p-3 bg-[#0F172A] text-slate-200 rounded-lg text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {mcpClientJson}
                </pre>
                <p className="text-[11px] text-slate-500">
                  สำหรับ Client ภายนอก ให้กำหนดค่าตัวแปร <code className="font-mono">MCP_API_TOKEN</code>{' '}
                  ใน Secrets ของโปรเจกต์เพื่อใช้เป็น Bearer Token
                </p>
              </div>
            </div>
          </div>

          {/* Right: Local Windows Express DBF Bridge & Settings */}
          <div className="lg:col-span-6 space-y-5">
            <form
              onSubmit={handleSaveExpressConfig}
              className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    2. Local Windows Express Bridge (เชื่อมต่อไฟล์ .DBF จริง)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    โปรแกรม Express เก็บข้อมูลเป็นไฟล์ .DBF ใน Windows/LAN ให้รัน Bridge บนเครื่อง Express เพื่ออ่าน GLACC/APMAS และส่งชุดนำเข้าได้อย่างปลอดภัย
                  </p>
                </div>
                <FolderOpen className="w-5 h-5 text-teal-700 shrink-0" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    เวอร์ชันโปรแกรม Express
                  </label>
                  <select
                    disabled={!isAdmin}
                    value={cfgDraft.expressVersion}
                    onChange={(e) =>
                      setCfgDraft((prev) => ({
                        ...prev,
                        expressVersion: e.target.value as 'Express_V1_0' | 'Express_V1_5',
                      }))
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  >
                    <option value="Express_V1_5">Express V1.5 (Windows / LAN)</option>
                    <option value="Express_V1_0">Express V1.0</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    การเข้ารหัสภาษาไทย
                  </label>
                  <select
                    disabled={!isAdmin}
                    value={cfgDraft.encoding}
                    onChange={(e) =>
                      setCfgDraft((prev) => ({
                        ...prev,
                        encoding: e.target.value as 'TIS-620' | 'UTF-8',
                      }))
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  >
                    <option value="TIS-620">TIS-620 / Windows-874 (มาตรฐาน Express)</option>
                    <option value="UTF-8">UTF-8</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    โฟลเดอร์เก็บข้อมูล .DBF ของ Express (EXPRESS_DATA_DIR)
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={cfgDraft.dataDirectory}
                    onChange={(e) =>
                      setCfgDraft((prev) => ({ ...prev, dataDirectory: e.target.value }))
                    }
                    placeholder="C:\ExpressI\DATA"
                    className="w-full px-3 py-2 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    Local Bridge MCP URL (บนเครื่องที่เปิด Express)
                  </label>
                  <input
                    type="url"
                    disabled={!isAdmin}
                    value={cfgDraft.localMcpBridgeUrl}
                    onChange={(e) =>
                      setCfgDraft((prev) => ({ ...prev, localMcpBridgeUrl: e.target.value }))
                    }
                    placeholder="http://127.0.0.1:3845/mcp"
                    className="w-full px-3 py-2 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    รหัสบัญชีภาษีซื้อ (VAT)
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={cfgDraft.defaultVatAccountCode}
                    onChange={(e) =>
                      setCfgDraft((prev) => ({ ...prev, defaultVatAccountCode: e.target.value }))
                    }
                    className="w-full px-3 py-2 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                    รหัสบัญชีหัก ณ ที่จ่าย (WHT)
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={cfgDraft.defaultWhtAccountCode}
                    onChange={(e) =>
                      setCfgDraft((prev) => ({ ...prev, defaultWhtAccountCode: e.target.value }))
                    }
                    className="w-full px-3 py-2 font-mono bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() =>
                    downloadExpressFile(
                      'express-mcp-bridge.mjs',
                      generateExpressMcpBridgeScript(cfgDraft),
                      'UTF-8',
                      'text/javascript'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F172A] hover:bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-teal-400" />
                  <span>ดาวน์โหลด express-mcp-bridge.mjs</span>
                </button>

                {isAdmin && (
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F766E] hover:bg-[#0D645D] text-white rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>บันทึกการตั้งค่า</span>
                  </button>
                )}
              </div>
            </form>

            {/* Local Bridge Connectivity Check */}
            <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-3">
              <h3 className="font-display text-xs font-bold text-slate-900">
                ทดสอบเชื่อมต่อ Local Express Bridge
              </h3>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={localBridgeToken}
                  onChange={(e) => setLocalBridgeToken(e.target.value)}
                  placeholder="BRIDGE_TOKEN (ถ้าตั้งค่าไว้ในเครื่อง Windows)"
                  className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={handleTestLocalBridge}
                  disabled={localBridgeStatus.loading}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                >
                  {localBridgeStatus.loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-400" />
                  ) : (
                    <PlugZap className="w-3.5 h-3.5 text-teal-400" />
                  )}
                  <span>ทดสอบเชื่อมต่อ Local DBF</span>
                </button>
              </div>
              {localBridgeStatus.message && (
                <div
                  className={`p-3 rounded-lg border text-xs ${
                    localBridgeStatus.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  {localBridgeStatus.message}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: INTERACTIVE MCP TOOL RUNNER ==================== */}
      {subTab === 'runner' && (
        <div className="bg-white border border-slate-200/80 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end gap-3 justify-between">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  เป้าหมาย MCP Server
                </label>
                <select
                  value={runnerTarget}
                  onChange={(e) => {
                    const nextTarget = e.target.value as 'cloud' | 'local';
                    setRunnerTarget(nextTarget);
                    setSelectedTool(
                      nextTarget === 'cloud'
                        ? 'express_build_journal_vouchers'
                        : 'express_local_list_dbf_tables'
                    );
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                >
                  <option value="cloud">UiAccBot Cloud MCP (/api/mcp)</option>
                  <option value="local">Local Windows Express Bridge</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  คำสั่ง / MCP Tool
                </label>
                <select
                  value={selectedTool}
                  onChange={(e) => setSelectedTool(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono"
                >
                  {runnerTarget === 'cloud' ? (
                    <>
                      <option value="express_build_journal_vouchers">
                        express_build_journal_vouchers
                      </option>
                      <option value="express_validate_dbf_batch">express_validate_dbf_batch</option>
                      <option value="express_generate_import_text">
                        express_generate_import_text
                      </option>
                      <option value="express_get_chart_of_accounts">
                        express_get_chart_of_accounts
                      </option>
                      <option value="express_generate_mcp_bridge_package">
                        express_generate_mcp_bridge_package
                      </option>
                      <option value="resources/read:dbf">resources/read (dbf-tables)</option>
                      <option value="tools/list">tools/list</option>
                    </>
                  ) : (
                    <>
                      <option value="express_local_list_dbf_tables">
                        express_local_list_dbf_tables
                      </option>
                      <option value="express_local_read_dbf">express_local_read_dbf</option>
                    </>
                  )}
                </select>
              </div>

              {runnerTarget === 'local' && selectedTool === 'express_local_read_dbf' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    ชื่อไฟล์ .DBF ของ Express
                  </label>
                  <input
                    type="text"
                    value={dbfFileNameArg}
                    onChange={(e) => setDbfFileNameArg(e.target.value)}
                    placeholder="GLACC.DBF"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono"
                  />
                </div>
              )}
            </div>

            <button
              onClick={handleRunMcpTool}
              disabled={runnerLoading}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0F766E] hover:bg-[#0D645D] disabled:opacity-60 text-white rounded-lg text-xs font-semibold cursor-pointer shrink-0"
            >
              {runnerLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>เรียกใช้งาน MCP JSON-RPC</span>
            </button>
          </div>

          <pre className="p-4 bg-[#0F172A] text-slate-200 rounded-xl text-xs font-mono overflow-x-auto max-h-[460px] leading-relaxed">
            {runnerOutput ||
              '// กด "เรียกใช้งาน MCP JSON-RPC" เพื่อทดสอบส่งคำสั่งผ่านโปรโตคอล MCP ด้วยข้อมูลใบเสร็จจริง'}
          </pre>
        </div>
      )}
    </div>
  );
};
