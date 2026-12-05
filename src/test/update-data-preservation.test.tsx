import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import * as systemStorage from '../services/systemStorage';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { InvoiceProvider, useInvoices } from '../context/InvoiceContext';
import type { SystemStorageDatabase } from '../services/systemStorage';

function makeSavedDatabase(): SystemStorageDatabase {
  const sampleInvoiceData = {
    invoiceNumber: 'INV-042',
    invoiceDate: '2026-12-01',
    dueDate: '2026-12-15',
    business: {
      name: 'Knot8 Technologies',
      email: 'billing@knot8.in',
      phone: '+917249002129',
      address: '101 Tech Park',
      city: 'Pune',
      state: 'Maharashtra (27)',
      pincode: '411001',
      gstin: '27AAFCK1234A1Z5',
      pan: 'AAFCK1234A',
      region: 'IN' as const,
      taxType: 'gst' as const,
    },
    client: {
      name: 'Acme Industries',
      address: '42 Industrial Area',
      city: 'Mumbai',
      state: 'Maharashtra (27)',
      pincode: '400001',
      gstin: '27AABCA1234B1Z2',
      email: 'accounts@acme.in',
      phone: '+919876543210',
    },
    bankDetails: {
      bankName: 'HDFC Bank',
      accountName: 'Knot8 Technologies',
      accountNumber: '502000123456',
      ifsc: 'HDFC0001234',
      branch: 'Pune Main',
      upiId: 'knot8@hdfcbank',
    },
    items: [
      {
        id: 'item-1',
        description: 'Cloud Billing Suite',
        hsn: '998314',
        qty: 2,
        unit: 'Nos',
        rate: 15000,
        discountPercent: 0,
        discountAmount: 0,
        taxableValue: 30000,
        taxRate: 18,
        cgst: 2700,
        sgst: 2700,
        igst: 0,
        lineTotal: 35400,
      },
    ],
    subTotal: 30000,
    totalDiscount: 0,
    totalTaxable: 30000,
    totalCgst: 2700,
    totalSgst: 2700,
    totalIgst: 0,
    totalTax: 5400,
    roundOff: 0,
    grandTotal: 35400,
    grandTotalRounded: 35400,
    amountInWords: 'INR Thirty Five Thousand Four Hundred Only',
    isInterState: false,
    amountPaid: 0,
    balanceDue: 35400,
    status: 'pending' as const,
    notes: 'Preserve across upgrades',
    terms: 'Net 15',
  };

  return {
    invoices: [
      {
        id: 'inv-42',
        invoiceNumber: 'INV-042',
        clientName: 'Acme Industries',
        clientId: 'acme-industries',
        date: '2026-12-01',
        total: 35400,
        status: 'pending',
        themeId: 'modern',
        data: sampleInvoiceData as any,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    businessProfile: {
      ...sampleInvoiceData.business,
      bankDetails: sampleInvoiceData.bankDetails,
    },
    clients: [sampleInvoiceData.client],
    products: [
      {
        id: 'prod-1',
        name: 'Cloud Billing Suite',
        description: 'Annual enterprise license',
        hsn: '998314',
        unit: 'Nos',
        defaultQty: 1,
        rate: 15000,
        discountPercent: 0,
        taxRate: 18,
        category: 'Software',
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    ],
    hasCompletedSetup: true,
    sequenceCounters: { 'INV-': 42 },
    themeSettings: {
      currentThemeId: 'modern',
      optionsByTheme: {
        modern: {
          showHsnSacColumn: false,
          showUpiQr: true,
          accentColor: '#123456',
        },
      },
      presets: [
        {
          id: 'preset-1',
          name: 'Corporate Brand',
          themeId: 'modern',
          options: { showHsnSacColumn: false, showUpiQr: true } as any,
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      clientDefaults: {
        'acme-industries': 'corporate',
      },
    },
    updatedAt: '2026-12-01T10:00:00.000Z',
    version: 2,
  };
}

const WorkstationProbe: React.FC = () => {
  const {
    hasCompletedSetup,
    invoices,
    businessProfile,
    clients,
    products,
  } = useInvoices();
  const { currentThemeId, options, presets, clientDefaults } = useTheme();

  return (
    <div>
      <div data-testid="setup-status">{hasCompletedSetup ? 'completed' : 'needs-setup'}</div>
      <div data-testid="biz-name">{businessProfile.name}</div>
      <div data-testid="invoice-count">{invoices.length}</div>
      <div data-testid="first-invoice-num">{invoices[0]?.invoiceNumber || ''}</div>
      <div data-testid="client-count">{clients.length}</div>
      <div data-testid="product-count">{products.length}</div>
      <div data-testid="theme-id">{currentThemeId}</div>
      <div data-testid="hsn-flag">{String(options.showHsnSacColumn)}</div>
      <div data-testid="qr-flag">{String(options.showUpiQr)}</div>
      <div data-testid="preset-count">{presets.length}</div>
      <div data-testid="client-default">{clientDefaults['acme-industries'] || ''}</div>
    </div>
  );
};

describe('Update Data Preservation & Seamless Auto-Hydration', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    delete (window as unknown as { invoiceDesktop?: unknown }).invoiceDesktop;
  });

  afterEach(() => {
    delete (window as unknown as { invoiceDesktop?: unknown }).invoiceDesktop;
  });

  it('synchronously bypasses SetupScreen and restores full business data + themes via Electron IPC even when localStorage is empty', async () => {
    const savedDb = makeSavedDatabase();
    const saveSpy = vi.spyOn(systemStorage, 'saveSystemMemory');

    (window as unknown as { invoiceDesktop?: unknown }).invoiceDesktop = {
      isDesktop: true,
      platform: 'win32',
      appVersion: '1.5.3',
      getSystemMemorySync: () => savedDb,
    };

    render(
      <ThemeProvider>
        <InvoiceProvider>
          <WorkstationProbe />
        </InvoiceProvider>
      </ThemeProvider>
    );

    // Must never render SetupScreen on frame 1
    expect(screen.getByTestId('setup-status').textContent).toBe('completed');
    expect(screen.getByTestId('biz-name').textContent).toBe('Knot8 Technologies');
    expect(screen.getByTestId('invoice-count').textContent).toBe('1');
    expect(screen.getByTestId('first-invoice-num').textContent).toBe('INV-042');
    expect(screen.getByTestId('client-count').textContent).toBe('1');
    expect(screen.getByTestId('product-count').textContent).toBe('1');
    expect(screen.getByTestId('theme-id').textContent).toBe('modern');
    expect(screen.getByTestId('hsn-flag').textContent).toBe('false');
    expect(screen.getByTestId('qr-flag').textContent).toBe('true');
    expect(screen.getByTestId('preset-count').textContent).toBe('1');
    expect(screen.getByTestId('client-default').textContent).toBe('corporate');

    // Ensure Render #1 stale empty closure NEVER overwrote persistent disk memory
    const emptyOverwrites = saveSpy.mock.calls.filter(
      ([payload]) => payload.invoices.length === 0 || payload.businessProfile.name === 'My Business'
    );
    expect(emptyOverwrites).toHaveLength(0);

    // LocalStorage cache is repopulated seamlessly
    expect(localStorage.getItem('offline-software-setup-completed-v1')).toBe('true');
    expect(JSON.parse(localStorage.getItem('invoice-sequence-counters') || '{}')['INV-']).toBe(42);
  });

  it('restores complete data and bypasses setup via async loadSystemMemory when localStorage was wiped on another origin', async () => {
    const savedDb = makeSavedDatabase();
    vi.spyOn(systemStorage, 'loadSystemMemory').mockResolvedValue(savedDb);
    const saveSpy = vi.spyOn(systemStorage, 'saveSystemMemory');

    render(
      <ThemeProvider>
        <InvoiceProvider>
          <WorkstationProbe />
        </InvoiceProvider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('setup-status').textContent).toBe('completed');
    });

    expect(screen.getByTestId('biz-name').textContent).toBe('Knot8 Technologies');
    expect(screen.getByTestId('first-invoice-num').textContent).toBe('INV-042');
    expect(screen.getByTestId('client-count').textContent).toBe('1');
    expect(screen.getByTestId('product-count').textContent).toBe('1');
    expect(screen.getByTestId('theme-id').textContent).toBe('modern');
    expect(screen.getByTestId('hsn-flag').textContent).toBe('false');
    expect(screen.getByTestId('preset-count').textContent).toBe('1');
    expect(screen.getByTestId('client-default').textContent).toBe('corporate');

    const emptyOverwrites = saveSpy.mock.calls.filter(
      ([payload]) => payload.invoices.length === 0 || payload.businessProfile.name === 'My Business'
    );
    expect(emptyOverwrites).toHaveLength(0);
  });

  it('keeps genuine first-time installs on SetupScreen when neither localStorage nor system memory exists', async () => {
    vi.spyOn(systemStorage, 'loadSystemMemory').mockResolvedValue(null);

    render(
      <ThemeProvider>
        <InvoiceProvider>
          <WorkstationProbe />
        </InvoiceProvider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('setup-status').textContent).toBe('needs-setup');
    });
  });
});
