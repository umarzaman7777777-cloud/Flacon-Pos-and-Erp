import { jsPDF } from 'jspdf';
import { InvestmentEntryType } from '../types';
import { fmt, todayISO } from './helpers';
import {
  InvestorFinancialSummary,
  InvestorRunningLedgerRow,
  PortfolioInvestmentSummary,
  ProfitShareBasis
} from './investmentMath';
import { drawJsPdfFalconLogo, warmFalconLogoPdfDataUrl } from './logoData';
import { getSavedExportConfig, hexToRgb } from './exportSettingsHelper';
import {
  drawJsPdfImageContained,
  ensurePdfReadySignatureAsset,
  getSavedSignatureAssets,
  warmPdfSignatureAssetsForExport
} from './signatureStore';
import { triggerUniversalDownload } from './universalDownloader';
import { recordExport } from './exportManager';

const ENTRY_TYPE_LABELS: Record<InvestmentEntryType, string> = {
  investment: 'Capital Deposit',
  payback: 'Principal Payback',
  profit_payout: 'Profit Payout'
};

function resolveStatusText(summary: InvestorFinancialSummary): string {
  switch (summary.status) {
    case 'settled':
      return 'Capital & Profit Settled';
    case 'principal_settled':
      return 'Principal Settled';
    case 'profit_due':
      return 'Profit Share Payable';
    case 'active_owed':
      return 'Principal Balance Active';
    default:
      return 'Profile Registered';
  }
}

