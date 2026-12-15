import React, { useEffect, useState } from 'react';
import {
  X,
  Printer,
  Download,
  FileText,
  Check,
  CreditCard,
  Building,
  Calendar,
  Clock,
  Image as ImageIcon,
  Loader2,
  ShieldCheck,
  Eye,
  Truck,
  Sliders,
  Share2,
  MessageCircle,
  MessageSquare,
  Phone
} from 'lucide-react';
import { Transaction, CustomerPayment, AppLanguage, PrintPageSetup, Factory } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt, amountInWordsEnglish, amountInWordsUrdu } from '../utils/helpers';
import {
  exportSingleTransactionPDF,
  printStyledTransactionDocument,
  printThermalReceiptDocument,
  parseTransactionItems
} from '../utils/transactionPdf';
import { exportSingleTransactionJPG } from '../utils/exportManager';
import { shareExportFile } from '../utils/universalDownloader';
import { GatePassViewerModal } from './GatePassViewerModal';
import { PrintPageSetupModal } from './PrintPageSetupModal';
import { getEffectivePageSetup, PAPER_SIZE_SPECS } from '../utils/printSetupHelper';
import { buildOrderDetailsUrl, getQrVectorData } from '../utils/qrCodeHelper';
import { getSavedSignatureAssets, subscribeToSignatureAssets } from '../utils/signatureStore';
import { getSavedExportConfig } from '../utils/exportSettingsHelper';
import {
  shareOrderOnWhatsApp,
  resolveOrderClientContact,
  formatOrderWhatsAppMessage
} from '../utils/whatsappShare';
import { shareOrderViaSms } from '../utils/smsShare';
import { hapticTap } from '../utils/haptics';

interface TransactionPdfModalProps {
  transaction: Transaction | null;
  customerPayments: CustomerPayment[];
  factories?: Factory[];
  companyName: string;
  language: AppLanguage;
  onClose: () => void;
  onRecordPayment?: (txn: Transaction) => void;
}

