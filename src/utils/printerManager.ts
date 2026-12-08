import { PrinterSettings, PrintPageSetup } from '../types';
import {
  PAPER_SIZE_SPECS,
  calculatePrintPageStyles,
  getEffectivePageSetup
} from './printSetupHelper';
import { triggerDirectPrint } from './printPortal';

const PRINTER_STORAGE_KEY = 'falcon_printer_settings_v1';
const PRINTER_EVENT_NAME = 'falcon-printer-settings-updated';
const PAGE_SETUP_STORAGE_KEY = 'falcon_print_page_setup_v2';
const PAGE_SETUP_EVENT_NAME = 'falcon-print-page-setup-updated';

// Common BLE GATT thermal printer service & write characteristic UUIDs (PT-210, Xprinter, MPT-II, ISSC)
const BLE_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '00001101-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455'
];

let activeBleDevice: any = null;
let activeBleCharacteristic: any = null;

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  connectionType: 'bluetooth',
  paperSize: '80mm',
  printerName: 'Falcon Thermal ESC/POS (80mm/58mm)',
  wifiIpAddress: '192.168.1.100',
  wifiPort: 9100,
  bluetoothDeviceName: 'PT-210 Mobile Bluetooth Printer',
  bluetoothPaired: true,
  bluetoothDeviceId: 'BT-THERMAL-5801',
  wiredPortName: 'USB001 / Direct ESC/POS Driver',
  autoPrintOnSale: false,
  printCopies: 1,
  includeLogo: true,
  includeUrduAmount: true,
  footerNote: 'Shukriya! Falcon Rod Maker · Gujrat Industrial Zone',
  orientation: 'portrait',
  margins: 'normal',
  scale: 100,
  colorMode: 'color',
  includeSignatures: true,
  includeTimestamp: true,
  includePageNumbers: true,
  includeQrCode: true
};

/**
 * Retrieve saved printer settings from localStorage
 */
export function getPrinterSettings(): PrinterSettings {
  try {
    const raw = localStorage.getItem(PRINTER_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_PRINTER_SETTINGS, ...parsed };
  } catch (err) {
    console.error('Error reading printer settings from localStorage', err);
    return { ...DEFAULT_PRINTER_SETTINGS };
  }
}

/**
 * Persist updated printer settings and keep print page setup synchronized
 */
export function savePrinterSettings(updated: Partial<PrinterSettings>): PrinterSettings {
  const current = getPrinterSettings();
  const next: PrinterSettings = { ...current, ...updated };

  try {
    localStorage.setItem(PRINTER_STORAGE_KEY, JSON.stringify(next));
  } catch (err) {
    console.error('Error saving printer settings', err);
  }

  // Keep falcon_print_page_setup_v2 synchronized with shared layout fields
  try {
    const pageRaw = localStorage.getItem(PAGE_SETUP_STORAGE_KEY);
    const currentPage = pageRaw ? JSON.parse(pageRaw) : {};
    const syncedPage = {
      ...currentPage,
      paperSize: next.paperSize,
      orientation: next.orientation || currentPage.orientation || 'portrait',
      margins: next.margins || currentPage.margins || 'normal',
      scale: next.scale ?? currentPage.scale ?? 100,
      colorMode: next.colorMode || currentPage.colorMode || 'color',
      includeLogo: next.includeLogo ?? true,
      includeUrduAmount: next.includeUrduAmount ?? true,
      includeSignatures: next.includeSignatures ?? true,
      includeTimestamp: next.includeTimestamp ?? true,
      includePageNumbers: next.includePageNumbers ?? true,
      includeQrCode: next.includeQrCode ?? true,
      showWatermark: next.showWatermark ?? false,
      customWidthMm: next.customWidthMm ?? currentPage.customWidthMm,
      customHeightMm: next.customHeightMm ?? currentPage.customHeightMm,
      customMarginMm: next.customMarginMm ?? currentPage.customMarginMm,
      printCopies: next.printCopies || 1,
      footerNote: next.footerNote || currentPage.footerNote || DEFAULT_PRINTER_SETTINGS.footerNote
    };
    localStorage.setItem(PAGE_SETUP_STORAGE_KEY, JSON.stringify(syncedPage));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(PAGE_SETUP_EVENT_NAME, { detail: syncedPage }));
    }
  } catch (_) {}

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PRINTER_EVENT_NAME, { detail: next }));
  }

  return next;
}

/**
 * Subscribe to printer configuration updates in React components
 */