function truncateTextToWidth(doc: jsPDF, text: string, maxWidth: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (doc.getTextWidth(clean) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

export interface GenerateInvestorStatementParams {
  companyName: string;
  summary: InvestorFinancialSummary;
  passbookRows: InvestorRunningLedgerRow[];
  portfolio: PortfolioInvestmentSummary;
  periodView: 'all' | 'monthly' | 'yearly';
  profitBasis: ProfitShareBasis;
  businessNetProfit: number;
  operatingProfitBeforeInvestments: number;
}

export async function generateInvestorStatementPdf(
  params: GenerateInvestorStatementParams
): Promise<void> {
  const {
    companyName,
    summary,
    passbookRows,
    portfolio,
    periodView,
    profitBasis,
    businessNetProfit,
    operatingProfitBeforeInvestments
  } = params;

  const { investor } = summary;
  const activeRows = passbookRows.filter(r => !r.record.isReversed);

  // Pre-warm brand logo, company stamp/signature, and investor photo/signature in parallel
  const savedAssets = getSavedSignatureAssets();
  const [
    ,
    ,
    companySigAsset,
    companyStampAsset,
    investorPhotoAsset,
    investorSigAsset
  ] = await Promise.all([
    warmFalconLogoPdfDataUrl().catch(() => null),
    warmPdfSignatureAssetsForExport().catch(() => undefined),
    ensurePdfReadySignatureAsset(savedAssets.signatureUrl),
    ensurePdfReadySignatureAsset(savedAssets.stampUrl),
    ensurePdfReadySignatureAsset(investor.photoUrl),
    ensurePdfReadySignatureAsset(investor.signatureUrl)
  ]);

  const cfg = getSavedExportConfig();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 13;
  const contentW = pageWidth - margin * 2; // 184mm

  const [hdrR, hdrG, hdrB] = hexToRgb(cfg.headerBgColor || '#1c1f22');
  const [accR, accG, accB] = hexToRgb(cfg.accentColor || '#f5b700');
  const [tblR, tblG, tblB] = hexToRgb(cfg.tableHeaderBgColor || '#1e293b');

  const periodLabel =
    periodView === 'monthly'
      ? 'Monthly Window'
      : periodView === 'yearly'
      ? 'Yearly Window'
      : 'All Time';
  const basisLabel =
    profitBasis === 'operating_before_deductions'
      ? 'Operating Profit (Before Deductions)'
      : 'Net Profit (After Deductions)';
  const stmtDate = todayISO();
  const stmtRef = `INV-${investor.id.slice(-5).toUpperCase()}-${stmtDate.replace(/-/g, '')}`;

  // =========================================================================
  // 1. TOP BRANDED HEADER
  // =========================================================================
  doc.setFillColor(accR, accG, accB);
  doc.rect(0, 0, pageWidth, 3, 'F');

  doc.setFillColor(hdrR, hdrG, hdrB);
  doc.rect(0, 3, pageWidth, 29, 'F');

  let titleStartX = margin;
  if (drawJsPdfFalconLogo(doc, margin, 7.5, 19, 19)) {
    titleStartX = margin + 23;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(accR, accG, accB);
  doc.text((companyName || 'Falcon Rod Maker').toUpperCase(), titleStartX, 14);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(255, 255, 255);
  doc.text('INDIVIDUAL INVESTOR STATEMENT — EQUITY, PAYOUTS & NET BALANCES', titleStartX, 20.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Ref: ${stmtRef}   |   Date: ${stmtDate}   |   ${periodLabel}   |   Basis: ${basisLabel}`,
    titleStartX,
    26.5
  );

  // =========================================================================
  // 2. INVESTOR PROFILE & IDENTIFICATION CARD
  // =========================================================================
  let y = 37;
  const profileBoxH = 31;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, profileBoxH, 2, 2, 'FD');

  // Optional Photo on top-right of profile card
  const photoSize = 24;
  const photoX = margin + contentW - photoSize - 3.5;
  const photoY = y + 3.5;
  if (investorPhotoAsset) {
    doc.setFillColor(255, 255, 255);
    doc.rect(photoX, photoY, photoSize, photoSize, 'F');
    drawJsPdfImageContained(
      doc,
      investorPhotoAsset.src,
      investorPhotoAsset.fmt,
      photoX + 0.5,
      photoY + 0.5,
      photoSize - 1,
      photoSize - 1
    );
    doc.setDrawColor(148, 163, 184);
    doc.rect(photoX, photoY, photoSize, photoSize);
  }

  const profileTextMaxW = investorPhotoAsset ? contentW - photoSize - 12 : contentW - 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(truncateTextToWidth(doc, investor.name, profileTextMaxW - 42), margin + 4.5, y + 8);

  // Status badge on profile row
  const statusStr = resolveStatusText(summary);
  doc.setFontSize(7.5);
  doc.setFont('helvetica', 'bold');
  const statusBadgeW = doc.getTextWidth(statusStr) + 6;
  const statusBadgeX = (investorPhotoAsset ? photoX - 3 : margin + contentW - 4) - statusBadgeW;
  const isSettled = summary.totalRemainingClaim <= 0 && summary.totalInvested > 0;
  doc.setFillColor(isSettled ? 220 : 254, isSettled ? 252 : 243, isSettled ? 231 : 199);
  doc.roundedRect(statusBadgeX, y + 3.5, statusBadgeW, 5.5, 1, 1, 'F');
  doc.setTextColor(isSettled ? 21 : 180, isSettled ? 128 : 83, isSettled ? 61 : 9);
  doc.text(statusStr, statusBadgeX + 3, y + 7.3);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    truncateTextToWidth(
      doc,
      `Role: ${investor.roleOrRelation || 'Capital Partner'}   |   Phone: ${
        investor.phone || '—'
      }   |   CNIC: ${investor.cnic || '—'}`,
      profileTextMaxW
    ),
    margin + 4.5,
    y + 15
  );
  doc.text(
    truncateTextToWidth(
      doc,
      `Agreement Date: ${investor.agreementDate || '—'}   |   Address: ${
        investor.address || '—'
      }`,
      profileTextMaxW
    ),
    margin + 4.5,
    y + 20.5
  );
  doc.text(
    truncateTextToWidth(
      doc,
      `Ledger Entries: ${summary.recordsCount} active transactions${
        investor.notes ? `   |   Note: ${investor.notes}` : ''
      }`,
      profileTextMaxW
    ),
    margin + 4.5,
    y + 26
  );

  // =========================================================================
  // 3. EXECUTIVE EQUITY SHARE & NET BALANCES KPI STRIP
  // =========================================================================
  y += profileBoxH + 5;
  const kpiGap = 3;
  const kpiW = (contentW - kpiGap * 3) / 4;
  const kpiH = 22;

  const kpiCards = [
    {
      label: 'CAPITAL INVESTED',
      value: fmt(summary.totalInvested),
      sub: `${summary.capitalContributionPct}% of ${fmt(portfolio.totalInvestedCapital)} pool`,
      accent: [16, 185, 129] as [number, number, number]
    },
    {
      label: 'EQUITY & PROFIT SHARE',
      value: `${summary.effectiveSharePct}%`,
      sub:
        summary.shareMode === 'agreed'
          ? `Agreed Profile Share (${summary.capitalContributionPct}% Cap Wt)`
          : summary.shareMode === 'pro_rata'
          ? 'Pro-Rata by Contributed Capital'
          : 'Unallocated Share',
      accent: [14, 165, 233] as [number, number, number]
    },
    {
      label: 'TOTAL PAYOUTS PAID',
      value: fmt(summary.totalReturned),
      sub: `Prin ${fmt(summary.totalPrincipalPayback)} + Profit ${fmt(summary.totalProfitPayout)}`,
      accent: [245, 158, 11] as [number, number, number]
    },
    {
      label: 'NET BALANCE PAYABLE',
      value: fmt(summary.totalRemainingClaim),
      sub:
        summary.totalRemainingClaim > 0
          ? `Prin ${fmt(summary.remainingPrincipalOwed)} + Profit ${fmt(summary.remainingProfitShareOwed)}`
          : 'All Capital & Profit Settled',
      accent:
        summary.totalRemainingClaim > 0
          ? ([225, 29, 72] as [number, number, number])
          : ([16, 185, 129] as [number, number, number])
    }
  ];

  kpiCards.forEach((card, i) => {
    const cx = margin + i * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(cx, y, kpiW, kpiH, 1.5, 1.5, 'FD');

    // Thin top accent stripe
    doc.setFillColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.rect(cx, y, kpiW, 1.4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, cx + 3, y + 6.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(truncateTextToWidth(doc, card.value, kpiW - 6), cx + 3, y + 13.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(71, 85, 105);
    doc.text(truncateTextToWidth(doc, card.sub, kpiW - 6), cx + 3, y + 19);
  });

  // =========================================================================
  // 4. EQUITY SHARE, PAYOUTS & NET BALANCES RECONCILIATION TABLE
  // =========================================================================
  y += kpiH + 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('1. EQUITY SHARE, PAYOUTS & NET BALANCES BREAKDOWN', margin, y);
  y += 3;

  const reconCols = [
    { label: 'Account Component', x: margin + 3, align: 'left' as const },
    { label: 'Invested / Entitled', x: margin + 79, align: 'right' as const },
    { label: 'Paid / Repaid', x: margin + 114, align: 'right' as const },
    { label: 'Net Balance Due', x: margin + 149, align: 'right' as const },
    { label: 'Ratio / Notes', x: margin + 181, align: 'right' as const }
  ];

  doc.setFillColor(tblR, tblG, tblB);
  doc.rect(margin, y, contentW, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(255, 255, 255);
  reconCols.forEach(c => {
    doc.text(c.label, c.x, y + 4.8, { align: c.align });
  });
  y += 7;

  const profitBalanceStr =
    summary.remainingProfitShareOwed > 0
      ? fmt(summary.remainingProfitShareOwed)
      : summary.profitShareOverpaid > 0
      ? `Overpaid ${fmt(summary.profitShareOverpaid)}`
      : 'Rs 0 (Settled)';

  const reconRows = [
    [
      'Principal Capital Account',
      fmt(summary.totalInvested),
      fmt(summary.totalPrincipalPayback),
      fmt(summary.remainingPrincipalOwed),
      `${summary.paybackProgressPct}% Repaid · ${summary.capitalContributionPct}% Weight`
    ],
    [
      'Profit Share Distribution',
      fmt(summary.estimatedProfitShareEntitlement),
      fmt(summary.totalProfitPayout),
      profitBalanceStr,
      `${summary.effectiveSharePct}% Share · ROI ${summary.roiPct}%`
    ]
  ];

  reconRows.forEach((r, idx) => {
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, y, contentW, 7.5, 'F');
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text(r[0], reconCols[0].x, y + 5.1);

    doc.setFont('helvetica', 'normal');
    doc.text(r[1], reconCols[1].x, y + 5.1, { align: 'right' });
    doc.text(r[2], reconCols[2].x, y + 5.1, { align: 'right' });
    doc.setFont('helvetica', 'bold');
    doc.text(r[3], reconCols[3].x, y + 5.1, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(71, 85, 105);
    doc.text(r[4], reconCols[4].x, y + 5.1, { align: 'right' });

    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 7.5, margin + contentW, y + 7.5);
    y += 7.5;
  });

  // Combined Total Reconciliation Row
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, contentW, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text('COMBINED NET POSITION', reconCols[0].x, y + 5.4);
  doc.text(
    fmt(summary.totalInvested + summary.estimatedProfitShareEntitlement),
    reconCols[1].x,
    y + 5.4,
    { align: 'right' }
  );
  doc.text(fmt(summary.totalReturned), reconCols[2].x, y + 5.4, { align: 'right' });
  doc.setTextColor(
    summary.totalRemainingClaim > 0 ? 190 : 21,
    summary.totalRemainingClaim > 0 ? 18 : 128,
    summary.totalRemainingClaim > 0 ? 60 : 61
  );
  doc.text(fmt(summary.totalRemainingClaim), reconCols[3].x, y + 5.4, { align: 'right' });
  doc.setTextColor(71, 85, 105);
  doc.setFontSize(7.4);
  doc.text(statusStr, reconCols[4].x, y + 5.4, { align: 'right' });
  doc.setDrawColor(148, 163, 184);
  doc.line(margin, y + 8, margin + contentW, y + 8);
  y += 10.5;

  // Business context line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Portfolio Context (${periodLabel}): Total Pooled Capital ${fmt(
      portfolio.totalInvestedCapital
    )}   |   Operating Profit ${fmt(
      operatingProfitBeforeInvestments
    )}   |   Adjusted Business Net Profit ${fmt(businessNetProfit)}`,
    margin,
    y
  );

  // =========================================================================
  // 5. FULL CHRONOLOGICAL PASSBOOK STATEMENT (MULTI-PAGE)
  // =========================================================================
  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. CHRONOLOGICAL TRANSACTION PASSBOOK (${activeRows.length} ENTRIES)`, margin, y);
  y += 3;

  const drawLedgerHeader = (topY: number) => {
    doc.setFillColor(tblR, tblG, tblB);
    doc.rect(margin, topY, contentW, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    doc.text('Date', margin + 2.5, topY + 4.8);
    doc.text('Type', margin + 25, topY + 4.8);
    doc.text('Narration / Method / Ref', margin + 58, topY + 4.8);
    doc.text('Amount', margin + 135, topY + 4.8, { align: 'right' });
    doc.text('Principal Bal.', margin + 161, topY + 4.8, { align: 'right' });
    doc.text('Cum. Profit', margin + 181.5, topY + 4.8, { align: 'right' });
    return topY + 7;
  };

  y = drawLedgerHeader(y);

  if (activeRows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'No active capital deposits, principal paybacks, or profit payouts recorded yet.',
      margin + 4,
      y + 7
    );
    y += 12;
  } else {
    activeRows.forEach((row, idx) => {
      if (y > pageHeight - 30) {
        doc.addPage();
        y = 14;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        doc.text(
          `${(companyName || 'Falcon Rod Maker').toUpperCase()} — ${investor.name} Statement (Continued)`,
          margin,
          y
        );
        y += 4;
        y = drawLedgerHeader(y);
      }

      const rec = row.record;
      const rowH = 6.8;
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentW, rowH, 'F');
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      doc.text(rec.date || '—', margin + 2.5, y + 4.6);

      if (rec.type === 'investment') doc.setTextColor(5, 150, 105);
      else if (rec.type === 'payback') doc.setTextColor(217, 119, 6);
      else doc.setTextColor(2, 132, 199);
      doc.setFont('helvetica', 'bold');
      doc.text(ENTRY_TYPE_LABELS[rec.type], margin + 25, y + 4.6);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(51, 65, 85);
      const refSuffix = rec.referenceNo ? ` · Ref: ${rec.referenceNo}` : '';
      const modeSuffix =
        rec.type === 'investment'
          ? rec.paymentMode === 'installment'
            ? ` · ${rec.installmentLabel || 'Installment'}`
            : ' · Full Amount'
          : '';
      const proofSuffix = rec.proofAttachment
        ? ` [${rec.proofAttachment.fileType === 'pdf' ? 'PDF Proof' : 'JPG Proof'}]`
        : '';
      const narration = `${rec.purposeOrNote || ''} (${rec.method || 'Cash'}${refSuffix}${modeSuffix})${proofSuffix}`;
      doc.text(truncateTextToWidth(doc, narration, 53), margin + 58, y + 4.6);

      const signPrefix = rec.type === 'investment' ? '+' : '-';
      doc.setFont('helvetica', 'bold');
      if (rec.type === 'investment') doc.setTextColor(5, 150, 105);
      else if (rec.type === 'payback') doc.setTextColor(217, 119, 6);
      else doc.setTextColor(2, 132, 199);
      doc.text(`${signPrefix}${fmt(rec.amount)}`, margin + 135, y + 4.6, { align: 'right' });

      doc.setTextColor(15, 23, 42);
      doc.text(fmt(row.runningPrincipalBalance), margin + 161, y + 4.6, { align: 'right' });

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(fmt(row.runningProfitPaid), margin + 181.5, y + 4.6, { align: 'right' });

      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowH, margin + contentW, y + rowH);
      y += rowH;
    });

    // Ledger Totals Footer
    if (y > pageHeight - 25) {
      doc.addPage();
      y = 16;
    }
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    doc.text('CLOSING LEDGER SUMMARY', margin + 2.5, y + 5);
    doc.text(
      `Deposits: ${fmt(summary.totalInvested)}   |   Returned: ${fmt(summary.totalReturned)}`,
      margin + 135,
      y + 5,
      { align: 'right' }
    );
    doc.text(fmt(summary.remainingPrincipalOwed), margin + 161, y + 5, { align: 'right' });
    doc.text(fmt(summary.totalProfitPayout), margin + 181.5, y + 5, { align: 'right' });
    doc.setDrawColor(148, 163, 184);
    doc.line(margin, y + 7.5, margin + contentW, y + 7.5);
    y += 10;
  }

  // =========================================================================
  // 6. DUAL CERTIFICATION & VERIFIED SIGNATURES BLOCK
  // =========================================================================
  if (y > pageHeight - 52) {
    doc.addPage();
    y = 22;
  } else {
    y = Math.max(y + 8, pageHeight - 54);
  }

  const sigBoxW = (contentW - 10) / 2;
  const sigBoxH = 34;

  // Left: Authorized Company Signature & Official Stamp
  doc.setFillColor(250, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, sigBoxW, sigBoxH, 1.5, 1.5, 'FD');

  if (companySigAsset) {
    drawJsPdfImageContained(
      doc,
      companySigAsset.src,
      companySigAsset.fmt,
      margin + 4,
      y + 3,
      sigBoxW * 0.56,
      19
    );
  }
  if (companyStampAsset) {
    drawJsPdfImageContained(
      doc,
      companyStampAsset.src,
      companyStampAsset.fmt,
      margin + sigBoxW * 0.6,
      y + 2,
      sigBoxW * 0.36,
      21
    );
  }
  doc.setDrawColor(148, 163, 184);
  doc.line(margin + 5, y + 24, margin + sigBoxW - 5, y + 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  doc.text('Authorized Company Signature & Stamp', margin + sigBoxW / 2, y + 28.5, {
    align: 'center'
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(companyName || 'Falcon Rod Maker', margin + sigBoxW / 2, y + 32, { align: 'center' });

  // Right: Verified Investor Signature
  const rightBoxX = margin + sigBoxW + 10;
  doc.setFillColor(250, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(rightBoxX, y, sigBoxW, sigBoxH, 1.5, 1.5, 'FD');

  if (investorSigAsset) {
    drawJsPdfImageContained(
      doc,
      investorSigAsset.src,
      investorSigAsset.fmt,
      rightBoxX + 12,
      y + 3,
      sigBoxW - 24,
      19
    );
  }
  doc.setDrawColor(148, 163, 184);
  doc.line(rightBoxX + 5, y + 24, rightBoxX + sigBoxW - 5, y + 24);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.8);
  doc.setTextColor(30, 41, 59);
  doc.text(`Verified Investor Signature (${investor.name})`, rightBoxX + sigBoxW / 2, y + 28.5, {
    align: 'center'
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    investor.cnic ? `CNIC: ${investor.cnic}` : `Partner Statement Date: ${stmtDate}`,
    rightBoxX + sigBoxW / 2,
    y + 32,
    { align: 'center' }
  );

  // =========================================================================
  // 7. ADD CONSISTENT PAGE FOOTERS ACROSS ALL PAGES
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 11, pageWidth - margin, pageHeight - 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${companyName || 'Falcon Rod Maker'} · Investor Statement (${investor.name}) · ${stmtRef}`,
      margin,
      pageHeight - 6.5
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 6.5, { align: 'right' });
  }

  const safeSlug = investor.name.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `Investor_Statement_${safeSlug}_${stmtDate}.pdf`;
  const blob = doc.output('blob');

  await triggerUniversalDownload({
    fileName,
    content: blob,
    mimeType: 'application/pdf',
    format: 'pdf',
    title: `Investor Statement — ${investor.name}`
  });

  recordExport({
    title: `Investor Statement — ${investor.name}`,
    category: 'report',
    format: 'pdf',
    fileName,
    fileSize: `${Math.max(1, Math.round(blob.size / 1024))} KB`,
    description: `Individual investor statement covering equity share (${summary.effectiveSharePct}%), payouts (${fmt(summary.totalReturned)}), and net balance (${fmt(summary.totalRemainingClaim)}).`,
    recordCount: activeRows.length
  });
}
