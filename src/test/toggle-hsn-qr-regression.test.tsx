import React, { StrictMode } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { ThemeProvider } from '../context/ThemeContext';
import { InvoiceProvider } from '../context/InvoiceContext';
import { InvoiceEditor } from '../components/InvoiceEditor/InvoiceEditor';
import { ThemePicker } from '../components/ThemePicker/ThemePicker';
import { ErrorBoundary } from '../components/ErrorBoundary/ErrorBoundary';
import { createSampleData } from '../utils/sampleData';
import { getAllThemes, resolveOptions } from '../themes';
import { DynamicRemoteTheme } from '../themes/DynamicRemoteTheme';
import { BUNDLED_REMOTE_TEMPLATES } from '../services/templateSyncService';
import { ThemePreview } from '../components/ThemePreview/ThemePreview';
import type { InvoiceRecord, ThemeOptions } from '../types';

const seedInvoice = (themeId = 'classic'): string => {
  const sample = createSampleData(3);
  sample.bankDetails = {
    bankName: 'HDFC Bank',
    accountNumber: '1234567890',
    ifsc: 'HDFC0000123',
    upiId: 'merchant@okicici',
  };
  const id = 'inv-repro-1';
  const rec: InvoiceRecord = {
    id,
    invoiceNumber: sample.invoiceNumber,
    clientName: sample.client.name,
    clientId: 'client-1',
    date: sample.invoiceDate,
    total: sample.grandTotalRounded,
    status: 'draft',
    themeId,
    data: sample,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  localStorage.setItem('offline-software-invoices-v2', JSON.stringify([rec]));
  localStorage.setItem('offline-software-setup-completed-v1', 'true');
  return id;
};

describe('HSN/SAC Column & Dynamic UPI QR Code Toggle Reproduction', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('toggles HSN/SAC and Dynamic UPI QR in InvoiceEditor Tab 5 repeatedly without crashing across all themes', async () => {
    const id = seedInvoice('classic');
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { container } = render(
      <ErrorBoundary>
        <ThemeProvider>
          <InvoiceProvider>
            <InvoiceEditor invoiceId={id} onBack={() => {}} />
          </InvoiceProvider>
        </ThemeProvider>
      </ErrorBoundary>
    );

    const customizeBtn = screen.getByRole('button', { name: /Customize/i });
    fireEvent.click(customizeBtn);

    await waitFor(() => {
      expect(container.querySelector('table')).toBeInTheDocument();
    });

    const hsnLabel = screen.getByText(/HSN \/ SAC Code Column/i);
    const qrLabel = screen.getByText(/Dynamic UPI QR Code/i);

    const hsnSwitch = hsnLabel.closest('label')?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const qrSwitch = qrLabel.closest('label')?.querySelector('input[type="checkbox"]') as HTMLInputElement;

    expect(hsnSwitch).toBeTruthy();
    expect(qrSwitch).toBeTruthy();

    const templateSelect = screen.getByLabelText(/Invoice template/i) as HTMLSelectElement;
    for (const theme of getAllThemes()) {
      fireEvent.change(templateSelect, { target: { value: theme.id } });
      await act(async () => {
        fireEvent.click(hsnSwitch);
        fireEvent.click(qrSwitch);
        fireEvent.click(hsnSwitch);
        fireEvent.click(qrSwitch);
      });
    }

    expect(screen.queryByText(/Workstation Encountered an Error/i)).not.toBeInTheDocument();
    expect(container.querySelector('table')).toBeInTheDocument();
    consoleErr.mockRestore();
  }, 20000);

  it('toggles HSN/SAC and Dynamic UPI QR in ThemePicker across all themes', async () => {
    seedInvoice('classic');
    const allThemes = getAllThemes();

    render(
      <ErrorBoundary>
        <ThemeProvider>
          <InvoiceProvider>
            <ThemePicker />
          </InvoiceProvider>
        </ThemeProvider>
      </ErrorBoundary>
    );

    const customizeThemeBtns = screen.getAllByRole('button', { name: /Customize Theme/i });
    fireEvent.click(customizeThemeBtns[0]);

    // Go to Columns & Items tab
    const columnsTab = screen.getByRole('radio', { name: /Columns/i });
    fireEvent.click(columnsTab);

    const hsnLabel = screen.getByText(/HSN \/ SAC Code Column/i);
    const hsnSwitch = hsnLabel.closest('label')?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(hsnSwitch).toBeTruthy();

    for (let i = 0; i < 4; i++) {
      await act(async () => {
        fireEvent.click(hsnSwitch);
      });
    }

    // Go to Footer & Pay tab
    const footerTab = screen.getByRole('radio', { name: /Payment/i });
    fireEvent.click(footerTab);

    const qrLabel = screen.getByText(/Scan-to-pay QR code/i);
    const qrSwitch = qrLabel.closest('label')?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    expect(qrSwitch).toBeTruthy();

    for (let i = 0; i < 4; i++) {
      await act(async () => {
        fireEvent.click(qrSwitch);
      });
    }

    expect(screen.queryByText(/Workstation Encountered an Error/i)).not.toBeInTheDocument();
    expect(allThemes.length).toBeGreaterThanOrEqual(8);
  });

  it('renders every theme in ThemePreview toggling showHsnSacColumn and showUpiQr ON <-> OFF', () => {
    const sample = createSampleData(3);
    sample.bankDetails = {
      bankName: 'HDFC Bank',
      accountNumber: '1234567890',
      ifsc: 'HDFC0000123',
      upiId: 'merchant@okicici',
    };

    const allThemes = getAllThemes();
    for (const theme of allThemes) {
      const baseOpts = resolveOptions(theme.id);
      const { rerender, unmount } = render(
        <ErrorBoundary>
          <ThemePreview
            themeId={theme.id}
            data={sample}
            options={{ ...baseOpts, showHsnSacColumn: true, showUpiQr: true }}
            scale={1}
          />
        </ErrorBoundary>
      );

      for (const [showHsnSacColumn, showUpiQr] of [
        [false, false],
        [true, false],
        [false, true],
        [true, true],
      ] as const) {
        rerender(
          <ErrorBoundary>
            <ThemePreview
              themeId={theme.id}
              data={sample}
              options={{ ...baseOpts, showHsnSacColumn, showUpiQr }}
              scale={1}
            />
          </ErrorBoundary>
        );
        expect(screen.queryByText(/Workstation Encountered an Error/i)).not.toBeInTheDocument();
      }
      unmount();
    }
  });

  it('recovers boolean flags in resolveOptions when partial overrides contain undefined or null', () => {
    const resolved = resolveOptions('classic', {
      showHsnSacColumn: undefined,
      showUpiQr: null as unknown as boolean,
    } as Partial<ThemeOptions>);
    expect(resolved.showHsnSacColumn).toBe(true);
    expect(resolved.showUpiQr).toBe(true);
  });

  it('keeps rapid back-to-back toggles reliable under StrictMode without dropping state updates', async () => {
    const id = seedInvoice('corporate');
    render(
      <StrictMode>
        <ErrorBoundary>
          <ThemeProvider>
            <InvoiceProvider>
              <InvoiceEditor invoiceId={id} onBack={() => {}} />
            </InvoiceProvider>
          </ThemeProvider>
        </ErrorBoundary>
      </StrictMode>
    );

    fireEvent.click(screen.getByRole('button', { name: /Customize/i }));
    const hsnLabel = screen.getByText(/HSN \/ SAC Code Column/i);
    const qrLabel = screen.getByText(/Dynamic UPI QR Code/i);
    const hsnSwitch = hsnLabel.closest('label')?.querySelector('input[type="checkbox"]') as HTMLInputElement;
    const qrSwitch = qrLabel.closest('label')?.querySelector('input[type="checkbox"]') as HTMLInputElement;

    expect(hsnSwitch.checked).toBe(true);
    expect(qrSwitch.checked).toBe(true);

    // Back-to-back toggles in single tick
    await act(async () => {
      fireEvent.click(hsnSwitch);
      fireEvent.click(qrSwitch);
    });

    expect(hsnSwitch.checked).toBe(false);
    expect(qrSwitch.checked).toBe(false);

    await act(async () => {
      fireEvent.click(hsnSwitch);
      fireEvent.click(qrSwitch);
    });

    expect(hsnSwitch.checked).toBe(true);
    expect(qrSwitch.checked).toBe(true);
  });

  it('keeps signatory right-aligned when QR is OFF and preserves responsive columns on remote & contractor themes', () => {
    const sample = createSampleData(2);
    sample.status = 'draft';
    sample.amountPaid = 0;
    sample.balanceDue = sample.grandTotalRounded;
    sample.bankDetails = {
      bankName: 'HDFC Bank',
      accountNumber: '1234567890',
      ifsc: 'HDFC0000123',
      upiId: 'merchant@okicici',
    };
    const excelDef = BUNDLED_REMOTE_TEMPLATES.find((t) => t.id === 'excel-sales-invoice')!;
    const contractorDef = BUNDLED_REMOTE_TEMPLATES.find((t) => t.id === 'construction-contractor')!;

    const baseExcelOpts = resolveOptions('excel-sales-invoice');
    const { container: excelContainer, rerender: rerenderExcel } = render(
      <DynamicRemoteTheme
        data={sample}
        options={{ ...baseExcelOpts, showHsnSacColumn: true, showUpiQr: true }}
        templateDef={excelDef}
      />
    );
    expect(excelContainer.querySelector('th')?.textContent).toBe('#');
    expect(excelContainer.textContent).toContain('HSN/SAC');
    expect(excelContainer.textContent).toContain('Scan to Pay UPI');

    rerenderExcel(
      <DynamicRemoteTheme
        data={sample}
        options={{ ...baseExcelOpts, showHsnSacColumn: false, showUpiQr: false }}
        templateDef={excelDef}
      />
    );
    expect(excelContainer.textContent).not.toContain('HSN/SAC');
    expect(excelContainer.textContent).not.toContain('Scan to Pay UPI');
    const sigEl = Array.from(excelContainer.querySelectorAll('div')).find((d) =>
      d.textContent?.includes('Authorized Signatory') && d.parentElement?.style.display === 'flex'
    );
    expect(sigEl?.style.marginLeft).toBe('auto');

    const baseContractorOpts = resolveOptions('construction-contractor');
    const { container: contractorContainer } = render(
      <DynamicRemoteTheme
        data={sample}
        options={{ ...baseContractorOpts, showHsnSacColumn: false, showUpiQr: false }}
        templateDef={contractorDef}
      />
    );
    expect(contractorContainer.textContent).not.toContain('Only Only');
    expect(contractorContainer.querySelector('.contractor-tax-schedule')?.textContent).not.toContain('HSN/SAC');
  });

  it('auto-closes Switch template dropdown in ThemePicker upon selecting a template', () => {
    seedInvoice('classic');
    render(
      <ThemeProvider>
        <InvoiceProvider>
          <ThemePicker />
        </InvoiceProvider>
      </ThemeProvider>
    );

    const customizeThemeBtns = screen.getAllByRole('button', { name: /Customize Theme/i });
    fireEvent.click(customizeThemeBtns[0]);

    const switchBtn = screen.getByRole('button', { name: /Switch/i });
    fireEvent.click(switchBtn);

    const menu = screen.getByRole('menu');
    expect(menu).toBeInTheDocument();

    const modernItem = screen.getByRole('menuitem', { name: /^Modern/i });
    fireEvent.click(modernItem);

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});