export function subscribeToPrinterSettings(callback: (settings: PrinterSettings) => void): () => void {
  const handler = () => {
    callback(getPrinterSettings());
  };
  if (typeof window !== 'undefined') {
    window.addEventListener(PRINTER_EVENT_NAME, handler);
    window.addEventListener('storage', handler);
  }
  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(PRINTER_EVENT_NAME, handler);
      window.removeEventListener('storage', handler);
    }
  };
}

/**
 * Returns whether an active Web Bluetooth GATT write session is currently connected
 */
export function hasActiveBluetoothGattSession(): boolean {
  return Boolean(activeBleDevice?.gatt?.connected && activeBleCharacteristic);
}

async function resolveBleWritableCharacteristic(device: any): Promise<any | null> {
  if (!device?.gatt) return null;
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  for (const serviceUuid of BLE_PRINTER_SERVICES) {
    try {
      const service = await server.getPrimaryService(serviceUuid);
      const chars = await service.getCharacteristics();
      const writable = chars.find(
        (c: any) => c.properties?.writeWithoutResponse || c.properties?.write
      );
      if (writable) return writable;
    } catch (_) {
      // Try next known thermal printer UUID
    }
  }
  try {
    const allServices = await server.getPrimaryServices();
    for (const svc of allServices) {
      const chars = await svc.getCharacteristics();
      const writable = chars.find(
        (c: any) => c.properties?.writeWithoutResponse || c.properties?.write
      );
      if (writable) return writable;
    }
  } catch (_) {}
  return null;
}

/**
 * Encodes plain-text lines into standard ESC/POS hardware command bytes (ASCII + Cut)
 */
export function buildEscPosBytes(text: string, options?: { copies?: number; title?: string }): Uint8Array {
  const copies = Math.max(1, Math.min(3, options?.copies || 1));
  const encoder = new TextEncoder();
  const chunks: number[] = [];

  const pushBytes = (...bytes: number[]) => {
    for (const b of bytes) chunks.push(b);
  };

  for (let c = 0; c < copies; c++) {
    // ESC @ (Initialize printer)
    pushBytes(0x1b, 0x40);
    // ESC a 0 (Left align)
    pushBytes(0x1b, 0x61, 0x00);

    const sanitizedLines = text
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map(line =>
        // Strip non-ASCII Urdu/emoji glyphs cleanly for standard ASCII/CP437 thermal firmware
        line.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+$/g, '')
      );

    sanitizedLines.forEach((line, idx) => {
      if (idx === 0) {
        // Center + Double-height bold title
        pushBytes(0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01, 0x1d, 0x21, 0x01);
        const encoded = encoder.encode(line);
        encoded.forEach(b => chunks.push(b));
        pushBytes(0x0a, 0x1d, 0x21, 0x00, 0x1b, 0x45, 0x00, 0x1b, 0x61, 0x00);
      } else {
        const encoded = encoder.encode(line);
        encoded.forEach(b => chunks.push(b));
        pushBytes(0x0a);
      }
    });

    // Feed 3 lines & partial cut (GS V 66 0)
    pushBytes(0x1b, 0x64, 0x03, 0x1d, 0x56, 0x42, 0x00);
  }

  return new Uint8Array(chunks);
}

/**
 * Writes raw ESC/POS bytes to the paired Web Bluetooth thermal printer characteristic
 */
export async function printEscPosOverBluetooth(
  text: string,
  options?: { copies?: number; title?: string }
): Promise<{ success: boolean; error?: string }> {
  if (!activeBleDevice) {
    return {
      success: false,
      error: 'No live BLE GATT session active. Pair via "Scan & Pair Bluetooth" in Settings, or use Print Now (OS Spooler).'
    };
  }

  try {
    if (!activeBleCharacteristic || !activeBleDevice.gatt?.connected) {
      activeBleCharacteristic = await resolveBleWritableCharacteristic(activeBleDevice);
    }

    if (!activeBleCharacteristic) {
      return {
        success: false,
        error: 'Connected Bluetooth device does not expose a writable ESC/POS characteristic. Use Print Now (OS Spooler).'
      };
    }

    const payload = buildEscPosBytes(text, options);
    const chunkSize = 100;
    for (let offset = 0; offset < payload.length; offset += chunkSize) {
      const slice = payload.slice(offset, offset + chunkSize);
      if (activeBleCharacteristic.properties?.writeWithoutResponse) {
        await activeBleCharacteristic.writeValueWithoutResponse(slice);
      } else {
        await activeBleCharacteristic.writeValue(slice);
      }
      await new Promise(resolve => setTimeout(resolve, 25));
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Bluetooth GATT write failed. Use Print Now (OS Spooler).'
    };
  }
}

