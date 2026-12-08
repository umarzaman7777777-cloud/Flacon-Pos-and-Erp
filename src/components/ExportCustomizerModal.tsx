import React, { useState, useEffect, useCallback } from 'react';
import {
  FileDown,
  Image as ImageIcon,
  Check,
  RotateCcw,
  Palette,
  FileSpreadsheet,
  Layers,
  Type,
  Maximize2,
  Download,
  Printer,
  Share2,
  PenTool,
  Upload,
  Trash2,
  Move,
  Stamp
} from 'lucide-react';
import {
  ExportTablePayload,
  ExportDocumentConfig,
  ExportFontFamily,
  ExportPaperSize,
  ExportOrientation,
  ExportMediaPlacement
} from '../types';
import {
  EXPORT_THEME_PRESETS,
  DEFAULT_EXPORT_CONFIG,
  DEFAULT_SIGNATURE_PLACEMENT,
  DEFAULT_STAMP_PLACEMENT,
  getSavedExportConfig,
  saveExportConfig
} from '../utils/exportSettingsHelper';
import { exportTablePDF, escHtml } from '../utils/helpers';
import { exportTableJPG } from '../utils/exportManager';
import { triggerDirectPrint } from '../utils/printPortal';
import { shareExportFile } from '../utils/universalDownloader';
import { FALCON_LOGO_WHITE_BG_PNG } from '../utils/logoData';
import { generateQrSvg, getAppBaseOrigin } from '../utils/qrCodeHelper';
import {
  getSavedSignatureAssets,
  saveSignatureAssets,
  normalizeSignatureImageFile,
  warmPdfSignatureAssetsForExport,
  SignatureAssets,
  subscribeToSignatureAssets
} from '../utils/signatureStore';
import { SignatureStampCanvas, ActiveMediaLayer } from './SignatureStampCanvas';
import { OfficialCertificationStudio } from './OfficialCertificationStudio';

interface ExportCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  payload: ExportTablePayload | null;
}

/**
 * Shared PDF generator using ExportCustomizerModal styling, signature/stamp placement,
 * QR verification, paper size, and orientation settings.
 */
export function exportPayloadWithCustomizerPDF(
  payload: ExportTablePayload,
  overrideConfig?: Partial<ExportDocumentConfig>
) {
  const saved = getSavedExportConfig();
  const effectiveConfig: ExportDocumentConfig = {
    ...saved,
    ...overrideConfig,
    orientation:
      overrideConfig?.orientation || payload.initialOrientation || saved.orientation || 'landscape',
    paperSize: overrideConfig?.paperSize || payload.initialPaperSize || saved.paperSize || 'a4'
  };
  const resolvedCompany =
    overrideConfig?.companyName ?? payload.companyName ?? saved.companyName ?? 'Falcon Rod Maker';
  const resolvedSubtitle =
    overrideConfig?.subtitle ?? payload.subtitle ?? saved.subtitle ?? 'Fan Accessories · Gujrat';
  const resolvedNote =
    overrideConfig?.customNote ?? payload.balanceFooterText ?? '';
  const resolvedTitle = payload.title || 'Report';

  return exportTablePDF(
    resolvedTitle,
    payload.headers,
    payload.rows,
    payload.filename,
    effectiveConfig.orientation,
    resolvedCompany,
    resolvedSubtitle,
    resolvedNote,
    {
      ...effectiveConfig,
      companyName: resolvedCompany,
      subtitle: resolvedSubtitle,
      customNote: resolvedNote
    }
  );
}

