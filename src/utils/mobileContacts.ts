import { Capacitor, registerPlugin } from '@capacitor/core';
import { AppState } from '../types';
import { formatSmsRecipient } from './smsShare';
import { formatWhatsAppPhone } from './whatsappShare';

export interface MobileContactRecord {
  id: string;
  name: string;
  phone: string;
  smsTarget: string;
  source: 'mobile' | 'factory' | 'worker' | 'scrap' | 'investor' | 'inquiry' | 'manual';
  roleLabel?: string;
  locationOrDetail?: string;
  savedAt?: string;
}

interface NativeContactPickerPlugin {
  isAvailable(): Promise<{ available: boolean; platform?: string }>;
  pickContact(): Promise<{
    cancelled?: boolean;
    contacts?: Array<{ name?: string; phone?: string }>;
  }>;
}

const NativeContactPicker = registerPlugin<NativeContactPickerPlugin>('NativeContactPicker');

export const MOBILE_CONTACTS_STORAGE_KEY = 'falcon_sms_mobile_contacts_v1';
export const CONTACT_GROUPS_STORAGE_KEY = 'falcon_sms_contact_groups_v1';

export type ContactGroupType =
  | 'vip_customers'
  | 'factory_supervisors'
  | 'raw_material_suppliers';

export const CONTACT_GROUP_LABELS: Record<ContactGroupType, string> = {
  vip_customers: 'VIP Customers',
  factory_supervisors: 'Factory Supervisors',
  raw_material_suppliers: 'Raw Material Suppliers'
};

export function getContactGroupKey(
  contact: Pick<MobileContactRecord, 'name' | 'phone' | 'smsTarget'>
): string {
  return `${(contact.name || '').trim().toLowerCase()}__${contact.smsTarget || contact.phone}`;
}

