export interface KnownBuyerProfile {
  name: string;
  taxId: string;
  address?: string;
}

const BUYER_PROFILES_STORAGE_KEY = 'uiaccbot_buyer_profiles_v1';

/**
 * Validates a Thai 13-digit Tax ID / National ID using the official Mod-11 check digit algorithm.
 */
export function isValidThaiTaxId(raw: unknown): boolean {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!/^\d{13}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * (13 - i);
  }
  const checkDigit = (11 - (sum % 11)) % 10;
  return checkDigit === Number(digits[12]);
}

/**
 * Analyzes a Tax ID string and returns validation status + safe candidate repairs
 * (e.g., accidentally appended 5-digit branch code 00000 -> 18 digits, or duplicated digit -> 14 digits).
 */
export function validateAndInspectThaiTaxId(
  raw: unknown,
  knownBuyers: KnownBuyerProfile[] = []
): {
  digits: string;
  isEmpty: boolean;
  isValid: boolean;
  suggestedTaxId?: string;
  issueMessage?: string;
} {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) {
    return { digits: '', isEmpty: true, isValid: true };
  }

  if (digits.length === 13 && isValidThaiTaxId(digits)) {
    return { digits, isEmpty: false, isValid: true };
  }

  // Case 1: 18 digits where last 5 digits are branch code (e.g. 00000 or 00001)
  if (digits.length === 18) {
    const first13 = digits.slice(0, 13);
    if (isValidThaiTaxId(first13)) {
      return {
        digits: first13,
        isEmpty: false,
        isValid: true,
        suggestedTaxId: first13,
      };
    }
  }

  // Case 2: 14 digits (common OCR digit duplication e.g. 01055334012292 -> 0105534012292)
  if (digits.length === 14) {
    const candidates = new Set<string>();
    for (let i = 0; i < digits.length; i++) {
      const candidate = digits.slice(0, i) + digits.slice(i + 1);
      if (isValidThaiTaxId(candidate)) {
        candidates.add(candidate);
      }
    }

    const matchedKnown = knownBuyers.find((kb) => candidates.has(kb.taxId));
    if (matchedKnown) {
      return {
        digits,
        isEmpty: false,
        isValid: false,
        suggestedTaxId: matchedKnown.taxId,
        issueMessage: `เลขผู้เสียภาษีที่อ่านได้ (${digits}) มี 14 หลัก เกินมา 1 หลัก — อาจตรงกับ ${matchedKnown.taxId}`,
      };
    }

    // Also check dropping one of an adjacent duplicated pair (e.g. 33 -> 3)
    const adjCandidates = new Set<string>();
    for (let i = 0; i < digits.length - 1; i++) {
      if (digits[i] === digits[i + 1]) {
        const candidate = digits.slice(0, i) + digits.slice(i + 1);
        if (isValidThaiTaxId(candidate)) {
          adjCandidates.add(candidate);
        }
      }
    }
    const singleAdj = adjCandidates.size === 1 ? Array.from(adjCandidates)[0] : undefined;
    return {
      digits,
      isEmpty: false,
      isValid: false,
      suggestedTaxId: singleAdj,
      issueMessage: `เลขประจำตัวผู้เสียภาษี "${digits}" มี ${digits.length} หลัก (ต้องมี 13 หลักและผ่าน Check Digit)${singleAdj ? ` — ค่าที่ใกล้เคียง: ${singleAdj}` : ''}`,
    };
  }

  return {
    digits,
    isEmpty: false,
    isValid: false,
    issueMessage:
      digits.length !== 13
        ? `เลขประจำตัวผู้เสียภาษี "${digits}" มี ${digits.length} หลัก (ต้องมี 13 หลัก)`
        : `เลขประจำตัวผู้เสียภาษี "${digits}" ไม่ผ่าน Check Digit 13 หลัก กรุณาตรวจสอบตัวเลขบนบิล`,
  };
}

export function loadSavedBuyerProfiles(): KnownBuyerProfile[] {
  try {
    const raw = localStorage.getItem(BUYER_PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ({
        name: String(item?.name || '').trim(),
        taxId: String(item?.taxId || '').replace(/\D/g, ''),
        address: String(item?.address || '').trim(),
      }))
      .filter((item) => item.name.length > 0 || item.taxId.length === 13);
  } catch {
    return [];
  }
}

export function saveBuyerProfiles(profiles: KnownBuyerProfile[]): void {
  try {
    const cleaned = profiles
      .map((p) => ({
        name: p.name.trim(),
        taxId: p.taxId.replace(/\D/g, '').slice(0, 13),
        address: (p.address || '').trim(),
      }))
      .filter((p) => p.name.length > 0 || p.taxId.length === 13);
    localStorage.setItem(BUYER_PROFILES_STORAGE_KEY, JSON.stringify(cleaned.slice(0, 10)));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Combines saved company buyer profiles with frequent verified buyer entries from saved receipts.
 */
export function buildKnownBuyersList(
  receipts: Array<{
    customerName?: string;
    customerTaxId?: string;
    customerAddress?: string;
    verificationStatus?: string;
    isDeleted?: boolean;
  }>
): KnownBuyerProfile[] {
  const byTaxOrName = new Map<string, KnownBuyerProfile & { score: number }>();

  // 1. User-configured profiles have highest priority
  for (const profile of loadSavedBuyerProfiles()) {
    const key = profile.taxId || profile.name.replace(/\s+/g, '').toLowerCase();
    if (!key) continue;
    byTaxOrName.set(key, { ...profile, score: 1000 });
  }

  // 2. Auto-learn from existing saved receipts with valid 13-digit buyer Tax ID
  for (const r of receipts || []) {
    if (r?.isDeleted) continue;
    const name = String(r?.customerName || '').trim();
    const taxId = String(r?.customerTaxId || '').replace(/\D/g, '');
    const address = String(r?.customerAddress || '').trim();
    if (!name || !isValidThaiTaxId(taxId)) continue;

    const existing = byTaxOrName.get(taxId);
    const weight = r?.verificationStatus === 'verified' ? 3 : 1;
    if (existing) {
      existing.score += weight;
      if (!existing.address && address) existing.address = address;
      if (name.length > existing.name.length && existing.score < 1000) {
        existing.name = name;
      }
    } else {
      byTaxOrName.set(taxId, { name, taxId, address, score: weight });
    }
  }

  return Array.from(byTaxOrName.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(({ name, taxId, address }) => ({ name, taxId, address }));
}