/**
 * Request Bluetooth device pairing via Web Bluetooth API (if supported)
 */
export async function scanAndConnectBluetooth(): Promise<{
  success: boolean;
  mode?: 'ble-gatt' | 'os-spooler';
  name?: string;
  id?: string;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !(navigator as any).bluetooth) {
    const fallbackName = 'PT-210 Mobile ESC/POS (OS Print Spooler)';
    const fallbackId = 'BT-OS-SPOOLER';
    savePrinterSettings({
      connectionType: 'bluetooth',
      bluetoothDeviceName: fallbackName,
      bluetoothDeviceId: fallbackId,
      bluetoothPaired: true
    });
    return {
      success: true,
      mode: 'os-spooler',
      name: fallbackName,
      id: fallbackId
    };
  }

  try {
    const navBt = (navigator as any).bluetooth;
    const device = await navBt.requestDevice({
      acceptAllDevices: true,
      optionalServices: BLE_PRINTER_SERVICES
    });

    const devName = device.name || 'Bluetooth Thermal Printer';
    const devId = device.id || 'BT-' + Date.now();

    activeBleDevice = device;
    activeBleCharacteristic = await resolveBleWritableCharacteristic(device).catch(() => null);

    savePrinterSettings({
      connectionType: 'bluetooth',
      bluetoothDeviceName: devName,
      bluetoothDeviceId: devId,
      bluetoothPaired: true
    });

    return {
      success: true,
      mode: activeBleCharacteristic ? 'ble-gatt' : 'os-spooler',
      name: devName,
      id: devId
    };
  } catch (err: any) {
    if (err.name === 'NotFoundError' || err.name === 'SecurityError') {
      return { success: false, error: 'Bluetooth device selection was cancelled or blocked by browser permissions.' };
    }
    return { success: false, error: err.message || 'Bluetooth connection failed.' };
  }
}

/**
 * Validates Wi-Fi TCP/IP printer host & port formatting
 */
export function validateWifiPrinterEndpoint(ip: string, port: number): { valid: boolean; reason?: string } {
  const cleanIp = (ip || '').trim();
  const ipv4Regex = /^(25[0-5]|2[0-4]\d|[01]?\d\d?)(\.(25[0-5]|2[0-4]\d|[01]?\d\d?)){3}$/;
  if (!cleanIp || (!ipv4Regex.test(cleanIp) && !/^[a-zA-Z0-9.-]+$/.test(cleanIp))) {
    return { valid: false, reason: 'Enter a valid local IPv4 address (e.g. 192.168.1.100) or printer hostname.' };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, reason: 'TCP port must be between 1 and 65535 (standard ESC/POS raw port is 9100).' };
  }
  return { valid: true };
}

/**
 * Trigger a real hardware Test Print ticket formatted for the selected connection and paper size
 */