export function loadContactGroupAssignments(): Record<string, ContactGroupType> {
  try {
    const raw = localStorage.getItem(CONTACT_GROUPS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveContactGroupAssignments(map: Record<string, ContactGroupType>): void {
  try {
    localStorage.setItem(CONTACT_GROUPS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota warnings
  }
}

export function resolveContactGroup(
  contact: MobileContactRecord,
  assignments: Record<string, ContactGroupType>
): ContactGroupType | 'general' {
  const key = getContactGroupKey(contact);
  if (assignments[key]) return assignments[key];

  const roleLower = (contact.roleLabel || '').toLowerCase();
  if (
    roleLower.includes('supervisor') ||
    roleLower.includes('foreman') ||
    roleLower.includes('manager') ||
    roleLower.includes('labour') ||
    contact.source === 'worker'
  ) {
    return 'factory_supervisors';
  }
  if (
    roleLower.includes('raw') ||
    roleLower.includes('supplier') ||
    roleLower.includes('vendor') ||
    roleLower.includes('scrap') ||
    roleLower.includes('wire') ||
    roleLower.includes('copper') ||
    contact.source === 'scrap'
  ) {
    return 'raw_material_suppliers';
  }
  if (
    roleLower.includes('vip') ||
    roleLower.includes('customer') ||
    roleLower.includes('dealer') ||
    roleLower.includes('distributor') ||
    roleLower.includes('inquiry') ||
    contact.source === 'factory' ||
    contact.source === 'inquiry'
  ) {
    return 'vip_customers';
  }
  return 'general';
}

export function normalizeSmsPhoneEntry(rawPhone: string): {
  cleanDisplay: string;
  phoneDigits: string;
  smsTarget: string;
} {
  const cleanDisplay = (rawPhone || '').trim();
  const phoneDigits = formatWhatsAppPhone(cleanDisplay);
  const smsTarget = formatSmsRecipient(phoneDigits, cleanDisplay);
  return { cleanDisplay, phoneDigits, smsTarget };
}

export function isNativeWebContactPickerSupported(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  const navAny = navigator as any;
  return Boolean(navAny.contacts && typeof navAny.contacts.select === 'function');
}

/**
 * Opens the device's native mobile Contacts app (Capacitor Android ACTION_PICK or Web Contact Picker API).
 */
export async function pickContactsFromMobileDevice(): Promise<{
  contacts: MobileContactRecord[];
  cancelled: boolean;
  unsupportedReason?: string;
}> {
  // 1. Native Android APK via Capacitor NativeContactPicker plugin
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await NativeContactPicker.pickContact();
      const rawList = Array.isArray(res?.contacts) ? res.contacts : [];
      const mapped = rawList
        .map((c, idx) => {
          const phone = (c.phone || '').trim();
          if (!phone) return null;
          const norm = normalizeSmsPhoneEntry(phone);
          return {
            id: `mob_${Date.now()}_${idx}_${norm.smsTarget || phone}`,
            name: (c.name || 'Mobile Contact').trim(),
            phone: norm.cleanDisplay,
            smsTarget: norm.smsTarget || norm.cleanDisplay,
            source: 'mobile' as const,
            roleLabel: 'Phone Contact',
            savedAt: new Date().toISOString()
          };
        })
        .filter(Boolean) as MobileContactRecord[];

      return {
        contacts: mapped,
        cancelled: Boolean(res?.cancelled) || mapped.length === 0
      };
    } catch (err: any) {
      return {
        contacts: [],
        cancelled: false,
        unsupportedReason: err?.message || 'Unable to open Android Contacts app.'
      };
    }
  }

  // 2. Android Chrome / Mobile PWA Web Contact Picker API
  const navAny = typeof navigator !== 'undefined' ? (navigator as any) : null;
  if (navAny?.contacts && typeof navAny.contacts.select === 'function') {
    try {
      const selected = await navAny.contacts.select(['name', 'tel'], { multiple: true });
      if (!Array.isArray(selected) || selected.length === 0) {
        return { contacts: [], cancelled: true };
      }

      const mapped: MobileContactRecord[] = [];
      selected.forEach((entry: any, idx: number) => {
        const displayName =
          Array.isArray(entry?.name) && entry.name.length > 0
            ? String(entry.name[0] || '').trim()
            : 'Mobile Contact';
        const tels: string[] = Array.isArray(entry?.tel) ? entry.tel : [];
        tels.forEach((rawTel, tIdx) => {
          const phone = String(rawTel || '').trim();
          if (!phone) return;
          const norm = normalizeSmsPhoneEntry(phone);
          mapped.push({
            id: `mob_${Date.now()}_${idx}_${tIdx}_${norm.smsTarget || phone}`,
            name: displayName || 'Mobile Contact',
            phone: norm.cleanDisplay,
            smsTarget: norm.smsTarget || norm.cleanDisplay,
            source: 'mobile',
            roleLabel: 'Mobile Contact',
            savedAt: new Date().toISOString()
          });
        });
      });

      return { contacts: mapped, cancelled: mapped.length === 0 };
    } catch (err: any) {
      const msg = String(err?.message || err || '');
      if (err?.name === 'AbortError') {
        return { contacts: [], cancelled: true };
      }
      return {
        contacts: [],
        cancelled: false,
        unsupportedReason: msg || 'Mobile contact picker could not be opened in this browser.'
      };
    }
  }

  // 3. Fallback guidance for Desktop browsers / embedded iframes without Contact Picker API
  return {
    contacts: [],
    cancelled: false,
    unsupportedReason:
      'Direct phone contact sheet works on Android Chrome / Mobile APK. On this browser, you can import a .vcf Contacts file or pick from saved ERP numbers below.'
  };
}

/**
 * Parses a standard .vcf (vCard 2.1 / 3.0 / 4.0) file exported from Android or iPhone Contacts.
 */
export function parseVCardContacts(vcfText: string): MobileContactRecord[] {
  if (!vcfText || !vcfText.trim()) return [];
  const unfolded = vcfText.replace(/\r\n[ \t]/g, '').replace(/\r\n/g, '\n');
  const cards = unfolded.split(/BEGIN:VCARD/i).slice(1);
  const results: MobileContactRecord[] = [];

  cards.forEach((card, idx) => {
    const lines = card.split('\n');
    let fn = '';
    let org = '';
    const phones: string[] = [];

    lines.forEach(line => {
      const upper = line.toUpperCase();
      if (upper.startsWith('FN:') || upper.startsWith('FN;')) {
        const val = line.slice(line.indexOf(':') + 1).trim();
        if (val) fn = val;
      } else if (!fn && (upper.startsWith('N:') || upper.startsWith('N;'))) {
        const val = line
          .slice(line.indexOf(':') + 1)
          .split(';')
          .map(s => s.trim())
          .filter(Boolean)
          .reverse()
          .join(' ');
        if (val) fn = val;
      } else if (upper.startsWith('ORG:') || upper.startsWith('ORG;')) {
        org = line.slice(line.indexOf(':') + 1).replace(/;/g, ' ').trim();
      } else if (upper.startsWith('TEL:') || upper.startsWith('TEL;')) {
        const tel = line.slice(line.indexOf(':') + 1).trim();
        if (tel && !phones.includes(tel)) phones.push(tel);
      }
    });

    const resolvedName = fn || org || `Contact ${idx + 1}`;
    phones.forEach((rawPhone, pIdx) => {
      const norm = normalizeSmsPhoneEntry(rawPhone);
      if (!norm.smsTarget && norm.cleanDisplay.replace(/[^0-9]/g, '').length < 5) return;
      results.push({
        id: `vcf_${Date.now()}_${idx}_${pIdx}`,
        name: resolvedName,
        phone: norm.cleanDisplay,
        smsTarget: norm.smsTarget || norm.cleanDisplay,
        source: 'mobile',
        roleLabel: org ? `Mobile · ${org}` : 'Imported Mobile Contact',
        savedAt: new Date().toISOString()
      });
    });
  });

  return results;
}

export function loadSavedMobileContacts(): MobileContactRecord[] {
  try {
    const raw = localStorage.getItem(MOBILE_CONTACTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMobileContacts(contacts: MobileContactRecord[]): void {
  try {
    localStorage.setItem(MOBILE_CONTACTS_STORAGE_KEY, JSON.stringify(contacts));
  } catch {
    // Ignore storage quota warnings
  }
}

/**
 * Merges saved/picked device contacts with every phone number stored across ERP ledgers.
 */
export function buildUnifiedContactsDirectory(
  state: AppState,
  savedMobileContacts: MobileContactRecord[]
): MobileContactRecord[] {
  const combined: MobileContactRecord[] = [...savedMobileContacts];
  const seenKeys = new Set<string>(
    savedMobileContacts.map(c => `${c.name.toLowerCase()}__${c.smsTarget || c.phone}`)
  );

  const pushUnique = (record: MobileContactRecord) => {
    const norm = normalizeSmsPhoneEntry(record.phone);
    const key = `${record.name.toLowerCase()}__${norm.smsTarget || norm.cleanDisplay}`;
    if (!record.phone.trim() || seenKeys.has(key)) return;
    seenKeys.add(key);
    combined.push({
      ...record,
      phone: norm.cleanDisplay,
      smsTarget: norm.smsTarget || norm.cleanDisplay
    });
  };

  (state.factories || []).forEach((f, idx) => {
    if (f.contact && f.contact.trim()) {
      pushUnique({
        id: `erp_factory_${idx}_${f.name}`,
        name: f.name,
        phone: f.contact,
        smsTarget: '',
        source: 'factory',
        roleLabel: 'Factory / Customer',
        locationOrDetail: f.location
      });
    }
  });

  (state.workers || []).forEach((w, idx) => {
    if (w.phone && w.phone.trim()) {
      pushUnique({
        id: `erp_worker_${idx}_${w.name}`,
        name: w.name,
        phone: w.phone,
        smsTarget: '',
        source: 'worker',
        roleLabel: `Labour (${w.workType || w.rateType})`
      });
    }
  });

  (state.scrapBuyers || []).forEach((sb, idx) => {
    if (sb.phone && sb.phone.trim()) {
      pushUnique({
        id: `erp_scrap_${idx}_${sb.name}`,
        name: sb.name,
        phone: sb.phone,
        smsTarget: '',
        source: 'scrap',
        roleLabel: 'Scrap Buyer',
        locationOrDetail: sb.defaultGrade
      });
    }
  });

  (state.investors || []).forEach((inv, idx) => {
    if (inv.phone && inv.phone.trim()) {
      pushUnique({
        id: `erp_inv_${idx}_${inv.name}`,
        name: inv.name,
        phone: inv.phone,
        smsTarget: '',
        source: 'investor',
        roleLabel: inv.roleOrRelation || 'Investor'
      });
    }
  });

  (state.inquiries || []).forEach((inq, idx) => {
    if (inq.phone && inq.phone.trim()) {
      pushUnique({
        id: `erp_inq_${idx}_${inq.id}`,
        name: inq.party,
        phone: inq.phone,
        smsTarget: '',
        source: 'inquiry',
        roleLabel: 'Inquiry Contact',
        locationOrDetail: inq.date
      });
    }
  });

  return combined;
}