export const ExportCustomizerModal: React.FC<ExportCustomizerModalProps> = ({
  isOpen,
  onClose,
  payload
}) => {
  const [config, setConfig] = useState<ExportDocumentConfig>(() => getSavedExportConfig());
  const [docTitle, setDocTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [savedNotification, setSavedNotification] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [activeTab, setActiveTab] = useState<'theme' | 'page' | 'typography' | 'content' | 'signature'>('theme');
  const [isSharing, setIsSharing] = useState(false);
  const [sigAssets, setSigAssets] = useState<SignatureAssets>(() => getSavedSignatureAssets());
  const [selectedMediaLayer, setSelectedMediaLayer] = useState<ActiveMediaLayer>(null);
  const [isUploadingAsset, setIsUploadingAsset] = useState<'signature' | 'stamp' | null>(null);
  const [showCertDrawer, setShowCertDrawer] = useState(false);
  const [exportSuccess, setExportSuccess] = useState<{
    type: 'pdf' | 'jpg' | 'both';
    pdfDataUrl?: string;
    pdfFileName?: string;
    jpgDataUrl?: string;
    jpgFileName?: string;
  } | null>(null);

  useEffect(() => {
    setSigAssets(getSavedSignatureAssets());
    return subscribeToSignatureAssets(assets => setSigAssets(assets));
  }, []);

  useEffect(() => {
    if (payload && isOpen) {
      setExportSuccess(null);
      setSigAssets(getSavedSignatureAssets());
      const saved = getSavedExportConfig();
      setConfig(prev => ({
        ...prev,
        ...saved,
        orientation: payload.initialOrientation || saved.orientation || 'landscape',
        paperSize: payload.initialPaperSize || saved.paperSize || 'a4'
      }));
      setDocTitle(payload.title || 'Report');
      setCompanyName(payload.companyName || saved.companyName || 'Falcon Rod Maker');
      setSubtitle(payload.subtitle || saved.subtitle || 'Fan Accessories · Gujrat');
      setCustomNote(payload.balanceFooterText || '');
    }
  }, [payload, isOpen]);

  if (!isOpen || !payload) return null;

  const handleApplyPreset = (presetId: string) => {
    const found = EXPORT_THEME_PRESETS.find(p => p.id === presetId);
    if (!found) return;
    setConfig(prev => ({
      ...prev,
      presetId: found.id,
      headerBgColor: found.headerBgColor,
      headerTextColor: found.headerTextColor,
      headerSubtitleColor: found.headerSubtitleColor,
      tableHeaderBgColor: found.tableHeaderBgColor,
      tableHeaderTextColor: found.tableHeaderTextColor,
      accentColor: found.accentColor
    }));
  };

  const handleSaveAsDefault = () => {
    const updated = saveExportConfig({
      ...config,
      companyName,
      subtitle
    });
    setConfig(updated);
    setSavedNotification(true);
    setTimeout(() => setSavedNotification(false), 2500);
  };

  const handleResetDefaults = () => {
    setConfig({
      ...DEFAULT_EXPORT_CONFIG,
      signaturePlacement: { ...DEFAULT_SIGNATURE_PLACEMENT },
      stampPlacement: { ...DEFAULT_STAMP_PLACEMENT }
    });
    setCompanyName(DEFAULT_EXPORT_CONFIG.companyName || 'Falcon Rod Maker');
    setSubtitle(DEFAULT_EXPORT_CONFIG.subtitle || 'Fan Accessories · Gujrat');
  };

  const handlePlacementChange = useCallback(
    (layer: 'signature' | 'stamp', next: ExportMediaPlacement) => {
      setConfig(prev => ({
        ...prev,
        [layer === 'signature' ? 'signaturePlacement' : 'stampPlacement']: next
      }));
    },
    []
  );

  const handleUploadAsset = async (layer: 'signature' | 'stamp', file: File | undefined) => {
    if (!file) return;
    setIsUploadingAsset(layer);
    try {
      const normalized = await normalizeSignatureImageFile(file, 480, { removeWhiteBg: true });
      const current = getSavedSignatureAssets();
      const updated = saveSignatureAssets(
        layer === 'signature' ? normalized : sigAssets.signatureUrl ?? current.signatureUrl,
        layer === 'stamp' ? normalized : sigAssets.stampUrl ?? current.stampUrl
      );
      setSigAssets(updated);
      setSelectedMediaLayer(layer);
      if (layer === 'stamp') {
        setConfig(prev => ({ ...prev, showOfficialStamp: true }));
      } else {
        setConfig(prev => ({ ...prev, showOfficialSignature: true }));
      }
    } catch (err) {
      console.warn('Signature/stamp upload error:', err);
    } finally {
      setIsUploadingAsset(null);
    }
  };

  const handleClearAsset = (layer: 'signature' | 'stamp') => {
    const current = getSavedSignatureAssets();
    const updated = saveSignatureAssets(
      layer === 'signature' ? undefined : sigAssets.signatureUrl ?? current.signatureUrl,
      layer === 'stamp' ? undefined : sigAssets.stampUrl ?? current.stampUrl
    );
    setSigAssets(updated);
    if (selectedMediaLayer === layer) {
      setSelectedMediaLayer(null);
    }
  };

  const applyPlacementPreset = (preset: 'default' | 'overlap' | 'centered') => {
    if (preset === 'default') {
      setConfig(prev => ({
        ...prev,
        signaturePlacement: { ...DEFAULT_SIGNATURE_PLACEMENT },
        stampPlacement: { ...DEFAULT_STAMP_PLACEMENT }
      }));
    } else if (preset === 'overlap') {
      setConfig(prev => ({
        ...prev,
        signaturePlacement: { xPct: 58, yPct: 14, wPct: 26, hPct: 54 },
        stampPlacement: { xPct: 74, yPct: 4, wPct: 17, hPct: 68 }
      }));
    } else {
      setConfig(prev => ({
        ...prev,
        signaturePlacement: { xPct: 37, yPct: 10, wPct: 24, hPct: 56 },
        stampPlacement: { xPct: 62, yPct: 4, wPct: 16, hPct: 68 }
      }));
    }
  };

  const handleExportPDF = async () => {
    if (!payload) return;
    setIsExporting(true);
    try {
      await warmPdfSignatureAssetsForExport();
      const res = exportPayloadWithCustomizerPDF(
        {
          ...payload,
          title: docTitle || payload.title
        },
        {
          ...config,
          companyName,
          subtitle,
          customNote
        }
      );
      setExportSuccess({
        type: 'pdf',
        pdfDataUrl: res?.dataUrl,
        pdfFileName: res?.fileName || `${payload.filename}.pdf`
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportJPG = async () => {
    if (!payload) return;
    setIsExporting(true);
    try {
      const mergedConfig: Partial<ExportDocumentConfig> = {
        ...config,
        companyName,
        subtitle,
        customNote
      };
      const cleanJpgName = `${(payload.filename || 'Report').replace(/\.[^/.]+$/, '')}.jpg`;
      const dataUrl = await exportTableJPG(
        docTitle || payload.title,
        payload.headers,
        payload.rows,
        payload.filename,
        companyName,
        subtitle,
        customNote,
        mergedConfig
      );
      setExportSuccess({
        type: 'jpg',
        jpgDataUrl: dataUrl,
        jpgFileName: cleanJpgName
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportBoth = async () => {
    if (!payload) return;
    setIsExporting(true);
    try {
      await warmPdfSignatureAssetsForExport();
      const mergedConfig: Partial<ExportDocumentConfig> = {
        ...config,
        companyName,
        subtitle,
        customNote
      };
      const cleanJpgName = `${(payload.filename || 'Report').replace(/\.[^/.]+$/, '')}.jpg`;
      const res = exportTablePDF(
        docTitle || payload.title,
        payload.headers,
        payload.rows,
        payload.filename,
        config.orientation,
        companyName,
        subtitle,
        customNote,
        mergedConfig
      );
      const dataUrl = await exportTableJPG(
        docTitle || payload.title,
        payload.headers,
        payload.rows,
        payload.filename,
        companyName,
        subtitle,
        customNote,
        mergedConfig
      );
      setExportSuccess({
        type: 'both',
        pdfDataUrl: res?.dataUrl,
        pdfFileName: res?.fileName || `${payload.filename}.pdf`,
        jpgDataUrl: dataUrl,
        jpgFileName: cleanJpgName
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handlePrintTable = () => {
    if (!payload) return;
    const savedAssets = {
      signatureUrl: sigAssets.signatureUrl || getSavedSignatureAssets().signatureUrl,
      stampUrl: sigAssets.stampUrl || getSavedSignatureAssets().stampUrl
    };
    const borderCss = config.showBorders ? '1px solid #cbd5e1' : '0';
    const fontCss =
      config.fontFamily === 'times'
        ? 'Georgia, "Times New Roman", serif'
        : config.fontFamily === 'courier'
        ? '"Courier New", monospace'
        : 'Arial, Helvetica, sans-serif';
    const fontSizePx = config.fontSize === 'compact' ? '10px' : config.fontSize === 'large' ? '12.5px' : '11px';

    const tableHeadersHtml = payload.headers
      .map(
        h =>
          `<th style="border: ${borderCss}; border-bottom: 2px solid ${escHtml(config.accentColor)}; padding: 7px 8px; text-align: left; background: ${escHtml(config.tableHeaderBgColor)}; color: ${escHtml(config.tableHeaderTextColor)}; font-size: ${fontSizePx}; text-transform: uppercase;">${escHtml(h)}</th>`
      )
      .join('');
    const tableRowsHtml = payload.rows
      .map(
        (r, idx) =>
          `<tr style="background: ${
            config.showStripedRows && idx % 2 === 1 ? '#f8fafc' : '#ffffff'
          };">${r
            .map(
              c =>
                `<td style="border: ${borderCss}; border-bottom: 1px solid #e2e8f0; padding: 5px 8px; font-size: ${fontSizePx}; word-break: break-word;">${escHtml(c ?? '')}</td>`
            )
            .join('')}</tr>`
      )
      .join('');

    const qrHtml =
      config.showQrCode !== false
        ? `<div style="position: absolute; left: 0; bottom: 8px; display: flex; align-items: center; gap: 8px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 5px 8px; background: #ffffff; z-index: 1;">
            ${generateQrSvg(getAppBaseOrigin(), 58, 2)}
            <div style="font-size: 9px; color: #475569; line-height: 1.35;">
              <strong style="display: block; color: #0f172a; text-transform: uppercase;">Verified Report</strong>
              <span>${escHtml(companyName || 'Falcon Rod Maker')}</span>
            </div>
          </div>`
        : '';

    const showSigNow = config.showOfficialSignature !== false && Boolean(savedAssets.signatureUrl);
    const showStampNow = config.showOfficialStamp !== false && Boolean(savedAssets.stampUrl);
    const hasSigOrStamp =
      config.showSignatureLine || showSigNow || showStampNow;
    const sigP = config.signaturePlacement || DEFAULT_SIGNATURE_PLACEMENT;
    const stampP = config.stampPlacement || DEFAULT_STAMP_PLACEMENT;
    const certLabel = (config.certificationLabel || 'Authorized Signature & Official Stamp').trim();

    const sigMediaHtml =
      hasSigOrStamp
        ? `${
            showSigNow && savedAssets.signatureUrl
              ? `<img src="${escHtml(savedAssets.signatureUrl)}" alt="Authorized Signature" style="position: absolute; left: ${sigP.xPct}%; top: ${sigP.yPct}%; width: ${sigP.wPct}%; height: ${sigP.hPct}%; object-fit: contain; z-index: 2;" />`
              : ''
          }
          ${
            showStampNow && savedAssets.stampUrl
              ? `<img src="${escHtml(savedAssets.stampUrl)}" alt="Official Stamp" style="position: absolute; left: ${stampP.xPct}%; top: ${stampP.yPct}%; width: ${stampP.wPct}%; height: ${stampP.hPct}%; object-fit: contain; z-index: 3;" />`
              : ''
          }
          <div style="position: absolute; right: 0; bottom: 4px; width: 220px; text-align: center; z-index: 1;">
            <div style="${config.showSignatureLine !== false ? 'border-top: 1px dashed #64748b; padding-top: 4px;' : ''} font-size: 10px; color: #475569; font-weight: bold;">${escHtml(certLabel)}</div>
          </div>`
        : '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escHtml(docTitle || payload.title)}</title>
  <style>
    @page { size: ${escHtml(config.paperSize)} ${escHtml(config.orientation)}; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; padding: 16px; background: #ffffff; color: #0f172a; font-family: ${fontCss}; }
    .print-footer-row {
      position: relative;
      width: 100%;
      height: 92px;
      margin-top: 16px;
      border-top: 1px solid #e2e8f0;
      break-inside: avoid;
    }
  </style>
</head>
<body>
  ${config.showAccentBar ? `<div style="height: 5px; background: ${escHtml(config.accentColor)}; margin-bottom: 10px; border-radius: 2px;"></div>` : ''}
  <div style="background: ${escHtml(config.headerBgColor)}; color: ${escHtml(config.headerTextColor)}; padding: 12px 14px; border-radius: 6px; margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 12px;">
    <div style="display: flex; align-items: center; gap: 12px;">
      ${config.showLogo ? `<img src="${escHtml(FALCON_LOGO_WHITE_BG_PNG)}" alt="Logo" style="width: 44px; height: 44px; border-radius: 6px; object-fit: contain; background: #ffffff; padding: 2px;" />` : ''}
      <div>
        <h2 style="margin: 0; font-size: 18px; font-weight: bold;">${escHtml(companyName || 'Falcon Rod Maker')}</h2>
        <p style="margin: 2px 0 0 0; color: ${escHtml(config.headerSubtitleColor)}; font-size: 11px;">${escHtml(subtitle || 'Precision Fan Rod Manufacturing · Gujrat')}</p>
      </div>
    </div>
    <div style="text-align: right;">
      <div style="font-size: 13px; font-weight: bold;">${escHtml(docTitle || payload.title)}</div>
      ${config.showDate ? `<div style="font-size: 10px; color: ${escHtml(config.headerSubtitleColor)}; margin-top: 2px;">Printed: ${escHtml(new Date().toLocaleDateString('en-GB'))}</div>` : ''}
    </div>
  </div>
  <table style="width: 100%; border-collapse: collapse; margin-top: 8px;">
    <thead><tr>${tableHeadersHtml}</tr></thead>
    <tbody>${tableRowsHtml}</tbody>
  </table>
  ${customNote ? `<div style="margin-top: 12px; font-weight: bold; font-size: 11px; border: 1px solid #cbd5e1; border-left: 4px solid ${escHtml(config.accentColor)}; background: #f8fafc; padding: 8px 10px;">${escHtml(customNote)}</div>` : ''}
  <div class="print-footer-row">
    ${qrHtml}
    ${sigMediaHtml}
  </div>
</body>
</html>`;
    triggerDirectPrint({
      html,
      title: docTitle || payload.title,
      paperSize: config.paperSize
    });
  };

  const handleShareToApps = async () => {
    if (!payload) return;
    setIsSharing(true);
    try {
      let targetDataUrl = exportSuccess?.pdfDataUrl || exportSuccess?.jpgDataUrl;
      let targetFileName = exportSuccess?.pdfFileName || exportSuccess?.jpgFileName;

      if (!targetDataUrl) {
        await warmPdfSignatureAssetsForExport();
        const mergedConfig: Partial<ExportDocumentConfig> = {
          ...config,
          companyName,
          subtitle,
          customNote
        };
        const res = exportTablePDF(
          docTitle || payload.title,
          payload.headers,
          payload.rows,
          payload.filename,
          config.orientation,
          companyName,
          subtitle,
          customNote,
          mergedConfig
        );
        targetDataUrl = res?.dataUrl;
        targetFileName = res?.fileName || `${payload.filename}.pdf`;
      }

      if (targetDataUrl) {
        await shareExportFile({
          fileName: targetFileName || `${payload.filename}.pdf`,
          dataUrl: targetDataUrl,
          title: docTitle || payload.title
        });
      }
    } catch (err) {
      console.warn('Share error', err);
    } finally {
      setIsSharing(false);
    }
  };

  // Preview Font CSS Family
  const previewFont =
    config.fontFamily === 'times'
      ? 'Georgia, "Times New Roman", serif'
      : config.fontFamily === 'courier'
      ? '"IBM Plex Mono", Courier, monospace'
      : '"IBM Plex Sans", -apple-system, sans-serif';

  const isPortrait = config.orientation === 'portrait';
  const isThermal = config.paperSize === '80mm' || config.paperSize === '58mm';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm overflow-y-auto animate-in fade-in duration-200">
      <div className="w-full max-w-5xl max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl flex flex-col max-h-[94dvh] my-auto overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--steel-line)] bg-[var(--panel-raised)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-[var(--yellow)] shadow-sm">
              <FileDown size={19} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-serif font-bold text-base text-[var(--text)]">
                  Document Export Studio · PDF & JPG
                </h3>
                <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold border border-amber-500/30">
                  {config.paperSize.toUpperCase()} · {config.orientation}
                </span>
              </div>
              <p className="text-xs text-[var(--text-dim)]">
                Customize header colors, typography, styles, paper sizes & layout for all exports
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              title="Reset to default theme & settings"
              className="px-2.5 py-1.5 text-xs text-[var(--text-dim)] hover:text-[var(--text)] border border-transparent hover:border-[var(--steel-line)] rounded-lg transition flex items-center gap-1.5"
            >
              <RotateCcw size={13} />
              <span className="hidden sm:inline">Reset</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] transition"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Modal Body: 2 Columns */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 min-h-0 overflow-y-auto overscroll-y-contain">
          {/* Left Column: Live Visual Document Preview (5 cols) */}
          <div className="lg:col-span-5 p-4 bg-black/40 border-b lg:border-b-0 lg:border-r border-[var(--steel-line)] flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] flex items-center gap-1.5">
                  <Maximize2 size={13} className="text-amber-400" />
                  Live Document Preview
                </span>
                <span className="text-[11px] font-mono text-[var(--text-dim)]">
                  {payload.rows.length} record(s)
                </span>
              </div>

              {/* Scaled Mini Document Sheet Container */}
              <div className="flex justify-center p-2">
                <div
                  className="bg-white rounded-lg shadow-xl overflow-hidden transition-all duration-300 border border-slate-300"
                  style={{
                    width: isThermal ? (config.paperSize === '58mm' ? '210px' : '250px') : isPortrait ? '270px' : '360px',
                    minHeight: isThermal ? '320px' : isPortrait ? '380px' : '270px',
                    fontFamily: previewFont
                  }}
                >
                  {/* Accent Top Bar */}
                  {config.showAccentBar && (
                    <div
                      className="w-full h-1.5"
                      style={{ backgroundColor: config.accentColor }}
                    />
                  )}

                  {/* Header Container */}
                  <div
                    className="p-2.5 transition-colors duration-200"
                    style={{ backgroundColor: config.headerBgColor }}
                  >
                    <div className="flex items-center gap-2">
                      {config.showLogo && (
                        <img
                          src={FALCON_LOGO_WHITE_BG_PNG}
                          alt="Falcon Logo"
                          className="w-7 h-6 object-contain rounded bg-white/10 p-0.5"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <div
                          className="font-bold text-xs truncate leading-tight"
                          style={{ color: config.headerTextColor }}
                        >
                          {companyName.toUpperCase()}
                        </div>
                        <div
                          className="text-[9px] truncate opacity-90 leading-tight"
                          style={{ color: config.headerSubtitleColor }}
                        >
                          {subtitle}
                        </div>
                        {config.showDate && (
                          <div
                            className="text-[8px] opacity-75 truncate"
                            style={{ color: config.headerSubtitleColor }}
                          >
                            {new Date().toLocaleDateString('en-GB')}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Title Banner */}
                    <div
                      className="mt-1.5 px-2 py-0.5 rounded text-[9px] font-bold text-center uppercase tracking-wider truncate"
                      style={{
                        backgroundColor: config.tableHeaderBgColor,
                        color: config.accentColor,
                        border: `1px solid ${config.accentColor}`
                      }}
                    >
                      {docTitle.toUpperCase().slice(0, 32)}
                    </div>
                  </div>

                  {/* Table Sample */}
                  <div className="p-2 text-[9px] text-slate-800">
                    <div
                      className="flex font-bold px-1.5 py-1 rounded"
                      style={{
                        backgroundColor: config.tableHeaderBgColor,
                        color: config.tableHeaderTextColor
                      }}
                    >
                      {payload.headers.slice(0, 4).map((h, i) => (
                        <div key={i} className="flex-1 truncate">
                          {String(h).slice(0, 10)}
                        </div>
                      ))}
                    </div>

                    {/* Sample Rows */}
                    {payload.rows.slice(0, 4).map((row, rIdx) => (
                      <div
                        key={rIdx}
                        className={`flex px-1.5 py-1 border-b border-slate-100 ${
                          config.showStripedRows && rIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white'
                        } ${config.showBorders ? 'border-x border-slate-200' : ''}`}
                      >
                        {row.slice(0, 4).map((cell, cIdx) => (
                          <div key={cIdx} className="flex-1 truncate text-slate-700">
                            {String(cell ?? '')}
                          </div>
                        ))}
                      </div>
                    ))}

                    {/* Balance / Custom Note Box */}
                    {customNote && (
                      <div className="mt-2 p-1.5 rounded bg-slate-100 border border-slate-300 font-semibold text-[9px] text-slate-800 truncate">
                        {customNote}
                      </div>
                    )}

                    {/* Interactive QR & Draggable/Resizable Signature + Stamp Footer Canvas */}
                    <SignatureStampCanvas
                      mode="mini"
                      config={config}
                      signatureUrl={sigAssets.signatureUrl || getSavedSignatureAssets().signatureUrl}
                      stampUrl={sigAssets.stampUrl || getSavedSignatureAssets().stampUrl}
                      companyName={companyName}
                      selectedLayer={selectedMediaLayer}
                      onSelectLayer={setSelectedMediaLayer}
                      onChangePlacement={handlePlacementChange}
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 px-2 mt-1 text-[11px] text-[var(--text-dim)]">
                <span className="truncate">Drag or resize signature &amp; stamp directly on sheet</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('signature')}
                  className="text-amber-400 hover:text-amber-300 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Certify / Draw
                </button>
              </div>

              {/* Order Certification Quick Overlay Bar */}
              <div className="mt-2 px-3 py-2 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={config.showOfficialSignature !== false}
                      onChange={e => setConfig(prev => ({ ...prev, showOfficialSignature: e.target.checked }))}
                      className="rounded accent-amber-500"
                    />
                    <span>Signature Overlay</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={config.showOfficialStamp !== false}
                      onChange={e => setConfig(prev => ({ ...prev, showOfficialStamp: e.target.checked }))}
                      className="rounded accent-amber-500"
                    />
                    <span>Stamp Overlay</span>
                  </label>
                </div>
                <span className="text-[10px] font-mono text-[var(--text-dim)]">
                  {sigAssets.signatureUrl || sigAssets.stampUrl
                    ? `${sigAssets.signatureUrl ? 'Sign ✓' : 'No Sign'} · ${sigAssets.stampUrl ? 'Stamp ✓' : 'No Stamp'}`
                    : 'Draw or upload in Signature & Stamp tab'}
                </span>
              </div>
            </div>

            {/* Save as default feedback */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <button
                type="button"
                onClick={handleSaveAsDefault}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] hover:border-amber-500 text-[var(--yellow)] transition text-xs font-semibold"
              >
                {savedNotification ? <Check size={14} className="text-emerald-400" /> : <Check size={14} />}
                <span>{savedNotification ? 'Saved as Default!' : 'Save Style as Default'}</span>
              </button>
              <span className="text-[11px] text-[var(--text-dim)]">Persists across all sessions</span>
            </div>
          </div>

          {/* Right Column: Customization Controls (7 cols) */}
          <div className="lg:col-span-7 p-4 sm:p-5 flex flex-col space-y-4">
            {/* Navigation Tabs */}
            <div className="flex flex-wrap border-b border-[var(--steel-line)] gap-2 pb-2">
              <button
                type="button"
                onClick={() => setActiveTab('theme')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  activeTab === 'theme'
                    ? 'bg-amber-500 text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)]'
                }`}
              >
                <Palette size={14} />
                <span>Colors & Themes</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('page')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  activeTab === 'page'
                    ? 'bg-amber-500 text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)]'
                }`}
              >
                <Layers size={14} />
                <span>Page & Layout</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('typography')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  activeTab === 'typography'
                    ? 'bg-amber-500 text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)]'
                }`}
              >
                <Type size={14} />
                <span>Typography</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('content')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  activeTab === 'content'
                    ? 'bg-amber-500 text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)]'
                }`}
              >
                <FileSpreadsheet size={14} />
                <span>Text &amp; Branding</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('signature')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  activeTab === 'signature'
                    ? 'bg-amber-500 text-black shadow-sm'
                    : 'text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)]'
                }`}
              >
                <PenTool size={14} />
                <span>Signature &amp; Stamp</span>
              </button>
            </div>

            {/* TAB 1: Theme & Color Palette */}
            {activeTab === 'theme' && (
              <div className="space-y-4 animate-in fade-in duration-150">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] mb-2">
                    Curated Industrial & Executive Color Presets
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {EXPORT_THEME_PRESETS.map(preset => {
                      const isSelected = config.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleApplyPreset(preset.id)}
                          className={`p-2.5 rounded-xl border text-left transition flex flex-col justify-between ${
                            isSelected
                              ? 'border-amber-500 bg-amber-500/10 ring-1 ring-amber-500/40'
                              : 'border-[var(--steel-line)] bg-[var(--panel-raised)] hover:border-slate-500'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="font-semibold text-xs text-[var(--text)] truncate">
                              {preset.name}
                            </span>
                            {isSelected && <Check size={12} className="text-amber-400 flex-shrink-0" />}
                          </div>
                          {/* Color Swatch Bar */}
                          <div className="flex h-3 w-full rounded overflow-hidden border border-black/20">
                            <div className="w-1/3" style={{ backgroundColor: preset.headerBgColor }} />
                            <div className="w-1/3" style={{ backgroundColor: preset.headerTextColor }} />
                            <div className="w-1/3" style={{ backgroundColor: preset.tableHeaderBgColor }} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Color Pickers */}
                <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] block">
                    Custom Color Adjustments
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono text-xs">
                    <div>
                      <label className="block text-[11px] text-[var(--text-dim)] mb-1">Header BG</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.headerBgColor}
                          onChange={e => setConfig(prev => ({ ...prev, headerBgColor: e.target.value, presetId: 'custom' }))}
                          className="w-8 h-8 rounded border border-[var(--steel-line)] bg-transparent cursor-pointer"
                        />
                        <span className="text-[11px] text-[var(--text)] uppercase">{config.headerBgColor}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[var(--text-dim)] mb-1">Header Title</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.headerTextColor}
                          onChange={e => setConfig(prev => ({ ...prev, headerTextColor: e.target.value, presetId: 'custom' }))}
                          className="w-8 h-8 rounded border border-[var(--steel-line)] bg-transparent cursor-pointer"
                        />
                        <span className="text-[11px] text-[var(--text)] uppercase">{config.headerTextColor}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[var(--text-dim)] mb-1">Subtitle Text</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.headerSubtitleColor}
                          onChange={e => setConfig(prev => ({ ...prev, headerSubtitleColor: e.target.value, presetId: 'custom' }))}
                          className="w-8 h-8 rounded border border-[var(--steel-line)] bg-transparent cursor-pointer"
                        />
                        <span className="text-[11px] text-[var(--text)] uppercase">{config.headerSubtitleColor}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[var(--text-dim)] mb-1">Table Header BG</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.tableHeaderBgColor}
                          onChange={e => setConfig(prev => ({ ...prev, tableHeaderBgColor: e.target.value, presetId: 'custom' }))}
                          className="w-8 h-8 rounded border border-[var(--steel-line)] bg-transparent cursor-pointer"
                        />
                        <span className="text-[11px] text-[var(--text)] uppercase">{config.tableHeaderBgColor}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[var(--text-dim)] mb-1">Table Header Text</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.tableHeaderTextColor}
                          onChange={e => setConfig(prev => ({ ...prev, tableHeaderTextColor: e.target.value, presetId: 'custom' }))}
                          className="w-8 h-8 rounded border border-[var(--steel-line)] bg-transparent cursor-pointer"
                        />
                        <span className="text-[11px] text-[var(--text)] uppercase">{config.tableHeaderTextColor}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-[var(--text-dim)] mb-1">Accent Stripe</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={config.accentColor}
                          onChange={e => setConfig(prev => ({ ...prev, accentColor: e.target.value, presetId: 'custom' }))}
                          className="w-8 h-8 rounded border border-[var(--steel-line)] bg-transparent cursor-pointer"
                        />
                        <span className="text-[11px] text-[var(--text)] uppercase">{config.accentColor}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Page Geometry & Layout */}
            {activeTab === 'page' && (
              <div className="space-y-4 animate-in fade-in duration-150">
                {/* Orientation */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] mb-2">
                    Document Orientation
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, orientation: 'portrait' as ExportOrientation }))}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between transition ${
                        config.orientation === 'portrait'
                          ? 'border-amber-500 bg-amber-500/10 text-[var(--text)]'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-xs">Portrait (عمودی)</div>
                        <div className="text-[11px] text-[var(--text-dim)]">Vertical format for audits & invoices</div>
                      </div>
                      <div className="w-6 h-8 border-2 border-current rounded flex items-center justify-center text-[10px]">
                        P
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, orientation: 'landscape' as ExportOrientation }))}
                      className={`p-3 rounded-xl border text-left flex items-center justify-between transition ${
                        config.orientation === 'landscape'
                          ? 'border-amber-500 bg-amber-500/10 text-[var(--text)]'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div>
                        <div className="font-bold text-xs">Landscape (افقی)</div>
                        <div className="text-[11px] text-[var(--text-dim)]">Wide layout best for data-rich ledgers</div>
                      </div>
                      <div className="w-8 h-6 border-2 border-current rounded flex items-center justify-center text-[10px]">
                        L
                      </div>
                    </button>
                  </div>
                </div>

                {/* Paper Size */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] mb-2">
                    Paper Size & Document Format
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {(
                      [
                        { id: 'a4', name: 'A4', desc: '210 × 297 mm' },
                        { id: 'letter', name: 'Letter', desc: '8.5 × 11 in' },
                        { id: 'legal', name: 'Legal', desc: '8.5 × 14 in' },
                        { id: 'a5', name: 'A5', desc: '148 × 210 mm' },
                        { id: 'b5', name: 'B5', desc: '176 × 250 mm' },
                        { id: '80mm', name: '80mm Thermal', desc: 'POS Roll' },
                        { id: '58mm', name: '58mm Slip', desc: 'Pocket Thermal' }
                      ] as { id: ExportPaperSize; name: string; desc: string }[]
                    ).map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, paperSize: p.id }))}
                        className={`p-2.5 rounded-xl border text-left transition ${
                          config.paperSize === p.id
                            ? 'border-amber-500 bg-amber-500/15 text-[var(--text)] font-bold'
                            : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        <div className="text-xs">{p.name}</div>
                        <div className="text-[10px] text-[var(--text-dim)]">{p.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Visual Elements Toggles */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] mb-2">
                    Layout & Visual Elements
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showLogo}
                        onChange={e => setConfig(prev => ({ ...prev, showLogo: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Falcon Rod Maker Logo</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showDate}
                        onChange={e => setConfig(prev => ({ ...prev, showDate: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Date & Timestamp</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showStripedRows}
                        onChange={e => setConfig(prev => ({ ...prev, showStripedRows: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Alternating Zebra Rows</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showBorders}
                        onChange={e => setConfig(prev => ({ ...prev, showBorders: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Cell Grid Borders</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showSignatureLine}
                        onChange={e => setConfig(prev => ({ ...prev, showSignatureLine: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Authorized Signature Line</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showAccentBar}
                        onChange={e => setConfig(prev => ({ ...prev, showAccentBar: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Industrial Top Accent Bar</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showQrCode !== false}
                        onChange={e => setConfig(prev => ({ ...prev, showQrCode: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">QR Verification Code</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showOfficialSignature !== false}
                        onChange={e => setConfig(prev => ({ ...prev, showOfficialSignature: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Official Signature Overlay</span>
                    </label>

                    <label className="flex items-center gap-2.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.showOfficialStamp !== false}
                        onChange={e => setConfig(prev => ({ ...prev, showOfficialStamp: e.target.checked }))}
                        className="rounded accent-amber-500"
                      />
                      <span className="text-[var(--text)]">Official Rubber Stamp</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: Typography & Fonts */}
            {activeTab === 'typography' && (
              <div className="space-y-4 animate-in fade-in duration-150">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] mb-2">
                    Font Family & Typographic Personality
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, fontFamily: 'helvetica' as ExportFontFamily }))}
                      className={`p-3 rounded-xl border text-left transition ${
                        config.fontFamily === 'helvetica'
                          ? 'border-amber-500 bg-amber-500/10 text-[var(--text)]'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div className="font-sans font-bold text-sm">Modern Sans-Serif</div>
                      <div className="text-[11px] text-[var(--text-dim)] mt-0.5">Helvetica / Clean High Legibility</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, fontFamily: 'times' as ExportFontFamily }))}
                      className={`p-3 rounded-xl border text-left transition ${
                        config.fontFamily === 'times'
                          ? 'border-amber-500 bg-amber-500/10 text-[var(--text)]'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div className="font-serif font-bold text-sm">Classic Serif</div>
                      <div className="text-[11px] text-[var(--text-dim)] mt-0.5">Times / Formal Audit Elegance</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfig(prev => ({ ...prev, fontFamily: 'courier' as ExportFontFamily }))}
                      className={`p-3 rounded-xl border text-left transition ${
                        config.fontFamily === 'courier'
                          ? 'border-amber-500 bg-amber-500/10 text-[var(--text)]'
                          : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div className="font-mono font-bold text-sm">Technical Monospace</div>
                      <div className="text-[11px] text-[var(--text-dim)] mt-0.5">Courier / Engineering Workshop CAD</div>
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-dim)] mb-2">
                    Information Density & Row Scale
                  </label>
                  <div className="grid grid-cols-3 gap-3">
                    {(
                      [
                        { id: 'compact', name: 'Dense / Compact', desc: 'Fits max rows per page' },
                        { id: 'normal', name: 'Balanced / Standard', desc: 'Standard business spacing' },
                        { id: 'large', name: 'Comfortable', desc: 'Generous line heights' }
                      ] as const
                    ).map(item => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setConfig(prev => ({ ...prev, fontSize: item.id }))}
                        className={`p-2.5 rounded-xl border text-left transition ${
                          config.fontSize === item.id
                            ? 'border-amber-500 bg-amber-500/15 text-[var(--text)] font-semibold'
                            : 'border-[var(--steel-line)] bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        <div className="text-xs">{item.name}</div>
                        <div className="text-[10px] text-[var(--text-dim)]">{item.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: Content, Headers & Branding */}
            {activeTab === 'content' && (
              <div className="space-y-3 font-mono text-xs animate-in fade-in duration-150">
                <div>
                  <label className="block text-[var(--text-dim)] uppercase mb-1">Document Report Title</label>
                  <input
                    type="text"
                    value={docTitle}
                    onChange={e => setDocTitle(e.target.value)}
                    placeholder="e.g. Al-Madina Fan Workshop Customer Ledger"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[var(--text-dim)] uppercase mb-1">Company / Workshop Name</label>
                    <input
                      type="text"
                      value={companyName}
                      onChange={e => setCompanyName(e.target.value)}
                      placeholder="Falcon Rod Maker"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[var(--text-dim)] uppercase mb-1">Subtitle / Location Tagline</label>
                    <input
                      type="text"
                      value={subtitle}
                      onChange={e => setSubtitle(e.target.value)}
                      placeholder="Fan Accessories · Gujrat"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[var(--text-dim)] uppercase mb-1">Balance / Custom Footer Note</label>
                  <input
                    type="text"
                    value={customNote}
                    onChange={e => setCustomNote(e.target.value)}
                    placeholder="e.g. Net Receivable: Rs 145,000 (Payment due within 15 days)"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-3 py-2 text-sm text-[var(--text)] focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            )}

            {/* TAB 5: Signature & Stamp Interactive Canvas Studio */}
            {activeTab === 'signature' && (() => {
              const effSigUrl = sigAssets.signatureUrl || getSavedSignatureAssets().signatureUrl;
              const effStampUrl = sigAssets.stampUrl || getSavedSignatureAssets().stampUrl;
              const activeLayer =
                selectedMediaLayer ||
                (effSigUrl ? 'signature' : effStampUrl ? 'stamp' : null);
              const activePlacement =
                activeLayer === 'stamp'
                  ? config.stampPlacement || DEFAULT_STAMP_PLACEMENT
                  : config.signaturePlacement || DEFAULT_SIGNATURE_PLACEMENT;

              return (
                <div className="space-y-4 animate-in fade-in duration-150">
                  {/* Draw / Design Studio Drawer Toggle Header */}
                  <div className="p-3 rounded-xl border border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      <Stamp size={15} className="text-amber-400 shrink-0" />
                      <span className="font-semibold text-[var(--text)]">
                        Order Certification Assets ({effSigUrl ? 'Sign ✓' : 'No Sign'} · {effStampUrl ? 'Stamp ✓' : 'No Stamp'})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCertDrawer(prev => !prev)}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold transition cursor-pointer"
                    >
                      {showCertDrawer ? 'Hide Draw & Stamp Maker' : 'Draw / Design Stamp & Sign'}
                    </button>
                  </div>

                  {showCertDrawer && (
                    <OfficialCertificationStudio
                      compact
                      signatureUrl={effSigUrl}
                      stampUrl={effStampUrl}
                      companyName={companyName}
                      companyTagline={subtitle}
                      onSaveAssets={(nextSig, nextStamp) => {
                        const updated = saveSignatureAssets(nextSig, nextStamp);
                        setSigAssets(updated);
                        if (nextSig) setConfig(prev => ({ ...prev, showOfficialSignature: true }));
                        if (nextStamp) setConfig(prev => ({ ...prev, showOfficialStamp: true }));
                      }}
                    />
                  )}

                  {/* Asset Upload & Quick Replace Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-12 h-9 rounded-lg border border-[var(--steel-line)] bg-white flex items-center justify-center overflow-hidden shrink-0">
                          {effSigUrl ? (
                            <img
                              src={effSigUrl}
                              alt="Signature preview"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <PenTool size={15} className="text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text)] truncate">Authorized Signature</div>
                          <div className="text-[11px] text-[var(--text-dim)] truncate">
                            {effSigUrl ? 'Ready on document' : 'Not uploaded or drawn'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] hover:border-amber-500 text-xs font-medium text-[var(--text)] cursor-pointer transition flex items-center gap-1">
                          <Upload size={12} />
                          <span>{isUploadingAsset === 'signature' ? '...' : effSigUrl ? 'Replace' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={e => {
                              handleUploadAsset('signature', e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {effSigUrl && (
                          <button
                            type="button"
                            onClick={() => handleClearAsset('signature')}
                            title="Remove signature"
                            className="p-1.5 rounded-lg border border-[var(--steel-line)] hover:border-red-500 text-[var(--text-dim)] hover:text-red-400 transition"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="p-3 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-12 h-9 rounded-lg border border-[var(--steel-line)] bg-white flex items-center justify-center overflow-hidden shrink-0">
                          {effStampUrl ? (
                            <img
                              src={effStampUrl}
                              alt="Official stamp preview"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <Move size={15} className="text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text)] truncate">Official Rubber Stamp</div>
                          <div className="text-[11px] text-[var(--text-dim)] truncate">
                            {effStampUrl ? 'Ready on document' : 'Not uploaded or drawn'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <label className="px-2.5 py-1.5 rounded-lg border border-[var(--steel-line)] hover:border-amber-500 text-xs font-medium text-[var(--text)] cursor-pointer transition flex items-center gap-1">
                          <Upload size={12} />
                          <span>{isUploadingAsset === 'stamp' ? '...' : effStampUrl ? 'Replace' : 'Upload'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={e => {
                              handleUploadAsset('stamp', e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        {effStampUrl && (
                          <button
                            type="button"
                            onClick={() => handleClearAsset('stamp')}
                            title="Remove official stamp"
                            className="p-1.5 rounded-lg border border-[var(--steel-line)] hover:border-red-500 text-[var(--text-dim)] hover:text-red-400 transition"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Interactive Drag & Resize Document Canvas */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--text)]">
                        Interactive Document Footer Canvas
                      </span>
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-dim)]">
                        <button
                          type="button"
                          onClick={() => applyPlacementPreset('default')}
                          className="px-2 py-1 rounded border border-[var(--steel-line)] hover:border-amber-500 hover:text-[var(--text)] transition"
                        >
                          Default Right
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPlacementPreset('overlap')}
                          className="px-2 py-1 rounded border border-[var(--steel-line)] hover:border-amber-500 hover:text-[var(--text)] transition"
                        >
                          Seal Over Sign
                        </button>
                        <button
                          type="button"
                          onClick={() => applyPlacementPreset('centered')}
                          className="px-2 py-1 rounded border border-[var(--steel-line)] hover:border-amber-500 hover:text-[var(--text)] transition"
                        >
                          Centered
                        </button>
                      </div>
                    </div>

                    <SignatureStampCanvas
                      mode="studio"
                      config={config}
                      signatureUrl={effSigUrl}
                      stampUrl={effStampUrl}
                      companyName={companyName}
                      selectedLayer={selectedMediaLayer}
                      onSelectLayer={setSelectedMediaLayer}
                      onChangePlacement={handlePlacementChange}
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-dim)]">
                      <span>Drag image to reposition · Drag bottom-right amber corner to resize</span>
                      {activeLayer && (
                        <span className="font-mono tabular-nums text-[var(--text)]">
                          {activeLayer === 'signature' ? 'Sign' : 'Stamp'}: X {activePlacement.xPct}% · Y{' '}
                          {activePlacement.yPct}% · W {activePlacement.wPct}% · H {activePlacement.hPct}%
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Precision Scale & Position Controls */}
                  {activeLayer && (effSigUrl || effStampUrl) && (
                    <div className="p-3 rounded-xl border border-[var(--steel-line)] bg-[var(--panel-raised)] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!effSigUrl}
                            onClick={() => setSelectedMediaLayer('signature')}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                              activeLayer === 'signature'
                                ? 'bg-amber-500 text-black'
                                : 'text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)]'
                            } disabled:opacity-40`}
                          >
                            Edit Signature
                          </button>
                          <button
                            type="button"
                            disabled={!effStampUrl}
                            onClick={() => setSelectedMediaLayer('stamp')}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition ${
                              activeLayer === 'stamp'
                                ? 'bg-amber-500 text-black'
                                : 'text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)]'
                            } disabled:opacity-40`}
                          >
                            Edit Stamp
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={handleSaveAsDefault}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold transition"
                        >
                          <Check size={13} />
                          <span>{savedNotification ? 'Placement Saved!' : 'Save Placement & Style'}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono tabular-nums">
                        <label className="space-y-1">
                          <span className="flex justify-between text-[var(--text-dim)]">
                            <span>Width</span>
                            <span>{activePlacement.wPct}%</span>
                          </span>
                          <input
                            type="range"
                            min={8}
                            max={60}
                            step={0.5}
                            value={activePlacement.wPct}
                            onChange={e => {
                              const wPct = Number(e.target.value);
                              handlePlacementChange(activeLayer, {
                                ...activePlacement,
                                wPct,
                                xPct: Math.min(activePlacement.xPct, 100 - wPct)
                              });
                            }}
                            className="w-full accent-amber-500"
                          />
                        </label>

                        <label className="space-y-1">
                          <span className="flex justify-between text-[var(--text-dim)]">
                            <span>Height</span>
                            <span>{activePlacement.hPct}%</span>
                          </span>
                          <input
                            type="range"
                            min={18}
                            max={92}
                            step={1}
                            value={activePlacement.hPct}
                            onChange={e => {
                              const hPct = Number(e.target.value);
                              handlePlacementChange(activeLayer, {
                                ...activePlacement,
                                hPct,
                                yPct: Math.min(activePlacement.yPct, 100 - hPct)
                              });
                            }}
                            className="w-full accent-amber-500"
                          />
                        </label>

                        <label className="space-y-1">
                          <span className="flex justify-between text-[var(--text-dim)]">
                            <span>Horizontal X</span>
                            <span>{activePlacement.xPct}%</span>
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(0, 100 - activePlacement.wPct)}
                            step={0.5}
                            value={activePlacement.xPct}
                            onChange={e =>
                              handlePlacementChange(activeLayer, {
                                ...activePlacement,
                                xPct: Number(e.target.value)
                              })
                            }
                            className="w-full accent-amber-500"
                          />
                        </label>

                        <label className="space-y-1">
                          <span className="flex justify-between text-[var(--text-dim)]">
                            <span>Vertical Y</span>
                            <span>{activePlacement.yPct}%</span>
                          </span>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(0, 100 - activePlacement.hPct)}
                            step={0.5}
                            value={activePlacement.yPct}
                            onChange={e =>
                              handlePlacementChange(activeLayer, {
                                ...activePlacement,
                                yPct: Number(e.target.value)
                              })
                            }
                            className="w-full accent-amber-500"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* Quick Visibility Toggles & Certification Caption */}
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      <label className="flex items-center gap-2 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.showOfficialSignature !== false}
                          onChange={e => setConfig(prev => ({ ...prev, showOfficialSignature: e.target.checked }))}
                          className="rounded accent-amber-500"
                        />
                        <span className="text-[var(--text)] truncate">Overlay Sign</span>
                      </label>
                      <label className="flex items-center gap-2 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.showOfficialStamp !== false}
                          onChange={e => setConfig(prev => ({ ...prev, showOfficialStamp: e.target.checked }))}
                          className="rounded accent-amber-500"
                        />
                        <span className="text-[var(--text)] truncate">Overlay Stamp</span>
                      </label>
                      <label className="flex items-center gap-2 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.showSignatureLine}
                          onChange={e => setConfig(prev => ({ ...prev, showSignatureLine: e.target.checked }))}
                          className="rounded accent-amber-500"
                        />
                        <span className="text-[var(--text)] truncate">Sign Line</span>
                      </label>
                      <label className="flex items-center gap-2 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.showQrCode !== false}
                          onChange={e => setConfig(prev => ({ ...prev, showQrCode: e.target.checked }))}
                          className="rounded accent-amber-500"
                        />
                        <span className="text-[var(--text)] truncate">QR Verify</span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <label className="text-[var(--text-dim)] shrink-0">Certification Caption:</label>
                      <input
                        type="text"
                        value={config.certificationLabel ?? 'Authorized Signature & Official Stamp'}
                        onChange={e => setConfig(prev => ({ ...prev, certificationLabel: e.target.value }))}
                        placeholder="Authorized Signature & Official Stamp"
                        className="flex-1 min-w-[180px] bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        {/* Export Ready Success Banner */}
        {exportSuccess && (
          <div className="mx-5 my-2 p-3 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-1">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold text-xs">✓</span>
              <div>
                <p className="text-xs font-bold text-emerald-300">Document generated successfully!</p>
                <p className="text-[11px] text-[var(--text-dim)]">If your browser blocked the automatic download, click below:</p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {exportSuccess.pdfDataUrl && (
                <a
                  href={exportSuccess.pdfDataUrl}
                  download={exportSuccess.pdfFileName || `${payload.filename}.pdf`}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition shadow"
                >
                  <Download size={13} />
                  <span>Download PDF</span>
                </a>
              )}
              {exportSuccess.jpgDataUrl && (
                <a
                  href={exportSuccess.jpgDataUrl}
                  download={exportSuccess.jpgFileName || `${payload.filename}.jpg`}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold transition shadow"
                >
                  <Download size={13} />
                  <span>Download JPG</span>
                </a>
              )}
              <button
                type="button"
                disabled={isSharing}
                onClick={handleShareToApps}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow"
                title="Send to WhatsApp, Gmail, Drive or native apps"
              >
                <Share2 size={13} />
                <span>{isSharing ? 'Opening Apps...' : 'Share to Apps'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrintTable}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-slate-400 text-xs font-semibold text-[var(--text)] transition"
              >
                <Printer size={13} />
                <span>Print Document</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold transition"
              >
                Done
              </button>
            </div>
          </div>
        )}

        {/* Modal Action Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--steel-line)] bg-[var(--panel-raised)] shrink-0">
          <div className="text-xs text-[var(--text-dim)] font-mono">
            Output: <span className="text-[var(--text)] font-bold">{payload.filename}.[pdf/jpg]</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleShareToApps}
              disabled={isExporting || isSharing}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500 hover:text-black text-xs font-semibold text-emerald-400 transition"
              title="Share document directly to WhatsApp, Drive, Gmail or native apps"
            >
              <Share2 size={14} />
              <span>{isSharing ? 'Sharing...' : 'Share to Apps'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintTable}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--steel-line)] hover:border-slate-400 text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition"
              title="Print directly or preview paper output"
            >
              <Printer size={14} />
              <span>Print</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="px-3 py-2 rounded-xl border border-[var(--steel-line)] hover:border-slate-400 text-xs font-semibold text-[var(--text-dim)] hover:text-[var(--text)] transition"
            >
              {exportSuccess ? 'Close' : 'Cancel'}
            </button>

            <button
              type="button"
              onClick={handleExportPDF}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600/15 border border-red-500/40 hover:bg-red-600 hover:text-white text-xs font-semibold text-red-400 transition shadow-sm"
              title="Download vector PDF"
            >
              <FileDown size={14} />
              <span>Export PDF</span>
            </button>

            <button
              type="button"
              onClick={handleExportJPG}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500 hover:text-black text-xs font-semibold text-amber-400 transition shadow-sm"
              title="Download high-resolution JPG image"
            >
              <ImageIcon size={14} />
              <span>Export JPG</span>
            </button>

            <button
              type="button"
              onClick={handleExportBoth}
              disabled={isExporting}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--yellow)] hover:bg-amber-400 text-black text-xs font-bold transition shadow-md"
              title="Download both PDF and JPG formats at once"
            >
              <FileDown size={14} />
              <span>Export Both</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