export function runTestPrint(
  settings?: PrinterSettings,
  companyName: string = 'Falcon Rod Maker',
  customSetup?: Partial<PrintPageSetup>
): { success: boolean } {
  const conf = settings || getPrinterSettings();
  const effectiveSetup = { ...getEffectivePageSetup(), ...conf, ...customSetup };
  const styles = calculatePrintPageStyles(effectiveSetup);
  const spec = PAPER_SIZE_SPECS[effectiveSetup.paperSize] || PAPER_SIZE_SPECS.a4;
  const isSheet = spec.category === 'sheet';
  const isLandscape = styles.effectiveOrientation === 'landscape';
  const copies = Math.max(1, Math.min(3, effectiveSetup.printCopies || 1));

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB');
  const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  let connectionDetails = '';
  if (conf.connectionType === 'wifi') {
    connectionDetails = `WI-FI NETWORK (IP: ${conf.wifiIpAddress || '192.168.1.100'}:${conf.wifiPort || 9100})`;
  } else if (conf.connectionType === 'bluetooth') {
    connectionDetails = `BLUETOOTH WIRELESS (${conf.bluetoothDeviceName || 'PT-210 Mobile Printer'})`;
  } else {
    connectionDetails = `WIRED USB / SPOOLER (${conf.wiredPortName || 'USB001'})`;
  }

  const escPosText = [
    companyName.toUpperCase(),
    'HARDWARE CALIBRATION & TEST TICKET',
    '--------------------------------',
    `PAPER   : ${spec.name}`,
    `ORIENT  : ${styles.effectiveOrientation.toUpperCase()}`,
    `MARGINS : ${effectiveSetup.margins.toUpperCase()} (${styles.marginCss})`,
    `SCALE   : ${effectiveSetup.scale || 100}%`,
    `MODE    : ${conf.connectionType.toUpperCase()}`,
    `PORT    : ${connectionDetails}`,
    `DATE    : ${dateStr} ${timeStr}`,
    '--------------------------------',
    'ABCDEabcde 0123456789 Rs 125,500',
    '50x Fan Rod 24" | 20x Rod 18"',
    '--------------------------------',
    effectiveSetup.footerNote || conf.footerNote || 'Falcon Rod Maker · Gujrat'
  ].join('\n');

  const ticketBody = (copyIdx: number) => `
  <div class="test-copy-block ${copyIdx > 0 ? 'page-break-before' : ''}">
    ${effectiveSetup.includeLogo ? `
    <div class="text-center" style="margin-bottom: 6px;">
      <img src="/falcon-theme-rod-logo.svg" alt="Falcon" style="height: ${isSheet ? '46px' : '36px'}; width: auto; object-fit: contain;" />
    </div>
    ` : ''}

    <div class="text-center bold" style="font-size: ${spec.id === '58mm' ? '12px' : isSheet ? '18px' : '15px'}; text-transform: uppercase; letter-spacing: 0.5px;">
      ${companyName}
    </div>
    <div class="text-center" style="font-size: ${isSheet ? '11px' : '9px'}; margin-bottom: 4px; color: #444;">
      Industrial Fan Accessories &amp; Fan Down Rods · Gujrat Industrial Estate, Pakistan
    </div>

    <div class="text-center double-divider"></div>

    <div class="text-center">
      <div class="badge">★ HARDWARE CALIBRATION &amp; PAGE SETUP TEST ${copies > 1 ? `(COPY ${copyIdx + 1}/${copies})` : ''} ★</div>
    </div>

    <div class="calibration-box">
      <div class="bold" style="font-size: 11px; margin-bottom: 4px;">ACTIVE PAGE SETUP SPECIFICATIONS:</div>
      <table class="tbl">
        <tr>
          <td style="width: 45%;"><strong>PAGE SIZE:</strong></td>
          <td class="text-right bold">${spec.name} (${spec.dimensions})</td>
        </tr>
        <tr>
          <td><strong>ORIENTATION:</strong></td>
          <td class="text-right bold" style="text-transform: uppercase;">
            ${isLandscape ? 'Landscape [Horizontal / افقی]' : 'Portrait [Vertical / عمودی]'}
          </td>
        </tr>
        <tr>
          <td><strong>PRINT MARGINS:</strong></td>
          <td class="text-right bold">${effectiveSetup.margins.toUpperCase()} (${styles.marginCss})</td>
        </tr>
        <tr>
          <td><strong>PRINT SCALE:</strong></td>
          <td class="text-right bold">${effectiveSetup.scale || 100}%</td>
        </tr>
        <tr>
          <td><strong>COLOR PROFILE:</strong></td>
          <td class="text-right bold">${(effectiveSetup.colorMode || 'color').toUpperCase()}</td>
        </tr>
        <tr>
          <td><strong>COPIES CONFIGURED:</strong></td>
          <td class="text-right bold">${copies} Copy(s)</td>
        </tr>
        <tr>
          <td><strong>PRINTER HARDWARE:</strong></td>
          <td class="text-right bold">${conf.connectionType.toUpperCase()} · ${conf.printerName || 'Direct ESC/POS'}</td>
        </tr>
        <tr>
          <td><strong>PORT / ADDRESS:</strong></td>
          <td class="text-right" style="word-break: break-all;">${connectionDetails}</td>
        </tr>
        ${effectiveSetup.includeTimestamp !== false ? `
        <tr>
          <td><strong>TIMESTAMP:</strong></td>
          <td class="text-right">${dateStr} ${timeStr}</td>
        </tr>
        ` : ''}
      </table>
    </div>

    ${isSheet ? `
    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 10px 0;">
      <div style="border: 1px solid #000; padding: 8px;">
        <div class="bold" style="font-size: 10px; border-bottom: 1px solid #ccc; padding-bottom: 3px; margin-bottom: 4px;">MARGIN &amp; ALIGNMENT RULER:</div>
        <div style="font-size: 9.5px;">
          • Top / Bottom Margin: ${styles.marginCss}<br/>
          • Left / Right Margin: ${styles.marginCss}<br/>
          • Layout Aspect Ratio: ${styles.aspectRatio.toFixed(2)}<br/>
          • Print Mode: Exact Vector CSS Paged Media
        </div>
      </div>
      <div style="border: 1px solid #000; padding: 8px;">
        <div class="bold" style="font-size: 10px; border-bottom: 1px solid #ccc; padding-bottom: 3px; margin-bottom: 4px;">CHARACTER ENCODING &amp; TEST:</div>
        <div style="font-size: 9px; font-family: monospace;">
          ABCDEFGHIJKLMNOPQRSTUVWXYZ<br/>
          abcdefghijklmnopqrstuvwxyz 0123456789<br/>
          Rs 125,500/- • 50x Rod 24" • 20x Rod 18"
        </div>
      </div>
    </div>
    ` : ''}

    <div class="divider"></div>

    <div class="text-center barcode-sim bold">
      ||||| | |||| ||| || ||||| |||| || |
    </div>
    <div class="text-center" style="font-size: 9px; font-family: monospace;">*FALCON-PAGE-SETUP-VERIFIED*</div>

    <div class="double-divider"></div>

    <div class="text-center" style="font-size: ${isSheet ? '10px' : '9.5px'}; margin-top: 4px;">
      ${effectiveSetup.footerNote || conf.footerNote || 'Thank you! Falcon Rod Maker · Gujrat Industrial Zone'}
    </div>

    ${effectiveSetup.includeUrduAmount ? `
    <div class="text-center bold" style="font-size: 11px; margin-top: 3px;">
      شکریہ! فالکن راڈ میکر - پیج سائز و پورٹریٹ/لینڈ سکیپ سیٹ اپ مکمل طور پر فعال ہے۔
    </div>
    ` : ''}
  </div>
  `;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Falcon Printer Test Page - ${spec.name} (${styles.effectiveOrientation.toUpperCase()})</title>
  <style>
    ${styles.pageRuleCss}
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      width: ${isSheet ? '100%' : styles.bodyWidthCss};
      max-width: ${isSheet ? '100%' : styles.bodyWidthCss};
      margin: 0 auto;
      padding: ${isSheet ? '16px' : '8px 4px 18px 4px'};
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Courier New', monospace;
      font-size: ${spec.id === '58mm' ? '9.5px' : isSheet ? '12px' : '11px'};
      line-height: 1.35;
      color: #000;
      background: #FFF;
      font-variant-numeric: tabular-nums;
      ${effectiveSetup.scale && effectiveSetup.scale !== 100 ? `zoom: ${effectiveSetup.scale / 100};` : ''}
      ${effectiveSetup.colorMode === 'monochrome' ? 'filter: grayscale(100%) contrast(120%);' : ''}
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .text-left { text-align: left; }
    .bold { font-weight: bold; }
    .divider {
      border-bottom: 1px dashed #000;
      margin: 6px 0;
    }
    .double-divider {
      border-bottom: 2px solid #000;
      margin: 8px 0;
    }
    .badge {
      display: inline-block;
      padding: 2px 6px;
      border: 1px solid #000;
      font-weight: bold;
      margin: 3px 0;
      font-size: ${isSheet ? '11px' : '9.5px'};
      background: #f5f5f5;
    }
    .calibration-box {
      border: 2px solid #000;
      padding: 10px;
      margin: 10px 0;
      background: #FAFAFA;
      border-radius: 4px;
    }
    .tbl {
      width: 100%;
      border-collapse: collapse;
      font-size: ${spec.id === '58mm' ? '9px' : isSheet ? '11px' : '10.5px'};
      font-variant-numeric: tabular-nums;
    }
    .tbl td, .tbl th {
      padding: 4px 6px;
      vertical-align: top;
      border-bottom: 1px solid #ddd;
    }
    .barcode-sim {
      letter-spacing: 3px;
      font-size: 15px;
      font-family: monospace;
      padding: 6px 0 2px 0;
    }
    .page-break-before {
      margin-top: 18px;
      padding-top: 14px;
      border-top: 2px dashed #999;
    }
    @media print {
      body { padding: ${isSheet ? '8px' : '4px 2px 14px 2px'}; }
      .page-break-before {
        margin-top: 0;
        padding-top: 0;
        border-top: none;
        page-break-before: always;
        break-before: page;
      }
    }
  </style>
</head>
<body>
  ${Array.from({ length: copies }, (_, i) => ticketBody(i)).join('\n')}
</body>
</html>
  `;

  triggerDirectPrint({
    html,
    title: `Falcon Printer Test Page (${spec.name})`,
    paperSize: effectiveSetup.paperSize,
    escPosText
  });

  return { success: true };
}