export const TransactionPdfModal: React.FC<TransactionPdfModalProps> = ({
  transaction,
  customerPayments,
  factories = [],
  companyName,
  language,
  onClose,
  onRecordPayment
}) => {
  const [copied, setCopied] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfSuccess, setPdfSuccess] = useState(false);
  const [isGeneratingJpg, setIsGeneratingJpg] = useState(false);
  const [jpgSuccess, setJpgSuccess] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [shareSuccess, setShareSuccess] = useState(false);
  const [isViewingGatePass, setIsViewingGatePass] = useState(false);
  const [pageSetup, setPageSetup] = useState<PrintPageSetup>(getEffectivePageSetup);
  const [isPageSetupOpen, setIsPageSetupOpen] = useState(false);
  const [isSharingPdf, setIsSharingPdf] = useState(false);
  const [sharePdfSuccess, setSharePdfSuccess] = useState(false);
  const [whatsappShared, setWhatsappShared] = useState(false);
  const [smsShared, setSmsShared] = useState(false);
  const [signatureAssets, setSignatureAssets] = useState(() => getSavedSignatureAssets());

  useEffect(() => {
    setSignatureAssets(getSavedSignatureAssets());
    return subscribeToSignatureAssets(assets => setSignatureAssets(assets));
  }, []);

  useEffect(() => {
    setWhatsappShared(false);
    setSmsShared(false);
  }, [transaction?.id]);

  if (!transaction) return null;

  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;
  const exportConfig = getSavedExportConfig();

  const relevantPayments = customerPayments.filter(p => p.txnId === transaction.id);
  const paymentsSum = relevantPayments.reduce((s, p) => s + p.amount, 0);
  const totalPaid = transaction.paid
    ? Math.max(paymentsSum, transaction.total)
    : Math.min(paymentsSum, transaction.total);
  const dueAmount = Math.max(0, transaction.total - totalPaid);
  const isPaid = dueAmount <= 0;
  const isPartial = totalPaid > 0 && dueAmount > 0;
  const items = parseTransactionItems(transaction);
  const showQrPreview =
    pageSetup.includeQrCode !== false && exportConfig.showQrCode !== false;
  const orderQrUrl = buildOrderDetailsUrl(transaction.id);
  const qrVector = showQrPreview ? getQrVectorData(orderQrUrl, 2) : null;

  const handleShareInvoice = async (targetFormat: 'jpg' | 'pdf' = 'jpg') => {
    try {
      if (targetFormat === 'pdf') {
        setIsSharingPdf(true);
        const res = await exportSingleTransactionPDF({
          transaction,
          customerPayments,
          companyName,
          pageSetup,
          signatureUrl: signatureAssets.signatureUrl,
          stampUrl: signatureAssets.stampUrl
        });
        if (res?.blob) {
          await shareExportFile({
            fileName: res.fileName,
            content: res.blob,
            dataUrl: res.dataUrl,
            title: `Invoice #${transaction.id} — ${transaction.factory || 'Walk-in'} (Rs ${fmt(transaction.total)})`,
            format: 'pdf',
            mimeType: 'application/pdf'
          });
          setSharePdfSuccess(true);
          setTimeout(() => setSharePdfSuccess(false), 2500);
        }
      } else {
        setIsSharing(true);
        const dataUrl = await exportSingleTransactionJPG({
          transaction,
          customerPayments,
          companyName,
          signatureUrl: signatureAssets.signatureUrl,
          stampUrl: signatureAssets.stampUrl
        });
        const cleanCustomer = (transaction.factory || 'WalkIn').replace(/[^a-zA-Z0-9_-]/g, '_');
        const fileName = `Invoice_${transaction.id}_${cleanCustomer}.jpg`;
        await shareExportFile({
          fileName,
          dataUrl,
          title: `Invoice #${transaction.id} — ${transaction.factory || 'Walk-in'} (Rs ${fmt(transaction.total)})`,
          format: 'jpg',
          mimeType: 'image/jpeg'
        });
        setShareSuccess(true);
        setTimeout(() => setShareSuccess(false), 2500);
      }
    } catch (err) {
      console.warn('Share invoice error:', err);
    } finally {
      setIsSharing(false);
      setIsSharingPdf(false);
    }
  };

  const handleDownloadPdf = async () => {
    try {
      setIsGeneratingPdf(true);
      await exportSingleTransactionPDF({
        transaction,
        customerPayments,
        companyName,
        pageSetup,
        signatureUrl: signatureAssets.signatureUrl,
        stampUrl: signatureAssets.stampUrl
      });
      setPdfSuccess(true);
      setTimeout(() => setPdfSuccess(false), 2500);
    } catch (err) {
      console.error('Error generating PDF', err);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleDownloadJpg = async () => {
    try {
      setIsGeneratingJpg(true);
      await exportSingleTransactionJPG({
        transaction,
        customerPayments,
        companyName,
        signatureUrl: signatureAssets.signatureUrl,
        stampUrl: signatureAssets.stampUrl
      });
      setJpgSuccess(true);
      setTimeout(() => setJpgSuccess(false), 2500);
    } catch (err) {
      console.error('Error generating JPG', err);
    } finally {
      setIsGeneratingJpg(false);
    }
  };

  const handlePrintDocument = () => {
    printStyledTransactionDocument({
      transaction,
      customerPayments,
      companyName,
      pageSetup,
      signatureUrl: signatureAssets.signatureUrl,
      stampUrl: signatureAssets.stampUrl
    });
  };

  const handlePrintThermal = () => {
    printThermalReceiptDocument({
      transaction,
      customerPayments,
      companyName,
      pageSetup,
      signatureUrl: signatureAssets.signatureUrl,
      stampUrl: signatureAssets.stampUrl
    });
  };

  const clientContact = resolveOrderClientContact(transaction, factories);

  const handleCopySummary = () => {
    const summary = formatOrderWhatsAppMessage({
      transaction,
      customerPayments,
      companyName,
      variant: 'invoice'
    });
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(summary).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShareWhatsApp = async () => {
    hapticTap();
    try {
      await shareOrderOnWhatsApp({
        transaction,
        customerPayments,
        companyName,
        factories,
        variant: 'invoice'
      });
      setWhatsappShared(true);
      setTimeout(() => setWhatsappShared(false), 2500);
    } catch (err) {
      console.warn('WhatsApp invoice share error:', err);
    }
  };

  const handleShareSms = async () => {
    hapticTap();
    try {
      await shareOrderViaSms({
        transaction,
        customerPayments,
        companyName,
        factories,
        variant: 'invoice'
      });
      setSmsShared(true);
      setTimeout(() => setSmsShared(false), 2500);
    } catch (err) {
      console.warn('SMS invoice share error:', err);
    }
  };

  const paperSpec = PAPER_SIZE_SPECS[pageSetup.paperSize] || PAPER_SIZE_SPECS.a4;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-5 font-mono overflow-y-auto">
      <div className="w-full max-w-3xl max-w-full overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] my-auto animate-in fade-in zoom-in-95 duration-150">
        
        {/* Modal Top Bar */}
        <div className="p-3 sm:p-4 bg-[var(--panel-raised)] border-b border-[var(--steel-line)] flex items-center justify-between flex-wrap gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)]">
              <FileText size={18} />
            </div>
            <div>
              <h3 className="font-serif font-bold text-base text-[var(--text)] flex items-center gap-2">
                <span>Invoice #{transaction.id}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold uppercase tracking-wider ${
                    isPaid
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : isPartial
                      ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                      : 'bg-red-500/15 text-red-400 border border-red-500/30'
                  }`}
                >
                  {isPaid ? 'PAID' : isPartial ? 'PARTIAL' : 'UNPAID'}
                </span>
              </h3>
              <p className="text-[11px] text-[var(--text-dim)]">
                Formatted Document Layout & PDF Export
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setIsPageSetupOpen(true)}
              title="Configure paper size (A4, Letter, Legal, etc.), orientation (portrait/landscape), margins & scaling"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs text-[var(--text)] hover:text-[var(--yellow)] font-bold transition cursor-pointer"
            >
              <Sliders size={14} className="text-[var(--yellow)]" />
              <span className="hidden sm:inline">Page Setup</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/40 text-[var(--yellow)] font-mono uppercase">
                {paperSpec.id} · {pageSetup.orientation === 'landscape' ? 'Land' : 'Port'}
              </span>
            </button>

            <button
              type="button"
              onClick={handlePrintThermal}
              title="Print layout formatted specifically for 80mm/58mm thermal receipt printers"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs text-[var(--text)] hover:text-[var(--yellow)] font-bold transition cursor-pointer"
            >
              <Printer size={14} />
              <span className="hidden sm:inline">Thermal Receipt</span>
              <span className="sm:hidden text-[10px]">Thermal</span>
            </button>

            <button
              type="button"
              onClick={handlePrintDocument}
              title="Print formatted document or save as PDF"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs text-[var(--text)] hover:text-[var(--yellow)] font-bold transition cursor-pointer"
            >
              <Printer size={14} />
              <span className="hidden sm:inline">Print / Save PDF</span>
              <span className="sm:hidden text-[10px]">Print</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              title="Direct PDF file download"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer shadow-xs active:scale-95 ${
                pdfSuccess
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                  : 'bg-[var(--panel-raised)] border-[var(--steel-line)] hover:border-[var(--yellow)] text-[var(--text)] hover:text-[var(--yellow)]'
              }`}
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 size={14} className="animate-spin text-[var(--yellow)]" />
                  <span>PDF...</span>
                </>
              ) : pdfSuccess ? (
                <>
                  <Check size={14} className="text-emerald-400" />
                  <span>Saved!</span>
                </>
              ) : (
                <>
                  <Download size={14} />
                  <span>PDF</span>
                </>
              )}
            </button>

            {/* Direct WhatsApp Formatted Message Button */}
            <button
              type="button"
              onClick={handleShareWhatsApp}
              title={
                clientContact.phoneDigits
                  ? `Send formatted invoice summary via WhatsApp to ${clientContact.rawContact}`
                  : 'Send formatted invoice summary via WhatsApp'
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer shadow-xs active:scale-95 ${
                whatsappShared
                  ? 'bg-emerald-500 border-emerald-400 text-black'
                  : 'bg-emerald-500/20 border-emerald-500/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black'
              }`}
            >
              {whatsappShared ? <Check size={14} strokeWidth={2.5} /> : <MessageCircle size={14} />}
              <span>{whatsappShared ? 'WhatsApp Sent!' : 'WhatsApp'}</span>
            </button>

            {/* Direct Cellular SMS Short Summary Button */}
            <button
              type="button"
              onClick={handleShareSms}
              title={
                clientContact.phoneDigits
                  ? `Send short invoice & balance summary via cellular SMS to ${clientContact.rawContact}`
                  : 'Send short invoice & balance summary via cellular SMS'
              }
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer shadow-xs active:scale-95 ${
                smsShared
                  ? 'bg-sky-500 border-sky-400 text-black'
                  : 'bg-sky-500/20 border-sky-500/50 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-black'
              }`}
            >
              {smsShared ? <Check size={14} strokeWidth={2.5} /> : <MessageSquare size={14} />}
              <span>{smsShared ? 'SMS Opened!' : 'SMS'}</span>
            </button>

            {/* Share PDF Button */}
            <button
              type="button"
              onClick={() => handleShareInvoice('pdf')}
              disabled={isSharingPdf || isGeneratingPdf}
              title="Send actual PDF Invoice file to WhatsApp, Gmail, Drive, or native apps"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer shadow-xs active:scale-95 ${
                sharePdfSuccess
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500 hover:text-black'
              }`}
            >
              {isSharingPdf ? (
                <>
                  <Loader2 size={14} className="animate-spin text-emerald-400" />
                  <span>Sharing PDF...</span>
                </>
              ) : sharePdfSuccess ? (
                <>
                  <Check size={14} className="text-emerald-400" />
                  <span>PDF Shared!</span>
                </>
              ) : (
                <>
                  <Share2 size={14} />
                  <span>Share PDF</span>
                </>
              )}
            </button>

            {/* Share JPG Image Button */}
            <button
              type="button"
              onClick={() => handleShareInvoice('jpg')}
              disabled={isSharing || isGeneratingJpg}
              title="Send actual JPG Invoice image to WhatsApp, Gmail, Drive, or native apps"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer shadow-xs active:scale-95 ${
                shareSuccess
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400 hover:bg-emerald-500 hover:text-black'
              }`}
            >
              {isSharing ? (
                <>
                  <Loader2 size={14} className="animate-spin text-emerald-400" />
                  <span>Sharing JPG...</span>
                </>
              ) : shareSuccess ? (
                <>
                  <Check size={14} className="text-emerald-400" />
                  <span>JPG Shared!</span>
                </>
              ) : (
                <>
                  <Share2 size={14} />
                  <span>Share JPG</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadJpg}
              disabled={isGeneratingJpg}
              title="Direct high-resolution JPG image download & save to Gallery"
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer shadow-sm active:scale-95 ${
                jpgSuccess
                  ? 'bg-emerald-500 text-white'
                  : 'bg-[var(--yellow)] text-[var(--canvas)] hover:brightness-110'
              }`}
            >
              {isGeneratingJpg ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>JPG...</span>
                </>
              ) : jpgSuccess ? (
                <>
                  <Check size={14} />
                  <span>JPG Saved!</span>
                </>
              ) : (
                <>
                  <ImageIcon size={14} />
                  <span>Export JPG</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer ml-1"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Formatted Invoice Preview Scrollable Container */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain p-3 sm:p-6 space-y-4 sm:space-y-5 text-xs bg-[var(--bg)]">
          
          {/* Paper / Sheet Container */}
          <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl shadow-lg p-3 sm:p-8 space-y-5">
            
            {/* Hazard Stripe Header */}
            <div className="hazard-bar rounded-sm" />

            {/* Brand Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[var(--steel-line)] pb-5">
              <div className="flex items-center gap-3.5">
                <div className="p-2 bg-white rounded-xl shadow-md border border-slate-200/80 shrink-0">
                  <img
                    src="/falcon-theme-rod-logo.svg"
                    alt="Falcon Rod Maker"
                    className="h-14 sm:h-16 w-auto object-contain"
                  />
                </div>
                <div>
                  <div className="inline-block px-2 py-0.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] text-[var(--yellow)] font-bold uppercase tracking-wider mb-1">
                    ★ TAX INVOICE & DISPATCH MEMO ★
                  </div>
                  <h2 className="font-serif font-black text-lg text-[var(--text)] leading-tight">
                    {companyName || 'Falcon Rod Maker'}
                  </h2>
                  <p className="text-[11px] text-[var(--text-dim)] mt-0.5">
                    Industrial Fan Accessories & Workshop POS · Gujrat, Pakistan
                  </p>
                </div>
              </div>

              <div className="bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3.5 text-right space-y-1">
                <div className="text-[10px] text-[var(--text-dim)] uppercase font-semibold">Invoice Number</div>
                <div className="text-lg font-black text-[var(--yellow)]">#{transaction.id}</div>
                <div className="text-[10px] text-[var(--text-dim)] flex items-center justify-end gap-1">
                  <Calendar size={11} />
                  <span>{transaction.date}</span>
                  {transaction.time && (
                    <>
                      <Clock size={11} className="ml-1" />
                      <span>{transaction.time}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Meta Grid: Billed Account, Payment Status & Gate Pass Clearance */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider flex items-center gap-1.5 mb-1.5">
                  <Building size={12} />
                  <span>Customer / Account</span>
                </div>
                <div className="text-sm font-bold text-[var(--text)] truncate">
                  {transaction.factory || 'Walk-in Counter Order'}
                </div>
                {clientContact.rawContact && (
                  <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5 flex items-center gap-1">
                    <Phone size={10} />
                    <span>{clientContact.rawContact}</span>
                  </div>
                )}
                <div className="text-[10px] text-[var(--text-dim)] mt-1">
                  Status: <span className="text-[var(--text)] font-semibold">{transaction.confirmed ? 'Confirmed Order' : 'Draft / Unconfirmed'}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider mb-1.5">
                  Payment Status
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${
                      isPaid
                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                        : isPartial
                        ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                        : 'bg-red-500/15 text-red-400 border border-red-500/30'
                    }`}
                  >
                    {isPaid ? 'PAID / CLEARED' : isPartial ? 'PARTIAL' : 'UNPAID'}
                  </span>
                </div>
                <div className="text-[10px] text-[var(--text-dim)] mt-1.5">
                  Terms: <span className="text-[var(--text)]">{transaction.method || 'Ledger'}</span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)]">
                <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider flex items-center gap-1.5 mb-1.5">
                  <Truck size={12} />
                  <span>Gate Pass Clearance</span>
                </div>
                {transaction.receiptUrl ? (
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 bg-emerald-500/15 px-2 py-0.5 rounded border border-emerald-500/30 uppercase">
                      <ShieldCheck size={11} strokeWidth={2.5} />
                      <span>Verified & Dispatched</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsViewingGatePass(true)}
                      className="mt-1.5 text-[10px] font-bold text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Eye size={11} />
                      <span>View Uploaded Gate Pass</span>
                    </button>
                  </div>
                ) : (
                  <div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400 bg-amber-500/15 px-2 py-0.5 rounded border border-amber-500/30 uppercase">
                      Pending Upload
                    </span>
                    <div className="text-[10px] text-[var(--text-dim)] mt-1">
                      Required for workshop clearance
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Line Items Table */}
            <div className="border border-[var(--steel-line)] rounded-xl overflow-x-auto max-w-full ledger-scroll-container ledger-card-shell p-2 sm:p-0">
              <table className="w-full text-left border-collapse text-xs sm:min-w-[560px] ledger-responsive-table">
                <thead>
                  <tr className="bg-[var(--panel-raised)] border-b border-[var(--steel-line)] text-[10px] font-bold text-[var(--yellow)] uppercase tracking-wider">
                    <th className="py-2.5 px-3 w-8">#</th>
                    <th className="py-2.5 px-3">Product Description</th>
                    <th className="py-2.5 px-3">Size</th>
                    <th className="py-2.5 px-3">Color</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Rate (Rs)</th>
                    <th className="py-2.5 px-3 text-right">Total (Rs)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--steel-line)]">
                  {items.map((item, idx) => (
                    <tr key={idx} className="hover:bg-[var(--panel-raised)]/50 transition">
                      <td className="py-2.5 px-3 text-[var(--text-dim)] tabular-nums" data-label="Item #" data-card-role="header-row">
                        <span>#{idx + 1}</span>
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-[var(--text)]" data-label="Product Description" data-card-role="primary">
                        <div>{item.name}</div>
                        {(item.batchId || item.trackingNumber) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[9px] font-mono font-normal">
                            {item.batchId && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--yellow)]/10 text-[var(--yellow)] border border-[var(--yellow)]/20">
                                Batch: {item.batchId}
                              </span>
                            )}
                            {item.trackingNumber && (
                              <span className="px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-300 border border-purple-500/20">
                                Trk: {item.trackingNumber}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-dim)]" data-label="Size" data-card-role="metric">
                        <span>{item.size || '-'}</span>
                      </td>
                      <td className="py-2.5 px-3 text-[var(--text-dim)]" data-label="Color" data-card-role="metric">
                        <span>{item.color || '-'}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[var(--text)] tabular-nums whitespace-nowrap" data-label="Qty" data-card-role="metric">
                        <span>{item.qty}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right text-[var(--text-dim)] tabular-nums whitespace-nowrap" data-label="Rate" data-card-role="metric">
                        <span>{fmt(item.rate)}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-[var(--yellow)] tabular-nums whitespace-nowrap" data-label="Total" data-card-role="metric">
                        <span>{fmt(item.total)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Financial Summary & Amount in Words */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-3">
                <div>
                  <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider">
                    Amount in Words (English)
                  </div>
                  <div className="text-xs font-semibold text-[var(--text)] mt-1 leading-relaxed">
                    {amountInWordsEnglish(transaction.total)}
                  </div>
                </div>

                <div className="border-t border-[var(--steel-line)] pt-2.5">
                  <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider">
                    Amount in Words (Urdu)
                  </div>
                  <div className="text-sm font-bold text-[var(--yellow)] mt-1 font-serif leading-relaxed" dir="rtl">
                    {amountInWordsUrdu(transaction.total)}
                  </div>
                </div>

                {relevantPayments.length > 0 && (
                  <div className="border-t border-[var(--steel-line)] pt-2.5 space-y-1">
                    <div className="text-[10px] font-bold text-[var(--text-dim)] uppercase tracking-wider">
                      Recorded Payment Receipts
                    </div>
                    {relevantPayments.map(p => (
                      <div key={p.id} className="text-[10px] text-[var(--text-dim)] flex justify-between">
                        <span>• {p.date} ({p.method}):</span>
                        <span className="text-emerald-400 font-bold">{fmt(p.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex flex-col justify-between space-y-3">
                <div className="space-y-2">
                  <div className="flex justify-between text-xs text-[var(--text-dim)]">
                    <span>Order Subtotal:</span>
                    <span className="font-bold text-[var(--text)]">{fmt(transaction.total)}</span>
                  </div>
                  <div className="flex justify-between text-xs text-[var(--text-dim)]">
                    <span>Amount Received:</span>
                    <span className="font-bold text-emerald-400">{fmt(totalPaid)}</span>
                  </div>
                  <div className="border-t border-[var(--steel-line)] pt-2 flex justify-between text-sm font-bold">
                    <span className="text-[var(--text)]">Balance Due:</span>
                    <span className={dueAmount > 0 ? 'text-red-400' : 'text-emerald-400'}>
                      {fmt(dueAmount)}
                    </span>
                  </div>
                </div>

                {dueAmount > 0 && onRecordPayment && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRecordPayment(transaction);
                    }}
                    className="w-full py-2 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)] text-[var(--yellow)] font-bold text-xs hover:bg-[var(--yellow)]/25 flex items-center justify-center gap-1.5 transition"
                  >
                    <CreditCard size={13} />
                    <span>Record Payment for Balance</span>
                  </button>
                )}
              </div>
            </div>

            {/* Authorized Signatures, Seal & QR Verification */}
            <div className="border-t border-[var(--steel-line)] pt-5 flex flex-col sm:flex-row items-stretch sm:items-end justify-between gap-4">
              {qrVector && (
                <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] shrink-0">
                  <div className="p-1 bg-white rounded-lg border border-slate-200 shrink-0">
                    <svg
                      viewBox={qrVector.viewBox}
                      width={64}
                      height={64}
                      shapeRendering="crispEdges"
                      role="img"
                      aria-label={`Order ${transaction.id} QR Code`}
                    >
                      <rect width={qrVector.totalSize} height={qrVector.totalSize} fill="#ffffff" />
                      <path d={qrVector.pathD} fill="#000000" />
                    </svg>
                  </div>
                  <div className="text-[10px] leading-snug">
                    <div className="font-bold text-[var(--text)] uppercase tracking-wider">QR Order Verification</div>
                    <div className="text-[var(--yellow)] font-mono font-bold mt-0.5">#{transaction.id}</div>
                    <div className="text-[var(--text-dim)] mt-0.5">Scan for online ledger &amp; details</div>
                  </div>
                </div>
              )}

              <div className="flex-1 grid grid-cols-3 gap-3 sm:gap-4 text-center text-[10px] text-[var(--text-dim)]">
                <div className="flex flex-col justify-end">
                  <div className="h-12 flex items-end justify-center pb-1 border-b border-dashed border-[var(--steel-line)]">
                    {exportConfig.showSignatureLine !== false && signatureAssets.signatureUrl && (
                      <img
                        src={signatureAssets.signatureUrl}
                        alt="Authorized Signature"
                        className="max-h-11 max-w-full object-contain bg-white/95 rounded px-1"
                      />
                    )}
                  </div>
                  <div className="pt-2 font-bold uppercase">Prepared By (Counter)</div>
                </div>
                <div className="flex flex-col justify-end">
                  <div className="h-12 flex items-end justify-center pb-1 border-b border-dashed border-[var(--steel-line)]">
                    {exportConfig.showOfficialStamp !== false && signatureAssets.stampUrl && (
                      <img
                        src={signatureAssets.stampUrl}
                        alt="Official Factory Stamp"
                        className="max-h-11 max-w-full object-contain bg-white/95 rounded px-1"
                      />
                    )}
                  </div>
                  <div className="pt-2 font-bold uppercase">Dispatch &amp; QA Seal</div>
                </div>
                <div className="flex flex-col justify-end">
                  <div className="h-12 border-b border-dashed border-[var(--steel-line)]" />
                  <div className="pt-2 font-bold uppercase">Customer Receiver</div>
                </div>
              </div>
            </div>

            {/* Bottom Stamp Bar */}
            <div className="text-center text-[10px] text-[var(--text-dim)] border-t border-[var(--steel-line)] pt-3 flex items-center justify-between">
              <span>Falcon Rod Maker · Gujrat POS</span>
              <span>Computer Generated Document</span>
              <button
                type="button"
                onClick={handleCopySummary}
                className="hover:text-[var(--yellow)] transition flex items-center gap-1"
              >
                {copied ? <Check size={11} className="text-emerald-400" /> : null}
                <span>{copied ? 'Copied Summary' : 'Copy Summary'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-3 bg-[var(--panel-raised)] border-t border-[var(--steel-line)] flex items-center justify-between flex-wrap gap-2 shrink-0">
          <div className="text-[11px] text-[var(--text-dim)] flex items-center gap-2">
            <span>Setup: <strong className="text-[var(--text)] uppercase">{paperSpec.name} ({pageSetup.orientation})</strong></span>
            <button
              type="button"
              onClick={() => setIsPageSetupOpen(true)}
              className="text-[var(--yellow)] hover:underline font-bold text-xs cursor-pointer ml-1"
            >
              Change Setup
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleShareWhatsApp}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                whatsappShared
                  ? 'bg-emerald-500 border-emerald-400 text-black'
                  : 'bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500 hover:text-black'
              }`}
            >
              {whatsappShared ? <Check size={13} strokeWidth={2.5} /> : <MessageCircle size={13} />}
              <span>{whatsappShared ? 'WhatsApp Opened' : 'Send WhatsApp'}</span>
            </button>
            <button
              type="button"
              onClick={handleShareSms}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                smsShared
                  ? 'bg-sky-500 border-sky-400 text-black'
                  : 'bg-sky-500/15 border-sky-500/45 text-sky-700 dark:text-sky-300 hover:bg-sky-500 hover:text-black'
              }`}
              title="Open cellular Messages with short invoice & remaining balance summary"
            >
              {smsShared ? <Check size={13} strokeWidth={2.5} /> : <MessageSquare size={13} />}
              <span>{smsShared ? 'SMS Opened' : 'Send SMS'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintDocument}
              className="px-3 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-bold text-[var(--text)] transition flex items-center gap-1.5 cursor-pointer"
            >
              <Printer size={13} />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="px-4 py-1.5 rounded-lg bg-[var(--yellow)] text-[var(--canvas)] font-bold text-xs hover:brightness-110 transition flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={13} />
              <span>Download PDF</span>
            </button>
          </div>
        </div>
      </div>

      {isViewingGatePass && (
        <GatePassViewerModal
          transaction={transaction}
          onClose={() => setIsViewingGatePass(false)}
        />
      )}

      {isPageSetupOpen && (
        <PrintPageSetupModal
          isOpen={isPageSetupOpen}
          onClose={() => setIsPageSetupOpen(false)}
          onSaved={(newSetup) => setPageSetup(newSetup)}
          language={language}
        />
      )}
    </div>
  );
};
