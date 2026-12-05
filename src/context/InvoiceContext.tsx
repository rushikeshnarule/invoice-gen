// ─── Offline Invoice Data Layer ──────────────────────────────────────
// Persistent offline storage for desktop PC software.
// Stores real commercial invoices, client profiles, and business settings locally.

import React, { createContext, useContext, useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import type { BusinessInfo, BankDetails, ClientInfo, InvoiceRenderData, LineItem, ProductItem } from '../types';
import type {
  InvoiceRecord,
} from '../utils/initialOfflineData';
import {
  EMPTY_BUSINESS_PROFILE,
  DEFAULT_BUSINESS_PROFILE,
  DEFAULT_CLIENTS,
  getInitialInvoices,
  getClientId,
  isDemoInvoice,
  isDemoClient,
} from '../utils/initialOfflineData';
import { recalculate } from '../utils/buildRenderData';
import { getUSStateTaxRate } from '../utils/usTax';
import { extractStateCode } from '../utils/gst';
import {
  loadSystemMemory,
  saveSystemMemory,
  getDesktopSystemMemorySync,
  hasMeaningfulSystemMemory,
  SYSTEM_MEMORY_HYDRATED_EVENT,
  type SystemStorageDatabase,
} from '../services/systemStorage';

const STORAGE_SEQUENCE_COUNTERS_KEY = 'invoice-sequence-counters';

function hydrateLocalStorageFromSystemDb(
  sysDb: SystemStorageDatabase,
  appVersion: string,
  keys: {
    invoices: string;
    business: string;
    clients: string;
    products: string;
    setup: string;
    version: string;
  }
): void {
  try {
    if (Array.isArray(sysDb.invoices)) {
      localStorage.setItem(keys.invoices, JSON.stringify(sysDb.invoices));
    }
    if (sysDb.businessProfile && typeof sysDb.businessProfile === 'object') {
      localStorage.setItem(keys.business, JSON.stringify(sysDb.businessProfile));
    }
    if (Array.isArray(sysDb.clients)) {
      localStorage.setItem(keys.clients, JSON.stringify(sysDb.clients));
    }
    if (Array.isArray(sysDb.products)) {
      localStorage.setItem(keys.products, JSON.stringify(sysDb.products));
    }
    if (sysDb.sequenceCounters && typeof sysDb.sequenceCounters === 'object') {
      localStorage.setItem(STORAGE_SEQUENCE_COUNTERS_KEY, JSON.stringify(sysDb.sequenceCounters));
    }
    if (sysDb.themeSettings) {
      if (sysDb.themeSettings.currentThemeId) {
        localStorage.setItem('invoice-theme-settings', JSON.stringify({ themeId: sysDb.themeSettings.currentThemeId }));
      }
      if (sysDb.themeSettings.optionsByTheme) {
        localStorage.setItem('invoice-theme-options-map', JSON.stringify(sysDb.themeSettings.optionsByTheme));
      }
      if (Array.isArray(sysDb.themeSettings.presets)) {
        localStorage.setItem('invoice-theme-presets', JSON.stringify(sysDb.themeSettings.presets));
      }
      if (sysDb.themeSettings.clientDefaults && typeof sysDb.themeSettings.clientDefaults === 'object') {
        localStorage.setItem('invoice-client-theme-defaults', JSON.stringify(sysDb.themeSettings.clientDefaults));
      }
    }
    localStorage.setItem(keys.setup, JSON.stringify(true));
    localStorage.setItem(keys.version, appVersion);
  } catch {
    // ignore storage quota / private mode issues
  }
}

export function getTodayLocalDateString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getStoredSequenceCounters(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_SEQUENCE_COUNTERS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function persistSequenceCounter(prefix: string, counter: number): void {
  try {
    const counters = getStoredSequenceCounters();
    counters[prefix] = Math.max(counters[prefix] || 0, counter);
    localStorage.setItem(STORAGE_SEQUENCE_COUNTERS_KEY, JSON.stringify(counters));
  } catch {}
}

function generateMonotonicInvoiceNumber(prefix: string, invoicesList: InvoiceRecord[]): string {
  const counters = getStoredSequenceCounters();
  let maxNum = counters[prefix] || 0;
  const escaped = escapeRegex(prefix);
  const regex = new RegExp(`^${escaped}(\\d+)$`);

  for (const inv of invoicesList) {
    const numStr = inv.invoiceNumber || inv.data?.invoiceNumber || '';
    const match = numStr.match(regex);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (!isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }

  let nextCounter = maxNum + 1;
  let candidate = `${prefix}${String(nextCounter).padStart(3, '0')}`;
  while (invoicesList.some((inv) => inv.invoiceNumber === candidate || inv.data?.invoiceNumber === candidate)) {
    nextCounter++;
    candidate = `${prefix}${String(nextCounter).padStart(3, '0')}`;
  }

  persistSequenceCounter(prefix, nextCounter);
  return candidate;
}

export interface CreateInvoiceOptions {
  type?: 'services' | 'goods' | 'retail';
  themeId?: string;
  invoiceType?: 'daily' | 'monthly';
  billingPeriod?: string;
  billingMonth?: string;
  clientName?: string;
  initialItems?: LineItem[];
}

export interface CreateMonthlyInvoiceOptions {
  clientName: string;
  startDate?: string;
  endDate?: string;
  billingMonth?: string;
  billingPeriod?: string;
  items?: LineItem[];
  themeId?: string;
  sourceInvoiceIds?: string[];
}

export interface ClientMetrics {
  invoiceCount: number;
  totalBilled: number;
  amountPaid: number;
  balanceDue: number;
  latestInvoiceDate: string | null;
  earliestInvoiceDate: string | null;
  itemsSummary: string[];
}

interface InvoiceContextValue {
  invoices: InvoiceRecord[];
  businessProfile: BusinessInfo & { bankDetails: BankDetails };
  clients: ClientInfo[];
  products: ProductItem[];
  activeInvoiceId: string | null;
  setActiveInvoiceId: (id: string | null) => void;

  // Invoice CRUD
  getInvoice: (id: string) => InvoiceRecord | undefined;
  createInvoice: (
    typeOrOptions?: 'services' | 'goods' | 'retail' | CreateInvoiceOptions,
    themeId?: string
  ) => InvoiceRecord;
  createMonthlyInvoice: (
    clientNameOrOptions: string | CreateMonthlyInvoiceOptions,
    billingMonth?: string,
    billingPeriod?: string,
    items?: LineItem[],
    themeId?: string
  ) => InvoiceRecord;
  getClientInvoices: (clientName: string) => InvoiceRecord[];
  getClientMetrics: (clientName: string) => ClientMetrics;
  updateInvoice: (id: string, data: InvoiceRenderData, themeId?: string) => void;
  deleteInvoice: (id: string) => void;
  duplicateInvoice: (id: string) => InvoiceRecord;

  // Master Data
  updateBusinessProfile: (profile: Partial<BusinessInfo & { bankDetails?: Partial<BankDetails> }>) => void;
  saveClient: (client: ClientInfo) => void;
  updateClient: (originalName: string, updated: ClientInfo) => void;
  deleteClient: (clientName: string) => void;
  saveProduct: (product: Omit<ProductItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => ProductItem;
  updateProduct: (id: string, updated: Partial<ProductItem>) => void;
  deleteProduct: (id: string) => void;

  // Offline Backups & Export
  exportOfflineBackup: () => string;
  importOfflineBackup: (json: string) => boolean;
  resetToDefaultRealData: () => void;

  // Setup & Onboarding
  hasCompletedSetup: boolean;
  isHydratingMemory?: boolean;
  completeSetup: (
    profile: Partial<BusinessInfo & { bankDetails?: Partial<BankDetails> }>,
    options?: { cleanLedger?: boolean; isSkip?: boolean }
  ) => void;
  reopenSetup: () => void;
  restorePreviousSession: () => Promise<boolean>;
}

import { getAppVersion } from '@/services/updateService';

export const InvoiceContext = createContext<InvoiceContextValue | null>(null);

const STORAGE_INVOICES_KEY = 'offline-software-invoices-v2';
const STORAGE_BUSINESS_KEY = 'offline-software-business-profile-v2';
const STORAGE_CLIENTS_KEY = 'offline-software-clients-v2';
const STORAGE_PRODUCTS_KEY = 'offline-software-products-v1';
const STORAGE_SETUP_KEY = 'offline-software-setup-completed-v1';
export const CURRENT_APP_VERSION = getAppVersion();
export const STORAGE_APP_VERSION_KEY = 'offline-software-app-version';

function createProductId(): string {
  return `prod-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeProductItem(raw: Partial<ProductItem> & { name: string }): ProductItem {
  const rateNum = Number(raw.rate);
  const gstNum = Number(raw.gstRate);
  const qtyNum = Number(raw.defaultQuantity);
  const discountNum = Number(raw.discount);
  const safeRate = Number.isFinite(rateNum) && rateNum >= 0 ? rateNum : 0;
  const safeGst = Number.isFinite(gstNum) && gstNum >= 0 ? gstNum : 0;
  const safeQty = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1;
  const safeDiscount = Number.isFinite(discountNum) && discountNum > 0 ? Math.min(100, discountNum) : 0;
  const nowIso = new Date().toISOString();

  return {
    id: raw.id?.trim() || createProductId(),
    name: raw.name.trim(),
    description: raw.description?.trim() || undefined,
    hsnSac: raw.hsnSac?.trim() || undefined,
    sku: raw.sku?.trim() || undefined,
    unit: raw.unit?.trim() || 'Nos',
    rate: safeRate,
    gstRate: safeGst,
    defaultQuantity: safeQty,
    discount: safeDiscount > 0 ? safeDiscount : undefined,
    taxable: raw.taxable !== undefined ? Boolean(raw.taxable) : safeGst > 0,
    category: raw.category?.trim() || undefined,
    createdAt: raw.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

function loadFromStorage<T>(key: string, fallback: () => T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback();
    return JSON.parse(raw);
  } catch (e) {
    console.warn(`Failed to parse ${key} from localStorage, using seed data`, e);
    return fallback();
  }
}

function saveToStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error(`Failed to save to ${key}:`, e);
  }
}

export const InvoiceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const hasJustCompletedSetupRef = React.useRef(false);

  const [invoices, setInvoices] = useState<InvoiceRecord[]>(() => {
    const raw = localStorage.getItem(STORAGE_INVOICES_KEY);
    if (!raw) return []; // Production commercial mode: clean ledger
    try {
      const records = JSON.parse(raw);
      if (Array.isArray(records)) {
        const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
        const filtered = isTestEnv ? records : records.filter((inv) => !isDemoInvoice(inv));
        return filtered.map((inv) => {
          if (!inv?.data) return inv;
          const cleanData = recalculate(inv.data);
          return {
            ...inv,
            status: cleanData.status,
            total: cleanData.grandTotalRounded,
            data: cleanData,
          };
        });
      }
    } catch (e) {
      console.warn('Failed to parse invoices from storage', e);
    }
    return [];
  });

  const [businessProfile, setBusinessProfile] = useState<BusinessInfo & { bankDetails: BankDetails }>(() => {
    const prof = loadFromStorage(STORAGE_BUSINESS_KEY, () => EMPTY_BUSINESS_PROFILE);
    if (prof?.name && prof.name.includes('Apex Infotech')) {
      return EMPTY_BUSINESS_PROFILE;
    }
    return prof;
  });

  const [clients, setClients] = useState<ClientInfo[]>(() => {
    const raw = localStorage.getItem(STORAGE_CLIENTS_KEY);
    if (!raw) return [];
    try {
      const records = JSON.parse(raw);
      if (Array.isArray(records)) {
        return records;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [products, setProducts] = useState<ProductItem[]>(() => {
    const raw = localStorage.getItem(STORAGE_PRODUCTS_KEY);
    if (!raw) return [];
    try {
      const records = JSON.parse(raw);
      if (Array.isArray(records)) {
        return records
          .filter((p) => p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim().length > 0)
          .map((p) => normalizeProductItem(p));
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [syncHydratedDb] = useState<SystemStorageDatabase | null>(() => {
    const desktopDb = getDesktopSystemMemorySync();
    if (!desktopDb || !hasMeaningfulSystemMemory(desktopDb)) {
      return null;
    }
    const existingSetup = loadFromStorage(STORAGE_SETUP_KEY, () => null);
    const existingBiz = loadFromStorage<{ name?: string } | null>(STORAGE_BUSINESS_KEY, () => null);
    const hasLocalRealBiz = Boolean(
      existingBiz?.name &&
        existingBiz.name.trim().length > 0 &&
        existingBiz.name !== 'My Business' &&
        !existingBiz.name.includes('Apex Infotech')
    );
    if (!existingSetup || !hasLocalRealBiz) {
      hydrateLocalStorageFromSystemDb(desktopDb, CURRENT_APP_VERSION, {
        invoices: STORAGE_INVOICES_KEY,
        business: STORAGE_BUSINESS_KEY,
        clients: STORAGE_CLIENTS_KEY,
        products: STORAGE_PRODUCTS_KEY,
        setup: STORAGE_SETUP_KEY,
        version: STORAGE_APP_VERSION_KEY,
      });
    }
    return desktopDb;
  });

  const [appliedSyncHydration, setAppliedSyncHydration] = useState<boolean>(() => !syncHydratedDb);

  const [hasCompletedSetup, setHasCompletedSetup] = useState<boolean>(() => {
    const isCompleted = loadFromStorage(STORAGE_SETUP_KEY, () => null);
    if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'test') {
      return Boolean(isCompleted || syncHydratedDb);
    }
    const savedVersion = localStorage.getItem(STORAGE_APP_VERSION_KEY);
    if (!isCompleted && !syncHydratedDb) {
      return false;
    }
    if (savedVersion !== CURRENT_APP_VERSION) {
      try {
        localStorage.setItem(STORAGE_APP_VERSION_KEY, CURRENT_APP_VERSION);
      } catch {}
    }
    return true;
  });

  const [isHydratingMemory, setIsHydratingMemory] = useState<boolean>(() => {
    const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';
    if (isTestEnv || hasCompletedSetup) return false;
    const isAndroid =
      typeof window !== 'undefined' &&
      Boolean((window as unknown as { invoiceAndroid?: { isAndroidApp?: () => boolean } }).invoiceAndroid?.isAndroidApp?.());
    return typeof window !== 'undefined' && !isAndroid;
  });

  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null);
  const manualResetRef = useRef<boolean>(false);

  const applySystemDatabase = useCallback((sysDb: SystemStorageDatabase) => {
    const isTestEnv = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

    if (sysDb.businessProfile && sysDb.businessProfile.name && sysDb.businessProfile.name.trim().length > 0) {
      if (!sysDb.businessProfile.name.includes('Apex Infotech')) {
        setBusinessProfile((prev) => ({
          ...prev,
          ...sysDb.businessProfile,
          bankDetails: {
            ...prev.bankDetails,
            ...(sysDb.businessProfile?.bankDetails || {}),
          },
        }));
      }
    }

    if (Array.isArray(sysDb.invoices)) {
      const cleanInvoices = (isTestEnv ? sysDb.invoices : sysDb.invoices.filter((inv) => !isDemoInvoice(inv)))
        .map((inv) => {
          if (!inv?.data) return inv;
          const cleanData = recalculate(inv.data);
          return {
            ...inv,
            status: cleanData.status,
            total: cleanData.grandTotalRounded,
            data: cleanData,
          };
        });
      setInvoices(cleanInvoices);
    }

    if (Array.isArray(sysDb.clients)) {
      setClients(isTestEnv ? sysDb.clients : sysDb.clients.filter((c) => !isDemoClient(c)));
    }

    if (Array.isArray(sysDb.products)) {
      setProducts(
        sysDb.products
          .filter((p) => p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim().length > 0)
          .map((p) => normalizeProductItem(p))
      );
    }

    hydrateLocalStorageFromSystemDb(sysDb, CURRENT_APP_VERSION, {
      invoices: STORAGE_INVOICES_KEY,
      business: STORAGE_BUSINESS_KEY,
      clients: STORAGE_CLIENTS_KEY,
      products: STORAGE_PRODUCTS_KEY,
      setup: STORAGE_SETUP_KEY,
      version: STORAGE_APP_VERSION_KEY,
    });

    if (sysDb.themeSettings && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(
          new CustomEvent(SYSTEM_MEMORY_HYDRATED_EVENT, {
            detail: { themeSettings: sysDb.themeSettings },
          })
        );
      } catch {}
    }

    setHasCompletedSetup(true);
  }, []);

  // Synchronously commit pre-loaded desktop IPC memory before first browser paint
  useLayoutEffect(() => {
    if (!syncHydratedDb || appliedSyncHydration || hasJustCompletedSetupRef.current || manualResetRef.current) {
      return;
    }
    applySystemDatabase(syncHydratedDb);
    setAppliedSyncHydration(true);
  }, [syncHydratedDb, appliedSyncHydration, applySystemDatabase]);

  // Unconditionally hydrate from persistent desktop system storage (Documents/Invoice Gen Data/database.json)
  // even if localStorage or AppData was wiped or loopback port shifted across an update
  useEffect(() => {
    if (hasJustCompletedSetupRef.current || manualResetRef.current) {
      setIsHydratingMemory(false);
      return;
    }

    const cancelledRef = { current: false };
    loadSystemMemory()
      .then((sysDb) => {
        if (cancelledRef.current || !sysDb || manualResetRef.current) return;
        if (!hasMeaningfulSystemMemory(sysDb)) return;
        applySystemDatabase(sysDb);
        setAppliedSyncHydration(true);
      })
      .finally(() => {
        if (!cancelledRef.current) {
          setIsHydratingMemory(false);
        }
      });
    return () => {
      cancelledRef.current = true;
    };
  }, [applySystemDatabase]);

  // Dual-layer sync: persists to both localStorage and Documents/Invoice Gen Data/database.json
  useEffect(() => {
    if (!hasCompletedSetup || !appliedSyncHydration) return;

    let themeSettings: any = undefined;
    try {
      const curTheme = localStorage.getItem('invoice-theme-settings');
      const optMap = localStorage.getItem('invoice-theme-options-map');
      const presets = localStorage.getItem('invoice-theme-presets');
      const clientDefs = localStorage.getItem('invoice-client-theme-defaults');
      themeSettings = {
        currentThemeId: curTheme ? JSON.parse(curTheme).themeId : undefined,
        optionsByTheme: optMap ? JSON.parse(optMap) : undefined,
        presets: presets ? JSON.parse(presets) : undefined,
        clientDefaults: clientDefs ? JSON.parse(clientDefs) : undefined,
      };
    } catch {
      // ignore
    }

    saveSystemMemory({
      invoices,
      businessProfile,
      clients,
      products,
      hasCompletedSetup,
      themeSettings,
      sequenceCounters: getStoredSequenceCounters(),
    });
  }, [invoices, businessProfile, clients, products, hasCompletedSetup, appliedSyncHydration]);

  const getInvoice = useCallback(
    (id: string) => invoices.find((inv) => inv.id === id),
    [invoices]
  );

  const updateInvoice = useCallback(
    (id: string, updatedData: InvoiceRenderData, themeId?: string) => {
      // Recalculate derived fields to guarantee exact mathematical consistency
      const cleanData = recalculate(updatedData);

      setInvoices((prev) => {
        const next = prev.map((inv) => {
          if (inv.id !== id) return inv;
          return {
            ...inv,
            invoiceNumber: cleanData.invoiceNumber,
            clientName: cleanData.client.name,
            clientId: getClientId(cleanData.client.name),
            date: cleanData.invoiceDate,
            total: cleanData.grandTotalRounded,
            status: cleanData.status,
            invoiceType: cleanData.invoiceType || 'daily',
            billingPeriod: cleanData.billingPeriod,
            themeId: themeId !== undefined ? themeId : inv.themeId,
            data: cleanData,
            updatedAt: new Date().toISOString(),
          };
        });
        saveToStorage(STORAGE_INVOICES_KEY, next);
        return next;
      });
    },
    []
  );

  const createInvoice = useCallback(
    (
      typeOrOptions: 'services' | 'goods' | 'retail' | CreateInvoiceOptions = 'services',
      themeIdArg?: string
    ) => {
      const isOptions = typeof typeOrOptions === 'object' && typeOrOptions !== null;
      const type = isOptions ? typeOrOptions.type || 'services' : typeOrOptions;
      const invoiceType = isOptions ? typeOrOptions.invoiceType || 'daily' : 'daily';
      const billingPeriod = isOptions ? typeOrOptions.billingPeriod : undefined;
      const billingMonth = isOptions ? typeOrOptions.billingMonth : undefined;
      const targetClientName = isOptions ? typeOrOptions.clientName : undefined;
      const passedItems = isOptions ? typeOrOptions.initialItems : undefined;
      const passedTheme = isOptions ? typeOrOptions.themeId : themeIdArg;

      const timestamp = Date.now();
      const prefix = type === 'retail' ? 'POS-' : 'INV-';
      const today = getTodayLocalDateString();

      const isUS =
        businessProfile.region === 'US'
          ? true
          : businessProfile.region === 'IN'
          ? false
          : (typeof import.meta !== 'undefined' && import.meta.env?.VITE_APP_REGION === 'US');
      const defaultState = isUS ? (businessProfile.state || 'California (CA)') : (businessProfile.state || 'Maharashtra (27)');
      const defaultCurrencySymbol = isUS ? '$' : '₹';
      const defaultCurrencyCode = isUS ? 'USD' : 'INR';
      const defaultTaxRate = isUS ? (getUSStateTaxRate(businessProfile.state) || 0) : 0;

      let initialClient = targetClientName
        ? clients.find((c) => c.name.toLowerCase() === targetClientName.toLowerCase()) || {
            name: targetClientName,
            address: '',
            city: '',
            state: defaultState,
            pincode: '',
            phone: '',
            email: '',
            gstin: '',
          }
        : clients[0] || {
            name: '',
            address: '',
            city: '',
            state: defaultState,
            pincode: '',
            phone: '',
            email: '',
            gstin: '',
          };

      const initialTheme = passedTheme || (type === 'retail' ? 'thermal' : invoiceType === 'monthly' ? 'contractor' : 'classic');

      const initialItems: InvoiceRenderData['items'] = passedItems && passedItems.length > 0
        ? passedItems
        : [
            {
              id: `item-${timestamp}-1`,
              sno: 1,
              date: invoiceType === 'monthly' ? (billingMonth ? `${billingMonth}-01` : today) : today,
              description:
                type === 'retail'
                  ? 'Retail Item'
                  : type === 'goods'
                  ? 'Goods Supply'
                  : 'Consulting & Professional Services',
              hsnSac: isUS ? undefined : (type === 'retail' ? '850440' : type === 'goods' ? '851762' : '998314'),
              sku: isUS ? (type === 'retail' ? 'SKU-850440' : type === 'goods' ? 'PRD-851762' : 'SRV-998314') : undefined,
              taxable: true,
              quantity: 1,
              unit: type === 'retail' ? (isUS ? 'ea' : 'Pcs') : type === 'goods' ? (isUS ? 'ea' : 'Nos') : (isUS ? 'hrs' : 'Hrs'),
              rate: 0,
              discount: 0,
              discountAmount: 0,
              taxableAmount: 0,
              gstRate: defaultTaxRate,
              gstAmount: 0,
              total: 0,
            },
          ];

      const invoiceNumber = generateMonotonicInvoiceNumber(prefix, invoices);

      const clientStateCode = extractStateCode(initialClient.state, initialClient.gstin) || (initialClient.gstin ? initialClient.gstin.slice(0, 2) : '27');
      const rawInvoice: InvoiceRenderData = {
        region: isUS ? 'US' : 'IN',
        taxType: isUS ? 'sales_tax' : 'gst',
        invoiceType,
        billingPeriod,
        billingMonth,
        invoiceNumber,
        invoiceDate: today,
        dueDate: today,
        placeOfSupply: isUS
          ? (initialClient.state || 'California (CA)')
          : /\(\d{2}\)/.test(initialClient.state || '')
            ? initialClient.state
            : `${initialClient.state} (${clientStateCode})`,
        status: 'draft',
        business: { ...businessProfile, region: isUS ? 'US' : 'IN' },
        client: { ...initialClient },
        items: initialItems,
        gstType: isUS ? 'none' : 'cgst_sgst',
        taxSummary: [],
        subtotal: 0,
        totalDiscount: 0,
        totalTaxableAmount: 0,
        totalCgst: 0,
        totalSgst: 0,
        totalIgst: 0,
        totalTax: 0,
        grandTotal: 0,
        roundOff: 0,
        grandTotalRounded: 0,
        amountInWords: '',
        payments: [],
        amountPaid: 0,
        balanceDue: 0,
        bankDetails: { ...businessProfile.bankDetails },
        logoUrl: businessProfile.logoUrl,
        stampUrl: businessProfile.stampUrl,
        signatureUrl: businessProfile.signatureUrl,
        notes: 'Payment is due within 30 days of invoice date. Thank you for your business.',
        terms: isUS
          ? '1. Standard terms: Net 30 days.\n2. Overdue balances are subject to a 1.5% monthly finance charge.'
          : `1. Subject to ${businessProfile.city || 'local'} jurisdiction.\n2. Payment is due within the agreed credit terms.`,
        copyLabel: 'Original for Recipient',
        currencySymbol: defaultCurrencySymbol,
        currencyCode: defaultCurrencyCode,
      };

      const cleanData = recalculate(rawInvoice);

      const createdRecord: InvoiceRecord = {
        id: `inv-${timestamp}`,
        invoiceNumber,
        clientName: cleanData.client.name,
        clientId: getClientId(cleanData.client.name),
        date: today,
        total: cleanData.grandTotalRounded,
        status: 'draft',
        invoiceType: cleanData.invoiceType || 'daily',
        billingPeriod: cleanData.billingPeriod,
        themeId: initialTheme,
        data: cleanData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setInvoices((prev) => {
        const next = [createdRecord, ...prev];
        saveToStorage(STORAGE_INVOICES_KEY, next);
        return next;
      });

      setActiveInvoiceId(createdRecord.id);
      return createdRecord;
    },
    [invoices, clients, businessProfile]
  );

  const getClientInvoices = useCallback(
    (clientName: string): InvoiceRecord[] => {
      const norm = clientName.trim().toLowerCase();
      const cId = getClientId(clientName);
      return invoices.filter(
        (inv) => (inv.clientName && inv.clientName.trim().toLowerCase() === norm) || inv.clientId === cId
      );
    },
    [invoices]
  );

  const getClientMetrics = useCallback(
    (clientName: string): ClientMetrics => {
      const clientInvoices = getClientInvoices(clientName);
      const activeClientInvoices = clientInvoices.filter(
        (inv) => inv?.status !== 'cancelled' && !inv?.isConsolidated && !inv?.data?.isConsolidated
      );
      const invoiceCount = activeClientInvoices.length;
      const totalBilled = activeClientInvoices.reduce((s, inv) => s + (inv?.total || 0), 0);
      const amountPaid = activeClientInvoices.reduce(
        (s, inv) => s + (inv?.status === 'paid' ? (inv?.total || 0) : (inv?.data?.amountPaid || 0)),
        0
      );
      const balanceDue = activeClientInvoices.reduce(
        (s, inv) => s + (inv?.status === 'paid' ? 0 : (inv?.data?.balanceDue || 0)),
        0
      );

      const dates = clientInvoices
        .map((inv) => inv?.date)
        .filter(Boolean)
        .sort();

      const earliestInvoiceDate = dates.length > 0 ? dates[0] : null;
      const latestInvoiceDate = dates.length > 0 ? dates[dates.length - 1] : null;

      const itemsSet = new Set<string>();
      clientInvoices.forEach((inv) => {
        inv?.data?.items?.forEach((it) => {
          if (it?.description?.trim()) {
            itemsSet.add(it.description.trim());
          }
        });
      });

      return {
        invoiceCount,
        totalBilled,
        amountPaid,
        balanceDue,
        earliestInvoiceDate,
        latestInvoiceDate,
        itemsSummary: Array.from(itemsSet),
      };
    },
    [getClientInvoices]
  );

  const createMonthlyInvoice = useCallback(
    (
      clientNameOrOptions: string | CreateMonthlyInvoiceOptions,
      billingMonthArg?: string,
      billingPeriodArg?: string,
      itemsArg?: LineItem[],
      themeIdArg?: string
    ): InvoiceRecord => {
      const isOptions = typeof clientNameOrOptions === 'object' && clientNameOrOptions !== null;
      const clientName = isOptions ? clientNameOrOptions.clientName : clientNameOrOptions;
      const startDate = isOptions ? clientNameOrOptions.startDate : undefined;
      const endDate = isOptions ? clientNameOrOptions.endDate : undefined;
      const billingMonth = isOptions
        ? clientNameOrOptions.billingMonth || (startDate ? startDate.slice(0, 7) : undefined)
        : billingMonthArg;
      const billingPeriod = isOptions ? clientNameOrOptions.billingPeriod : billingPeriodArg;
      const sourceInvoiceIds = isOptions ? clientNameOrOptions.sourceInvoiceIds : undefined;
      const items = isOptions ? clientNameOrOptions.items : itemsArg;
      const themeId = isOptions ? clientNameOrOptions.themeId : themeIdArg;

      let periodLabel = billingPeriod;
      if (!periodLabel && startDate && endDate) {
        periodLabel = `${startDate} to ${endDate}`;
      } else if (!periodLabel && billingMonth) {
        try {
          const [year, month] = billingMonth.split('-').map(Number);
          const dateObj = new Date(year, month - 1, 1);
          periodLabel = dateObj.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
        } catch {
          periodLabel = billingMonth;
        }
      }

      let resolvedSourceIds: string[] = sourceInvoiceIds ? [...sourceInvoiceIds] : [];
      let lineItems = items;
      if (!lineItems || lineItems.length === 0) {
        // Collect daily deliveries made to this client matching the criteria
        const clientInvoices = getClientInvoices(clientName);
        const candidateInvoices = clientInvoices.filter((inv) => {
          if (sourceInvoiceIds !== undefined) {
            return sourceInvoiceIds.includes(inv.id);
          }
          if (inv.isConsolidated || inv.data?.isConsolidated) return false;
          const invDate = (inv?.date || inv?.data?.invoiceDate || '').slice(0, 10);
          if (startDate && endDate) {
            return invDate >= startDate.slice(0, 10) && invDate <= endDate.slice(0, 10) && inv?.data?.invoiceType !== 'monthly';
          }
          if (billingMonth) {
            return invDate.startsWith(billingMonth) && inv?.data?.invoiceType !== 'monthly';
          }
          return false;
        });

        if (candidateInvoices.length > 0) {
          if (resolvedSourceIds.length === 0) {
            resolvedSourceIds = candidateInvoices.map((i) => i.id);
          }
          const extracted: LineItem[] = [];
          let sno = 1;
          for (const dInv of candidateInvoices) {
            for (const it of (dInv?.data?.items || [])) {
              extracted.push({
                ...it,
                id: `item-${Date.now()}-${sno}`,
                sno,
                date: it.date || dInv.date,
              });
              sno++;
            }
          }
          lineItems = extracted;
        }
      }

      if (!lineItems || lineItems.length === 0) {
        const isUS =
          businessProfile.region === 'US'
            ? true
            : businessProfile.region === 'IN'
            ? false
            : (typeof import.meta !== 'undefined' && import.meta.env?.VITE_APP_REGION === 'US');
        const defaultTaxRate = isUS ? (getUSStateTaxRate(businessProfile.state) || 0) : 18;
        const defaultItemDate = startDate || (billingMonth ? `${billingMonth}-01` : getTodayLocalDateString());
        lineItems = [
          {
            id: `item-${Date.now()}-1`,
            sno: 1,
            date: defaultItemDate,
            description: isUS ? 'Contract Work & Services Executed' : 'Material Supply / Work Executed',
            hsnSac: isUS ? undefined : '998314',
            sku: isUS ? 'SRV-998314' : undefined,
            taxable: true,
            quantity: 1,
            unit: isUS ? 'hrs' : 'Nos',
            rate: 0,
            discount: 0,
            discountAmount: 0,
            taxableAmount: 0,
            gstRate: defaultTaxRate,
            gstAmount: 0,
            total: 0,
          },
        ];
      }

      const createdRecord = createInvoice({
        type: 'goods',
        invoiceType: 'monthly',
        billingMonth,
        billingPeriod: periodLabel || billingMonth,
        clientName,
        initialItems: lineItems,
        themeId: themeId || 'contractor',
      });

      if (resolvedSourceIds.length > 0) {
        setInvoices((prev) => {
          const next = prev.map((inv) => {
            if (inv.id === createdRecord.id) {
              return {
                ...inv,
                sourceInvoiceIds: resolvedSourceIds,
                data: {
                  ...inv.data,
                  sourceInvoiceIds: resolvedSourceIds,
                },
              };
            }
            if (resolvedSourceIds.includes(inv.id)) {
              return {
                ...inv,
                isConsolidated: true,
                consolidatedIntoInvoiceId: createdRecord.id,
                data: {
                  ...inv.data,
                  isConsolidated: true,
                  consolidatedIntoInvoiceId: createdRecord.id,
                },
              };
            }
            return inv;
          });
          saveToStorage(STORAGE_INVOICES_KEY, next);
          return next;
        });
      }

      return createdRecord;
    },
    [getClientInvoices, createInvoice, businessProfile.region, businessProfile.state]
  );

  const deleteInvoice = useCallback((id: string) => {
    setInvoices((prev) => {
      const target = prev.find((inv) => inv.id === id);
      const freedSourceIds = target?.sourceInvoiceIds || target?.data?.sourceInvoiceIds || [];
      const next = prev
        .filter((inv) => inv.id !== id)
        .map((inv) => {
          if (freedSourceIds.includes(inv.id) || inv.consolidatedIntoInvoiceId === id) {
            const nextData = { ...inv.data };
            delete nextData.isConsolidated;
            delete nextData.consolidatedIntoInvoiceId;
            return {
              ...inv,
              isConsolidated: false,
              consolidatedIntoInvoiceId: undefined,
              data: nextData,
            };
          }
          return inv;
        });
      saveToStorage(STORAGE_INVOICES_KEY, next);
      return next;
    });
    setActiveInvoiceId((active) => (active === id ? null : active));
  }, []);

  const duplicateInvoice = useCallback(
    (id: string) => {
      const source = invoices.find((inv) => inv.id === id);
      if (!source) throw new Error('Source invoice not found');

      const timestamp = Date.now();
      const isRetail = source.data.invoiceNumber.startsWith('POS');
      const prefix = isRetail ? 'POS-' : 'INV-';
      const today = getTodayLocalDateString();
      const invoiceNumber = generateMonotonicInvoiceNumber(prefix, invoices);

      const clonedItems = (source.data.items || []).map((it, idx) => ({
        ...it,
        id: `item-${timestamp}-${idx + 1}`,
        sno: idx + 1,
      }));

      const clonedData: InvoiceRenderData = {
        ...source.data,
        invoiceNumber,
        invoiceDate: today,
        status: 'draft',
        items: clonedItems,
        payments: [],
        amountPaid: 0,
        balanceDue: source.data.grandTotalRounded,
      };

      const cleanData = recalculate(clonedData);

      const duplicatedRecord: InvoiceRecord = {
        id: `inv-${timestamp}`,
        invoiceNumber,
        clientName: cleanData.client.name,
        clientId: source.clientId || getClientId(cleanData.client.name),
        date: today,
        total: cleanData.grandTotalRounded,
        status: 'draft',
        themeId: source.themeId,
        data: cleanData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setInvoices((prev) => {
        const next = [duplicatedRecord, ...prev];
        saveToStorage(STORAGE_INVOICES_KEY, next);
        return next;
      });

      return duplicatedRecord;
    },
    [invoices]
  );

  const updateBusinessProfile = useCallback(
    (profile: Partial<BusinessInfo & { bankDetails?: Partial<BankDetails> }>) => {
      setBusinessProfile((prev) => {
        const next = {
          ...prev,
          ...profile,
          bankDetails: {
            ...prev.bankDetails,
            ...(profile.bankDetails || {}),
          },
        };
        saveToStorage(STORAGE_BUSINESS_KEY, next);
        return next;
      });
    },
    []
  );

  const saveClient = useCallback((client: ClientInfo) => {
    setClients((prev) => {
      const idx = prev.findIndex((c) => c.name.toLowerCase() === client.name.toLowerCase());
      let next: ClientInfo[];
      if (idx >= 0) {
        next = [...prev];
        next[idx] = client;
      } else {
        next = [client, ...prev];
      }
      saveToStorage(STORAGE_CLIENTS_KEY, next);
      return next;
    });
  }, []);

  const updateClient = useCallback((originalName: string, updated: ClientInfo) => {
    const oldNorm = originalName.trim().toLowerCase();
    const oldId = getClientId(originalName);
    const newId = getClientId(updated.name);

    setClients((prev) => {
      const idx = prev.findIndex((c) => c.name.toLowerCase() === oldNorm);
      let next: ClientInfo[];
      if (idx >= 0) {
        next = [...prev];
        next[idx] = updated;
      } else {
        next = [updated, ...prev];
      }
      saveToStorage(STORAGE_CLIENTS_KEY, next);
      return next;
    });

    setInvoices((prev) => {
      const anyMatch = prev.some((inv) => {
        const matchesName = inv.clientName && inv.clientName.trim().toLowerCase() === oldNorm;
        const matchesId = inv.clientId === oldId;
        const matchesDataName = inv.data?.client?.name && inv.data.client.name.trim().toLowerCase() === oldNorm;
        return matchesName || matchesId || matchesDataName;
      });

      if (!anyMatch) return prev;

      const next = prev.map((inv) => {
        const matchesName = inv.clientName && inv.clientName.trim().toLowerCase() === oldNorm;
        const matchesId = inv.clientId === oldId;
        const matchesDataName = inv.data?.client?.name && inv.data.client.name.trim().toLowerCase() === oldNorm;

        if (matchesName || matchesId || matchesDataName) {
          const updatedClientData: ClientInfo = {
            ...(inv.data?.client || {}),
            ...updated,
            name: updated.name,
          };
          const updatedData = recalculate({
            ...inv.data,
            client: updatedClientData,
          });
          return {
            ...inv,
            clientName: updated.name,
            clientId: newId,
            data: updatedData,
            updatedAt: new Date().toISOString(),
          };
        }
        return inv;
      });

      saveToStorage(STORAGE_INVOICES_KEY, next);
      return next;
    });
  }, []);

  const deleteClient = useCallback((clientName: string) => {
    setClients((prev) => {
      const next = prev.filter((c) => c.name.toLowerCase() !== clientName.toLowerCase());
      saveToStorage(STORAGE_CLIENTS_KEY, next);
      return next;
    });
  }, []);

  const saveProduct = useCallback(
    (productInput: Omit<ProductItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): ProductItem => {
      const normalized = normalizeProductItem(productInput);
      setProducts((prev) => {
        const idx = prev.findIndex((p) => p.id === normalized.id);
        let next: ProductItem[];
        if (idx >= 0) {
          next = [...prev];
          next[idx] = { ...prev[idx], ...normalized, createdAt: prev[idx].createdAt };
        } else {
          next = [normalized, ...prev];
        }
        saveToStorage(STORAGE_PRODUCTS_KEY, next);
        return next;
      });
      return normalized;
    },
    []
  );

  const updateProduct = useCallback((id: string, updated: Partial<ProductItem>) => {
    setProducts((prev) => {
      const next = prev.map((p) => {
        if (p.id !== id) return p;
        return normalizeProductItem({
          ...p,
          ...updated,
          id: p.id,
          name: updated.name !== undefined ? updated.name : p.name,
          createdAt: p.createdAt,
        });
      });
      saveToStorage(STORAGE_PRODUCTS_KEY, next);
      return next;
    });
  }, []);

  const deleteProduct = useCallback((id: string) => {
    setProducts((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveToStorage(STORAGE_PRODUCTS_KEY, next);
      return next;
    });
  }, []);

  const exportOfflineBackup = useCallback(() => {
    const backup = {
      version: '2.0-offline',
      exportedAt: new Date().toISOString(),
      businessProfile,
      clients,
      products,
      invoices,
    };
    return JSON.stringify(backup, null, 2);
  }, [businessProfile, clients, products, invoices]);

  const importOfflineBackup = useCallback((json: string): boolean => {
    try {
      const parsed = JSON.parse(json);
      if (!parsed || !Array.isArray(parsed.invoices)) return false;

      const cleanInvoices: InvoiceRecord[] = [];
      for (const inv of parsed.invoices) {
        if (!inv || typeof inv !== 'object' || !inv.data) continue;
        const cleanData = recalculate(inv.data);
        cleanInvoices.push({
          id: String(inv.id || `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
          invoiceNumber: cleanData.invoiceNumber || String(inv.invoiceNumber || 'INV-UNKNOWN'),
          clientName: cleanData.client?.name || String(inv.clientName || 'Unknown Client'),
          clientId: inv.clientId || getClientId(cleanData.client?.name || ''),
          date: cleanData.invoiceDate || String(inv.date || getTodayLocalDateString()),
          total: cleanData.grandTotalRounded,
          status: cleanData.status || inv.status || 'draft',
          themeId: inv.themeId || 'classic',
          data: cleanData,
          createdAt: inv.createdAt || new Date().toISOString(),
          updatedAt: inv.updatedAt || new Date().toISOString(),
        });
      }

      const hasValidProducts = Array.isArray(parsed.products) && parsed.products.length > 0;
      const hasValidClients = Array.isArray(parsed.clients) && parsed.clients.length > 0;
      if (cleanInvoices.length === 0 && !hasValidProducts && !hasValidClients) return false;

      let updatedProfile = businessProfile;
      if (parsed.businessProfile && typeof parsed.businessProfile === 'object') {
        updatedProfile = { ...businessProfile, ...parsed.businessProfile };
        setBusinessProfile(updatedProfile);
        saveToStorage(STORAGE_BUSINESS_KEY, updatedProfile);
      }
      let updatedClients = clients;
      if (Array.isArray(parsed.clients)) {
        updatedClients = parsed.clients;
        setClients(updatedClients);
        saveToStorage(STORAGE_CLIENTS_KEY, updatedClients);
      }
      let updatedProducts = products;
      if (Array.isArray(parsed.products)) {
        updatedProducts = parsed.products
          .filter((p: any) => p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim().length > 0)
          .map((p: any) => normalizeProductItem(p));
        setProducts(updatedProducts);
        saveToStorage(STORAGE_PRODUCTS_KEY, updatedProducts);
      }
      setInvoices(cleanInvoices);
      saveToStorage(STORAGE_INVOICES_KEY, cleanInvoices);
      saveToStorage(STORAGE_SETUP_KEY, true);
      try {
        localStorage.setItem(STORAGE_APP_VERSION_KEY, CURRENT_APP_VERSION);
      } catch {}
      setHasCompletedSetup(true);

      saveSystemMemory(
        {
          invoices: cleanInvoices,
          businessProfile: updatedProfile,
          clients: updatedClients,
          products: updatedProducts,
          hasCompletedSetup: true,
        },
        true
      );
      return true;
    } catch {
      return false;
    }
  }, [businessProfile, clients, products]);

  const resetToDefaultRealData = useCallback(() => {
    const initial = getInitialInvoices();
    setInvoices(initial);
    setBusinessProfile(DEFAULT_BUSINESS_PROFILE);
    setClients(DEFAULT_CLIENTS);
    saveToStorage(STORAGE_INVOICES_KEY, initial);
    saveToStorage(STORAGE_BUSINESS_KEY, DEFAULT_BUSINESS_PROFILE);
    saveToStorage(STORAGE_CLIENTS_KEY, DEFAULT_CLIENTS);
  }, []);

  const completeSetup = useCallback(
    (
      profile: Partial<BusinessInfo & { bankDetails?: Partial<BankDetails> }>,
      options?: { cleanLedger?: boolean; isSkip?: boolean }
    ) => {
      hasJustCompletedSetupRef.current = true;
      const shouldCleanLedger = options?.cleanLedger ?? true;

      const nextBank: BankDetails = {
        bankName: profile.bankDetails?.bankName ?? businessProfile.bankDetails?.bankName ?? '',
        accountName: profile.bankDetails?.accountName ?? businessProfile.bankDetails?.accountName ?? '',
        accountNumber: profile.bankDetails?.accountNumber ?? businessProfile.bankDetails?.accountNumber ?? '',
        ifsc: profile.bankDetails?.ifsc ?? businessProfile.bankDetails?.ifsc ?? '',
        branch: profile.bankDetails?.branch ?? businessProfile.bankDetails?.branch ?? '',
        upiId: profile.bankDetails?.upiId ?? businessProfile.bankDetails?.upiId ?? '',
      };

      const nextProfile: BusinessInfo & { bankDetails: BankDetails } = {
        ...businessProfile,
        ...profile,
        bankDetails: nextBank,
      };

      updateBusinessProfile(profile);

      // In production commercial mode: Skip to Dashboard or fresh setup begins with a 100% clean ledger.
      // Any pre-seeded demo invoices or demo clients are completely purged.
      const realInvoices = shouldCleanLedger ? [] : invoices.filter((inv) => !isDemoInvoice(inv));
      const realClients = shouldCleanLedger ? [] : clients.filter((c) => !isDemoClient(c));
      const realProducts = shouldCleanLedger ? [] : products;

      // Propagate user business profile to remaining non-demo invoices synchronously
      const updatedInvoices = realInvoices.map((inv) => {
        if (!inv?.data) return inv;
        const prevBank = inv.data.bankDetails || businessProfile.bankDetails;
        const invoiceBank: BankDetails = {
          bankName: profile.bankDetails?.bankName ?? prevBank.bankName,
          accountName: profile.bankDetails?.accountName ?? prevBank.accountName,
          accountNumber: profile.bankDetails?.accountNumber ?? prevBank.accountNumber,
          ifsc: profile.bankDetails?.ifsc ?? prevBank.ifsc,
          branch: profile.bankDetails?.branch ?? prevBank.branch,
          upiId: profile.bankDetails?.upiId ?? prevBank.upiId,
        };
        const updatedData = recalculate({
          ...inv.data,
          business: {
            ...inv.data.business,
            ...profile,
          },
          bankDetails: invoiceBank,
        });
        return {
          ...inv,
          data: updatedData,
        };
      });

      setInvoices(updatedInvoices);
      saveToStorage(STORAGE_INVOICES_KEY, updatedInvoices);
      setClients(realClients);
      saveToStorage(STORAGE_CLIENTS_KEY, realClients);
      setProducts(realProducts);
      saveToStorage(STORAGE_PRODUCTS_KEY, realProducts);
      saveToStorage(STORAGE_SETUP_KEY, true);
      try {
        localStorage.setItem(STORAGE_APP_VERSION_KEY, CURRENT_APP_VERSION);
      } catch {}
      setHasCompletedSetup(true);

      saveSystemMemory(
        {
          invoices: updatedInvoices,
          businessProfile: nextProfile,
          clients: realClients,
          products: realProducts,
          hasCompletedSetup: true,
        },
        true
      );
    },
    [businessProfile, clients, products, invoices, updateBusinessProfile]
  );

  const restorePreviousSession = useCallback(async (): Promise<boolean> => {
    try {
      const sysDb = await loadSystemMemory();
      if (!sysDb) return false;

      let cleanInvoices: InvoiceRecord[] = [];
      if (Array.isArray(sysDb.invoices) && sysDb.invoices.length > 0) {
        cleanInvoices = sysDb.invoices
          .filter((inv) => !isDemoInvoice(inv))
          .map((inv) => {
            if (!inv?.data) return inv;
            const cleanData = recalculate(inv.data);
            return {
              ...inv,
              status: cleanData.status,
              total: cleanData.grandTotalRounded,
              data: cleanData,
            };
          });
        setInvoices(cleanInvoices);
        saveToStorage(STORAGE_INVOICES_KEY, cleanInvoices);
      } else {
        setInvoices([]);
        saveToStorage(STORAGE_INVOICES_KEY, []);
      }

      let nextProfile = businessProfile;
      if (sysDb.businessProfile && sysDb.businessProfile.name && !sysDb.businessProfile.name.includes('Apex Infotech')) {
        nextProfile = {
          ...businessProfile,
          ...sysDb.businessProfile,
          bankDetails: {
            ...businessProfile.bankDetails,
            ...(sysDb.businessProfile?.bankDetails || {}),
          },
        };
        setBusinessProfile(nextProfile);
        saveToStorage(STORAGE_BUSINESS_KEY, nextProfile);
      }

      let cleanClients: ClientInfo[] = [];
      if (Array.isArray(sysDb.clients) && sysDb.clients.length > 0) {
        cleanClients = sysDb.clients.filter((c) => !isDemoClient(c));
        setClients(cleanClients);
        saveToStorage(STORAGE_CLIENTS_KEY, cleanClients);
      } else {
        setClients([]);
        saveToStorage(STORAGE_CLIENTS_KEY, []);
      }

      let cleanProducts: ProductItem[] = [];
      if (Array.isArray(sysDb.products) && sysDb.products.length > 0) {
        cleanProducts = sysDb.products
          .filter((p) => p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim().length > 0)
          .map((p) => normalizeProductItem(p));
        setProducts(cleanProducts);
        saveToStorage(STORAGE_PRODUCTS_KEY, cleanProducts);
      } else {
        setProducts([]);
        saveToStorage(STORAGE_PRODUCTS_KEY, []);
      }

      if (sysDb.themeSettings) {
        try {
          if (sysDb.themeSettings.currentThemeId) {
            localStorage.setItem('invoice-theme-settings', JSON.stringify({ themeId: sysDb.themeSettings.currentThemeId }));
          }
          if (sysDb.themeSettings.optionsByTheme) {
            localStorage.setItem('invoice-theme-options-map', JSON.stringify(sysDb.themeSettings.optionsByTheme));
          }
          if (sysDb.themeSettings.presets) {
            localStorage.setItem('invoice-theme-presets', JSON.stringify(sysDb.themeSettings.presets));
          }
          if (sysDb.themeSettings.clientDefaults) {
            localStorage.setItem('invoice-client-theme-defaults', JSON.stringify(sysDb.themeSettings.clientDefaults));
          }
          window.dispatchEvent(
            new CustomEvent(SYSTEM_MEMORY_HYDRATED_EVENT, {
              detail: { themeSettings: sysDb.themeSettings },
            })
          );
        } catch {
          // ignore
        }
      }

      if (sysDb.sequenceCounters) {
        try {
          localStorage.setItem(STORAGE_SEQUENCE_COUNTERS_KEY, JSON.stringify(sysDb.sequenceCounters));
        } catch {}
      }

      saveToStorage(STORAGE_SETUP_KEY, true);
      try {
        localStorage.setItem(STORAGE_APP_VERSION_KEY, CURRENT_APP_VERSION);
      } catch {}
      setAppliedSyncHydration(true);
      setHasCompletedSetup(true);

      saveSystemMemory(
        {
          invoices: cleanInvoices,
          businessProfile: nextProfile,
          clients: cleanClients,
          products: cleanProducts,
          hasCompletedSetup: true,
          themeSettings: sysDb.themeSettings,
          sequenceCounters: sysDb.sequenceCounters || getStoredSequenceCounters(),
        },
        true
      );
      return true;
    } catch (e) {
      console.error('Failed to restore session:', e);
      return false;
    }
  }, [businessProfile]);

  const reopenSetup = useCallback(() => {
    manualResetRef.current = true;
    try {
      localStorage.removeItem(STORAGE_SETUP_KEY);
      localStorage.removeItem(STORAGE_APP_VERSION_KEY);
    } catch {
      // ignore
    }
    setHasCompletedSetup(false);
  }, []);

  const value: InvoiceContextValue = {
    invoices,
    businessProfile,
    clients,
    products,
    activeInvoiceId,
    setActiveInvoiceId,
    getInvoice,
    createInvoice,
    createMonthlyInvoice,
    getClientInvoices,
    getClientMetrics,
    updateInvoice,
    deleteInvoice,
    duplicateInvoice,
    updateBusinessProfile,
    saveClient,
    updateClient,
    deleteClient,
    saveProduct,
    updateProduct,
    deleteProduct,
    exportOfflineBackup,
    importOfflineBackup,
    resetToDefaultRealData,
    hasCompletedSetup,
    isHydratingMemory,
    completeSetup,
    reopenSetup,
    restorePreviousSession,
  };

  return <InvoiceContext.Provider value={value}>{children}</InvoiceContext.Provider>;
};

export function useInvoices() {
  const ctx = useContext(InvoiceContext);
  if (!ctx) throw new Error('useInvoices must be used within InvoiceProvider');
  return ctx;
}
