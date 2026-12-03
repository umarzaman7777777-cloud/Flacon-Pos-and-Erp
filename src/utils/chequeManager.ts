import {
  AppState,
  BatchDueAlertStatus,
  ChequeRecord,
  ChequeStatus,
  ChequeStatusLogEntry,
  ChequeType,
  CustomerLedgerEntry,
  CustomerPayment,
  RawEntry,
  PaintEntry,
  Inquiry,
  ProductionProjectCostEstimate,
  Transaction
} from '../types';
import { todayISO, generateId, fmt, dmyToISO } from './helpers';
import {
  DEFAULT_BATCH_DUE_WARNING_DAYS,
  TrackedChequeBatchSummary,
  evaluateBatchDueWindow,
  extractBatchIdsFromText,
  extractOrderIdsFromText,
  summarizeTrackedChequeBatches
} from './batchTrackingGenerator';
import { parseTransactionItems } from './transactionPdf';

// Helper to normalize cheque numbers for cross-matching (e.g. "HBL-884912" -> "884912" or "hbl884912")
export function normalizeChequeNo(chq: string): string {
  return chq.replace(/[\s\-_#]/g, '').toLowerCase();
}

/**
 * Parses and returns date difference in calendar days.
 * Positive = days in the future (remaining)
 * Negative = days in the past (overdue)
 */
export function calculateDaysRemaining(chequeDateStr?: string): { daysRemaining: number; isOverdue: boolean } {
  if (!chequeDateStr) return { daysRemaining: 0, isOverdue: false };

  const clean = chequeDateStr.trim();
  let targetYear = 0;
  let targetMonth = 0;
  let targetDay = 0;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(clean);
  const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(clean);

  if (isoMatch) {
    targetYear = parseInt(isoMatch[1], 10);
    targetMonth = parseInt(isoMatch[2], 10) - 1;
    targetDay = parseInt(isoMatch[3], 10);
  } else if (dmyMatch) {
    targetDay = parseInt(dmyMatch[1], 10);
    targetMonth = parseInt(dmyMatch[2], 10) - 1;
    targetYear = parseInt(dmyMatch[3], 10);
  } else {
    const fallback = new Date(clean);
    if (isNaN(fallback.getTime())) return { daysRemaining: 0, isOverdue: false };
    targetYear = fallback.getFullYear();
    targetMonth = fallback.getMonth();
    targetDay = fallback.getDate();
  }

  const targetLocal = new Date(targetYear, targetMonth, targetDay);
  if (isNaN(targetLocal.getTime())) {
    return { daysRemaining: 0, isOverdue: false };
  }

  const todayParts = todayISO().split('-').map(Number);
  const todayLocal = new Date(todayParts[0], todayParts[1] - 1, todayParts[2]);
  const diffTime = targetLocal.getTime() - todayLocal.getTime();
  const daysRemaining = Math.round(diffTime / (1000 * 60 * 60 * 24));
  const isOverdue = daysRemaining < 0;

  return { daysRemaining, isOverdue };
}

/**
 * Extracts and unifies all cheques across Customer Ledgers, Raw Material Suppliers,
 * Painters, Custom Ledgers, and Withdrawals.
 * Automatically identifies cross-linked endorsed cheques (customer cheque given to supplier).
 */
export function extractAllCheques(state: AppState): ChequeRecord[] {
  const chequesMap = new Map<string, ChequeRecord>();

  // Build quick lookup tables from transactions to resolve batch IDs & linked order IDs
  const txnByIdMap = new Map<string, { batchId?: string; id: string }>();
  const txnByNormChequeMap = new Map<string, Array<{ batchId?: string; id: string }>>();

  (state.transactions || []).forEach(txn => {
    txnByIdMap.set(txn.id, { id: txn.id, batchId: txn.batchId });
    if (txn.detailBank) {
      const chqMatch = txn.detailBank.match(/#?([0-9A-Za-z-]{3,})/);
      if (chqMatch?.[1]) {
        const normChq = normalizeChequeNo(chqMatch[1]);
        if (normChq) {
          const arr = txnByNormChequeMap.get(normChq) || [];
          arr.push({ id: txn.id, batchId: txn.batchId });
          txnByNormChequeMap.set(normChq, arr);
        }
      }
    }
  });

  const resolveEntryBatches = (params: {
    explicitBatchId?: string;
    txnId?: string;
    desc?: string;
    detail?: string;
    normChequeNo: string;
  }): { batchIds: string[]; linkedOrderIds: string[] } => {
    const batchSet = new Set<string>();
    const orderSet = new Set<string>();

    if (params.explicitBatchId && params.explicitBatchId.trim()) {
      batchSet.add(params.explicitBatchId.trim().toUpperCase());
    }

    const combinedText = `${params.desc || ''} ${params.detail || ''}`;
    extractBatchIdsFromText(combinedText).forEach(b => batchSet.add(b));

    if (params.txnId) {
      orderSet.add(params.txnId);
      const matchedTxn = txnByIdMap.get(params.txnId);
      if (matchedTxn?.batchId) {
        batchSet.add(matchedTxn.batchId.trim().toUpperCase());
      }
    }

    extractOrderIdsFromText(combinedText).forEach(ordId => {
      orderSet.add(ordId);
      const matchedTxn = txnByIdMap.get(ordId);
      if (matchedTxn?.batchId) {
        batchSet.add(matchedTxn.batchId.trim().toUpperCase());
      }
    });

    const bankMatchedTxns = txnByNormChequeMap.get(params.normChequeNo) || [];
    bankMatchedTxns.forEach(t => {
      orderSet.add(t.id);
      if (t.batchId) {
        batchSet.add(t.batchId.trim().toUpperCase());
      }
    });

    return {
      batchIds: Array.from(batchSet),
      linkedOrderIds: Array.from(orderSet)
    };
  };

  const mergeBatchInfo = (
    existing: ChequeRecord,
    addedBatchIds: string[],
    addedOrderIds: string[]
  ) => {
    const bSet = new Set<string>([...(existing.batchIds || []), ...addedBatchIds]);
    const oSet = new Set<string>([...(existing.linkedOrderIds || []), ...addedOrderIds]);
    const mergedBatches = Array.from(bSet);
    existing.batchIds = mergedBatches.length > 0 ? mergedBatches : undefined;
    existing.batchId = mergedBatches[0];
    existing.linkedOrderIds = oSet.size > 0 ? Array.from(oSet) : undefined;
  };

  // 1. Scan Customer Ledgers (Cheques received from Customers/Factories)
  (state.customerLedgers || []).forEach(account => {
    (account.entries || []).forEach(entry => {
      const isCheque =
        entry.chequeNo ||
        entry.method?.toLowerCase().includes('cheque') ||
        entry.desc?.toLowerCase().includes('cheque') ||
        entry.desc?.toLowerCase().includes('chq') ||
        entry.detail?.toLowerCase().includes('cheque') ||
        entry.detail?.toLowerCase().includes('chq');

      if (!isCheque || entry.isReversal || entry.desc?.includes('[CHEQUE-BOUNCED-REVERSAL]')) {
        return;
      }

      const chqNumber = entry.chequeNo || entry.detail?.match(/#?([0-9A-Za-z]+)/)?.[1] || `CHQ-${entry.id}`;
      const amount = entry.credit > 0 ? entry.credit : entry.debit;
      if (amount <= 0) return;

      const chqDate = entry.chequeDate || entry.date || todayISO();
      const rawStatus = (entry.chequeStatus?.toLowerCase() || 'pending') as ChequeStatus;
      const { daysRemaining, isOverdue } = calculateDaysRemaining(chqDate);
      const finalStatus: ChequeStatus =
        rawStatus === 'bounced' ? 'bounced' : rawStatus === 'cleared' ? 'cleared' : rawStatus === 'presented' ? 'presented' : isOverdue ? 'overdue' : 'pending';

      const normKey = normalizeChequeNo(chqNumber);
      const batchInfo = resolveEntryBatches({
        explicitBatchId: entry.batchId,
        txnId: entry.txnId,
        desc: entry.desc,
        detail: entry.detail,
        normChequeNo: normKey
      });
      const batchDueAlert = evaluateBatchDueWindow(
        chqDate,
        finalStatus,
        DEFAULT_BATCH_DUE_WARNING_DAYS
      );

      const record: ChequeRecord = {
        id: `cheque_cust_${entry.id}`,
        chequeNo: chqNumber,
        bankName: entry.bankName || (entry.detail?.includes('HBL') ? 'HBL' : entry.detail?.includes('Meezan') ? 'Meezan Bank' : 'Bank Cheque'),
        amount,
        issueDate: entry.date,
        chequeDate: chqDate,
        status: finalStatus,
        chequeType: 'customer_received',
        payerParty: account.name,
        payeeParty: state.companyName || 'Falcon Rod Maker',
        customerLedgerName: account.name,
        customerEntryId: entry.id,
        isCrossLinked: false,
        reversalApplied: entry.reversalEntryId !== undefined,
        isOverdue,
        daysRemaining,
        notes: entry.detail || entry.desc,
        batchId: batchInfo.batchIds[0],
        batchIds: batchInfo.batchIds.length > 0 ? batchInfo.batchIds : undefined,
        linkedOrderIds: batchInfo.linkedOrderIds.length > 0 ? batchInfo.linkedOrderIds : undefined,
        batchDueAlert,
        isBatchDueSoon: batchDueAlert.isWithinWarningWindow
      };

      chequesMap.set(normKey, record);
    });
  });

  // 2. Scan Raw Material Suppliers (Cheques given to raw suppliers: company cheque or customer endorsed)
  (state.rawSuppliers || []).forEach(supplier => {
    (supplier.entries || []).forEach(entry => {
      const isCheque =
        entry.chequeNo ||
        entry.method?.toLowerCase().includes('cheque') ||
        entry.desc?.toLowerCase().includes('cheque') ||
        entry.desc?.toLowerCase().includes('chq') ||
        entry.detail?.toLowerCase().includes('cheque') ||
        entry.detail?.toLowerCase().includes('chq');

      if (!isCheque || entry.isReversal || entry.desc?.includes('[CHEQUE-BOUNCED-REVERSAL]')) {
        return;
      }

      const chqNumber = entry.chequeNo || entry.detail?.match(/#?([0-9A-Za-z]+)/)?.[1] || `CHQ-${entry.id}`;
      const amount = entry.debit > 0 ? entry.debit : entry.credit;
      if (amount <= 0) return;

      const normKey = normalizeChequeNo(chqNumber);
      const existing = chequesMap.get(normKey);

      const chqDate = entry.chequeDate || entry.date || todayISO();
      const rawStatus = (entry.chequeStatus?.toLowerCase() || 'pending') as ChequeStatus;
      const { daysRemaining, isOverdue } = calculateDaysRemaining(chqDate);
      const finalStatus: ChequeStatus =
        rawStatus === 'bounced' ? 'bounced' : rawStatus === 'cleared' ? 'cleared' : rawStatus === 'presented' ? 'presented' : isOverdue ? 'overdue' : 'pending';

      const batchInfo = resolveEntryBatches({
        explicitBatchId: entry.batchId,
        desc: entry.desc,
        detail: entry.detail,
        normChequeNo: normKey
      });

      if (existing) {
        // Cross-linked! This cheque was received from a customer AND endorsed to this raw material supplier!
        existing.isCrossLinked = true;
        existing.chequeType = 'endorsed_to_supplier';
        existing.payeeParty = supplier.name;
        existing.supplierName = supplier.name;
        existing.supplierEntryId = entry.id;
        mergeBatchInfo(existing, batchInfo.batchIds, batchInfo.linkedOrderIds);
        if (finalStatus === 'bounced' || existing.status === 'bounced') {
          existing.status = 'bounced';
        }
        const refreshedAlert = evaluateBatchDueWindow(
          existing.chequeDate,
          existing.status,
          DEFAULT_BATCH_DUE_WARNING_DAYS
        );
        existing.batchDueAlert = refreshedAlert;
        existing.isBatchDueSoon = refreshedAlert.isWithinWarningWindow;
      } else {
        const batchDueAlert = evaluateBatchDueWindow(
          chqDate,
          finalStatus,
          DEFAULT_BATCH_DUE_WARNING_DAYS
        );
        // Falcon's own cheque issued to the supplier
        const record: ChequeRecord = {
          id: `cheque_supp_${entry.id}`,
          chequeNo: chqNumber,
          bankName: entry.bankName || 'Company Bank Account',
          amount,
          issueDate: entry.date,
          chequeDate: chqDate,
          status: finalStatus,
          chequeType: 'company_issued',
          payerParty: state.companyName || 'Falcon Rod Maker',
          payeeParty: supplier.name,
          supplierName: supplier.name,
          supplierEntryId: entry.id,
          isCrossLinked: false,
          reversalApplied: entry.reversalEntryId !== undefined,
          isOverdue,
          daysRemaining,
          notes: entry.detail || entry.desc,
          batchId: batchInfo.batchIds[0],
          batchIds: batchInfo.batchIds.length > 0 ? batchInfo.batchIds : undefined,
          linkedOrderIds: batchInfo.linkedOrderIds.length > 0 ? batchInfo.linkedOrderIds : undefined,
          batchDueAlert,
          isBatchDueSoon: batchDueAlert.isWithinWarningWindow
        };
        chequesMap.set(normKey, record);
      }
    });
  });

  // 3. Scan Painters Ledger
  (state.painters || []).forEach(painter => {
    (painter.entries || []).forEach(entry => {
      const isCheque =
        entry.chequeNo ||
        entry.method?.toLowerCase().includes('cheque') ||
        entry.desc?.toLowerCase().includes('cheque') ||
        entry.desc?.toLowerCase().includes('chq');

      if (!isCheque) return;

      const chqNumber = entry.chequeNo || `CHQ-PNT-${entry.id}`;
      const amount = entry.debit > 0 ? entry.debit : 0;
      if (amount <= 0) return;

      const normKey = normalizeChequeNo(chqNumber);
      const existing = chequesMap.get(normKey);
      const batchInfo = resolveEntryBatches({
        explicitBatchId: entry.batchId,
        desc: entry.desc,
        detail: entry.detail,
        normChequeNo: normKey
      });

      if (existing) {
        existing.isCrossLinked = true;
        existing.otherLedgerType = 'paint';
        existing.otherLedgerName = painter.name;
        existing.otherEntryId = entry.id;
        mergeBatchInfo(existing, batchInfo.batchIds, batchInfo.linkedOrderIds);
      } else {
        const chqDate = entry.chequeDate || entry.date || todayISO();
        const { daysRemaining, isOverdue } = calculateDaysRemaining(chqDate);
        const finalStatus = ((entry.chequeStatus as any) || (isOverdue ? 'overdue' : 'pending')) as ChequeStatus;
        const batchDueAlert = evaluateBatchDueWindow(
          chqDate,
          finalStatus,
          DEFAULT_BATCH_DUE_WARNING_DAYS
        );
        chequesMap.set(normKey, {
          id: `cheque_pnt_${entry.id}`,
          chequeNo: chqNumber,
          bankName: 'Bank Cheque',
          amount,
          issueDate: entry.date,
          chequeDate: chqDate,
          status: finalStatus,
          chequeType: 'company_issued',
          payerParty: state.companyName || 'Falcon Rod Maker',
          payeeParty: painter.name,
          otherLedgerType: 'paint',
          otherLedgerName: painter.name,
          otherEntryId: entry.id,
          isCrossLinked: false,
          isOverdue,
          daysRemaining,
          notes: entry.detail || entry.desc,
          batchId: batchInfo.batchIds[0],
          batchIds: batchInfo.batchIds.length > 0 ? batchInfo.batchIds : undefined,
          linkedOrderIds: batchInfo.linkedOrderIds.length > 0 ? batchInfo.linkedOrderIds : undefined,
          batchDueAlert,
          isBatchDueSoon: batchDueAlert.isWithinWarningWindow
        });
      }
    });
  });

  // 4. Scan Custom Ledgers (Ancillary Job-Work accounts)
  (state.customLedgersList || []).forEach(ledger => {
    (ledger.entries || []).forEach(entry => {
      const isCheque =
        entry.chequeNo ||
        entry.desc?.toLowerCase().includes('cheque') ||
        entry.desc?.toLowerCase().includes('chq');

      if (!isCheque) return;

      const chqNumber = entry.chequeNo || `CHQ-CUL-${entry.id}`;
      const amount = (entry.credit || 0) > 0 ? (entry.credit || 0) : (entry.debit || 0);
      if (amount <= 0) return;

      const normKey = normalizeChequeNo(chqNumber);
      const existing = chequesMap.get(normKey);
      const batchInfo = resolveEntryBatches({
        desc: entry.desc,
        normChequeNo: normKey
      });

      if (existing) {
        existing.isCrossLinked = true;
        existing.otherLedgerType = 'custom';
        existing.otherLedgerName = ledger.name;
        existing.otherEntryId = entry.id;
        mergeBatchInfo(existing, batchInfo.batchIds, batchInfo.linkedOrderIds);
      }
    });
  });

  return Array.from(chequesMap.values()).sort((a, b) => {
    // Sort bounced and overdue first, then by clearing date
    if (a.status === 'bounced' && b.status !== 'bounced') return -1;
    if (b.status === 'bounced' && a.status !== 'bounced') return 1;
    if (a.status === 'overdue' && b.status !== 'overdue') return -1;
    if (b.status === 'overdue' && a.status !== 'overdue') return 1;
    return new Date(a.chequeDate).getTime() - new Date(b.chequeDate).getTime();
  });
}

/**
 * Updates a cheque's status across all linked ledgers.
 * If status is set to 'bounced':
 * - In Customer/Factory Ledger: Reverses the payment deduction by posting a debit entry
 *   so the customer STILL owes the amount!
 * - In Raw Supplier Ledger: Reverses the payment made to the supplier by posting a credit entry
 *   so Falcon STILL owes the supplier!
 * - In Notifications: Adds a high-urgency dishonour alert.
 */
export function updateChequeStatusAndAutoReverse(
  state: AppState,
  chequeNo: string,
  newStatus: ChequeStatus,
  reasonNotes?: string,
  source: string = 'Cheque Management'
): { newState: AppState; reversedParties: string[]; reversalMessage: string } {
  const normKey = normalizeChequeNo(chequeNo);
  const allCheques = extractAllCheques(state);
  const targetCheque = allCheques.find(c => normalizeChequeNo(c.chequeNo) === normKey);
  const previousStatus: ChequeStatus | 'created' = targetCheque ? targetCheque.status : 'pending';

  const reversedParties: string[] = [];
  const currentDate = todayISO();
  const nowObj = new Date();
  const currentTime = nowObj.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const revId = generateId('rev');

  let updatedCustomerLedgers = [...(state.customerLedgers || [])];
  let updatedRawSuppliers = [...(state.rawSuppliers || [])];
  let updatedPainters = [...(state.painters || [])];
  let updatedInquiries = [...(state.inquiries || [])];

  const amount = targetCheque ? targetCheque.amount : 0;
  const payer = targetCheque ? targetCheque.payerParty : 'Customer';
  const payee = targetCheque ? targetCheque.payeeParty : 'Supplier';

  // 1. Update Customer Ledgers
  updatedCustomerLedgers = updatedCustomerLedgers.map(account => {
    const hasMatchingEntry = account.entries.some(
      e => e.chequeNo && normalizeChequeNo(e.chequeNo) === normKey
    );

    if (!hasMatchingEntry) return account;

    let entries = account.entries.map(e => {
      if (e.chequeNo && normalizeChequeNo(e.chequeNo) === normKey) {
        return {
          ...e,
          chequeStatus: newStatus as any
        };
      }
      return e;
    });

    if (newStatus === 'bounced') {
      const alreadyReversed = entries.some(
        e => e.desc.includes('[CHEQUE-BOUNCED-REVERSAL]') && e.desc.includes(chequeNo)
      );

      if (!alreadyReversed && amount > 0) {
        const reversalEntry: CustomerLedgerEntry = {
          id: `rev_cust_${revId}`,
          date: currentDate,
          time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          desc: `[CHEQUE-BOUNCED-REVERSAL] Dishonoured Chq #${chequeNo} (${targetCheque?.bankName || 'Bank'}) — Receivable Restored`,
          debit: amount, // Adds back to customer debt so balance is NOT deducted!
          credit: 0,
          method: 'Cheque-Reversal',
          chequeNo,
          chequeStatus: 'bounced',
          isReversal: true,
          detail: reasonNotes || `Cheque #${chequeNo} bounced / dishonoured by bank. Customer balance restored to unpaid.`
        };

        entries = [...entries, reversalEntry];
        reversedParties.push(`Customer: ${account.name}`);
      }
    }

    return {
      ...account,
      entries
    };
  });

  // 2. Update Raw Material Suppliers
  updatedRawSuppliers = updatedRawSuppliers.map(supplier => {
    const hasMatchingEntry = supplier.entries.some(
      e => e.chequeNo && normalizeChequeNo(e.chequeNo) === normKey
    );

    if (!hasMatchingEntry) return supplier;

    let entries = supplier.entries.map(e => {
      if (e.chequeNo && normalizeChequeNo(e.chequeNo) === normKey) {
        return {
          ...e,
          chequeStatus: newStatus
        };
      }
      return e;
    });

    if (newStatus === 'bounced') {
      const alreadyReversed = entries.some(
        e => e.desc.includes('[CHEQUE-BOUNCED-REVERSAL]') && e.desc.includes(chequeNo)
      );

      if (!alreadyReversed && amount > 0) {
        const reversalEntry: RawEntry = {
          id: `rev_supp_${revId}`,
          date: currentDate,
          time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          desc: `[CHEQUE-BOUNCED-REVERSAL] Endorsed Chq #${chequeNo} from ${payer} Dishonoured — Payable Restored`,
          debit: 0,
          credit: amount, // Adds back to Falcon payable debt to supplier!
          method: 'Cheque-Reversal',
          chequeNo,
          chequeStatus: 'bounced',
          isReversal: true,
          detail: reasonNotes || `Endorsed customer cheque #${chequeNo} bounced. Falcon liability to ${supplier.name} restored.`
        };

        entries = [...entries, reversalEntry];
        reversedParties.push(`Raw Supplier: ${supplier.name}`);
      }
    }

    return {
      ...supplier,
      entries
    };
  });

  // 3. Update Painters Ledger
  updatedPainters = updatedPainters.map(painter => {
    const hasMatchingEntry = painter.entries.some(
      e => e.chequeNo && normalizeChequeNo(e.chequeNo) === normKey
    );

    if (!hasMatchingEntry) return painter;

    let entries = painter.entries.map(e => {
      if (e.chequeNo && normalizeChequeNo(e.chequeNo) === normKey) {
        return {
          ...e,
          chequeStatus: newStatus as any
        };
      }
      return e;
    });

    if (newStatus === 'bounced') {
      const alreadyReversed = entries.some(
        e => e.desc.includes('[CHEQUE-BOUNCED-REVERSAL]') && e.desc.includes(chequeNo)
      );

      if (!alreadyReversed && amount > 0) {
        const reversalEntry: PaintEntry = {
          id: `rev_pnt_${revId}`,
          date: currentDate,
          time: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          desc: `[CHEQUE-BOUNCED-REVERSAL] Chq #${chequeNo} Dishonoured — Payable Restored`,
          debit: 0,
          credit: amount,
          method: 'Cheque-Reversal',
          chequeNo,
          chequeStatus: 'bounced',
          detail: reasonNotes || `Cheque #${chequeNo} bounced. Payable to painter restored.`
        };

        entries = [...entries, reversalEntry];
        reversedParties.push(`Painter: ${painter.name}`);
      }
    }

    return {
      ...painter,
      entries
    };
  });

  // 4. Create Notification / Alert for Dishonoured or Matured Cheque
  if (newStatus === 'bounced') {
    const newInquiry: Inquiry = {
      id: `inq_chq_${Date.now()}`,
      date: currentDate,
      party: payer,
      phone: 'Banking / Cheques',
      urgency: 'urgent',
      detail: `CRITICAL DISHONOUR: Cheque #${chequeNo} (Rs ${fmt(amount)}) from ${payer}${
        targetCheque?.isCrossLinked ? ` endorsed to ${payee}` : ''
      } BOUNCED! Reversals automatically applied: customer receivable restored and supplier payable restored.`,
      resolved: false
    };

    updatedInquiries = [newInquiry, ...updatedInquiries];
  }

  const reversalMessage =
    newStatus === 'bounced'
      ? `Cheque #${chequeNo} marked BOUNCED! Automated cross-reversal applied to: ${reversedParties.join(
          ', '
        ) || 'Ledgers'}. Customer receivable restored and supplier payable restored.`
      : `Cheque #${chequeNo} status updated to ${newStatus.toUpperCase()}.`;

  const auditLogEntry: ChequeStatusLogEntry = {
    id: `chqlog_${generateId('audit')}`,
    chequeNo: targetCheque?.chequeNo || chequeNo,
    normalizedChequeNo: normKey,
    previousStatus,
    newStatus,
    timestamp: nowObj.toISOString(),
    date: currentDate,
    time: currentTime,
    amount,
    bankName: targetCheque?.bankName || 'Bank Cheque',
    payerParty: payer,
    payeeParty: payee,
    chequeType: targetCheque?.chequeType,
    source,
    notes:
      reasonNotes ||
      (newStatus === 'cleared'
        ? 'Cheque cleared and settled in bank account.'
        : newStatus === 'presented'
        ? 'Cheque deposited / presented to bank for clearing.'
        : newStatus === 'pending'
        ? 'Cheque status reset to Pending.'
        : undefined),
    reversedParties: reversedParties.length > 0 ? reversedParties : undefined
  };

  const updatedLogs = [auditLogEntry, ...(state.chequeStatusLogs || [])];

  if (typeof window !== 'undefined' && previousStatus !== newStatus) {
    import('./workshopNotifications')
      .then((m) =>
        m.notifyChequeEvent({
          chequeNo: targetCheque?.chequeNo || chequeNo,
          status: newStatus,
          amount,
          payerParty: payer,
          payeeParty: payee,
          bankName: targetCheque?.bankName,
          chequeDate: targetCheque?.chequeDate,
          batchId: targetCheque?.batchId
        })
      )
      .catch(() => {});
  }

  return {
    newState: {
      ...state,
      customerLedgers: updatedCustomerLedgers,
      rawSuppliers: updatedRawSuppliers,
      painters: updatedPainters,
      inquiries: updatedInquiries,
      chequeStatusLogs: updatedLogs
    },
    reversedParties,
    reversalMessage
  };
}

/**
 * Atomic 1-Click Endorsement: Takes a customer cheque and hands it over to a Raw Material Supplier.
 * Logs credit in customer ledger (reducing customer debt) and logs debit in raw supplier ledger
 * (reducing payable to supplier), cross-linking them with identical chequeNo and metadata!
 */
export function endorseCustomerChequeToSupplier(
  state: AppState,
  params: {
    chequeNo: string;
    bankName: string;
    amount: number;
    chequeDate: string;
    customerName: string;
    supplierName: string;
    notes?: string;
    batchId?: string;
  }
): AppState {
  const currentDate = todayISO();
  const currentTime = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const entryId = generateId('endorsed');
  const cleanBatchId = params.batchId && params.batchId.trim() ? params.batchId.trim().toUpperCase() : undefined;

  // 1. Credit Customer Ledger
  let updatedCustomerLedgers = [...(state.customerLedgers || [])];
  const customerIdx = updatedCustomerLedgers.findIndex(c => c.name === params.customerName);

  const customerEntry: CustomerLedgerEntry = {
    id: `chq_c_${entryId}`,
    date: currentDate,
    time: currentTime,
    desc: `Cheque Received #${params.chequeNo} (${params.bankName}) · Endorsed to ${params.supplierName}${cleanBatchId ? ` · [${cleanBatchId}]` : ''}`,
    debit: 0,
    credit: params.amount,
    method: 'Cheque',
    bankName: params.bankName,
    chequeNo: params.chequeNo,
    chequeDate: params.chequeDate,
    chequeStatus: 'pending',
    isEndorsedCheque: true,
    endorsedToSupplier: params.supplierName,
    batchId: cleanBatchId,
    detail: params.notes || `Cheque received from ${params.customerName} and directly endorsed to Raw Material Supplier ${params.supplierName}`
  };

  if (customerIdx >= 0) {
    updatedCustomerLedgers[customerIdx] = {
      ...updatedCustomerLedgers[customerIdx],
      entries: [...updatedCustomerLedgers[customerIdx].entries, customerEntry]
    };
  } else {
    updatedCustomerLedgers.push({
      name: params.customerName,
      entries: [customerEntry]
    });
  }

  // 2. Debit Raw Material Supplier Ledger
  let updatedRawSuppliers = [...(state.rawSuppliers || [])];
  const supplierIdx = updatedRawSuppliers.findIndex(s => s.name === params.supplierName);

  const supplierEntry: RawEntry = {
    id: `chq_s_${entryId}`,
    date: currentDate,
    time: currentTime,
    desc: `Payment via Endorsed Customer Cheque #${params.chequeNo} (${params.bankName}) from ${params.customerName}${cleanBatchId ? ` · [${cleanBatchId}]` : ''}`,
    debit: params.amount,
    credit: 0,
    method: 'Cheque',
    bankName: params.bankName,
    chequeNo: params.chequeNo,
    chequeDate: params.chequeDate,
    chequeStatus: 'pending',
    isEndorsedCheque: true,
    endorsedFromCustomer: params.customerName,
    paidBy: `Customer Cheque: ${params.customerName}`,
    paidTo: params.supplierName,
    batchId: cleanBatchId,
    detail: params.notes || `Endorsed 3rd-party cheque received from customer ${params.customerName} given for raw material payment.`
  };

  if (supplierIdx >= 0) {
    updatedRawSuppliers[supplierIdx] = {
      ...updatedRawSuppliers[supplierIdx],
      entries: [...updatedRawSuppliers[supplierIdx].entries, supplierEntry]
    };
  } else {
    updatedRawSuppliers.push({
      name: params.supplierName,
      entries: [supplierEntry]
    });
  }

  const nowObj = new Date();
  const initialAuditEntry: ChequeStatusLogEntry = {
    id: `chqlog_${generateId('audit')}`,
    chequeNo: params.chequeNo,
    normalizedChequeNo: normalizeChequeNo(params.chequeNo),
    previousStatus: 'created',
    newStatus: 'pending',
    timestamp: nowObj.toISOString(),
    date: currentDate,
    time: nowObj.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    amount: params.amount,
    bankName: params.bankName,
    payerParty: params.customerName,
    payeeParty: params.supplierName,
    chequeType: 'endorsed_to_supplier',
    batchId: cleanBatchId,
    source: 'Cheque Endorsement',
    notes: params.notes || `Customer cheque #${params.chequeNo} endorsed to ${params.supplierName} (Due ${params.chequeDate})`
  };

  if (typeof window !== 'undefined') {
    import('./workshopNotifications')
      .then((m) =>
        m.notifyChequeEvent({
          chequeNo: params.chequeNo,
          status: 'endorsed',
          amount: params.amount,
          payerParty: params.customerName,
          payeeParty: params.supplierName,
          bankName: params.bankName,
          chequeDate: params.chequeDate,
          batchId: cleanBatchId
        })
      )
      .catch(() => {});
  }

  return {
    ...state,
    customerLedgers: updatedCustomerLedgers,
    rawSuppliers: updatedRawSuppliers,
    chequeStatusLogs: [initialAuditEntry, ...(state.chequeStatusLogs || [])]
  };
}

function toSafeAuditISO(rawDate?: string): string {
  if (!rawDate) return `${todayISO()}T09:00:00.000Z`;
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return `${trimmed.slice(0, 10)}T09:00:00.000Z`;
  }
  const iso = dmyToISO(trimmed);
  if (iso) return `${iso}T09:00:00.000Z`;
  return `${todayISO()}T09:00:00.000Z`;
}

/**
 * Builds the complete chronological audit timeline across every cheque by merging
 * explicit persisted status transitions (`state.chequeStatusLogs`) with baseline
 * creation / ledger state records for any pre-existing cheques without explicit logs yet.
 */
export function buildChequeAuditTimeline(state: AppState): ChequeStatusLogEntry[] {
  const persistedLogs = [...(state.chequeStatusLogs || [])];
  const allCheques = extractAllCheques(state);

  const syntheticLogs: ChequeStatusLogEntry[] = [];

  allCheques.forEach(cheque => {
    const norm = normalizeChequeNo(cheque.chequeNo);
    const chequePersisted = persistedLogs.filter(
      l => l.normalizedChequeNo === norm || normalizeChequeNo(l.chequeNo) === norm
    );

    const hasCreationLog = chequePersisted.some(l => l.previousStatus === 'created');
    if (!hasCreationLog) {
      const issueIso = toSafeAuditISO(cheque.issueDate || cheque.chequeDate);
      syntheticLogs.push({
        id: `base_init_${cheque.id}`,
        chequeNo: cheque.chequeNo,
        normalizedChequeNo: norm,
        previousStatus: 'created',
        newStatus: 'pending',
        timestamp: issueIso,
        date: issueIso.slice(0, 10),
        time: '09:00:00',
        amount: cheque.amount,
        bankName: cheque.bankName,
        payerParty: cheque.payerParty,
        payeeParty: cheque.payeeParty,
        chequeType: cheque.chequeType,
        source: 'Ledger Entry',
        notes: cheque.notes || `Cheque logged (Maturity due: ${cheque.chequeDate})`,
        isBaselineRecord: true
      });
    }

    // If current ledger status is already non-pending (e.g. cleared, presented, bounced, overdue)
    // and there is no persisted transition log into that status yet, represent it in the timeline
    if (cheque.status !== 'pending') {
      const hasStatusLog = chequePersisted.some(l => l.newStatus === cheque.status);
      if (!hasStatusLog) {
        const refDate = cheque.status === 'overdue' ? cheque.chequeDate : (cheque.reversalDate || cheque.chequeDate || cheque.issueDate);
        const eventIso = toSafeAuditISO(refDate).replace('T09:00:00', 'T14:30:00');
        syntheticLogs.push({
          id: `base_stat_${cheque.id}_${cheque.status}`,
          chequeNo: cheque.chequeNo,
          normalizedChequeNo: norm,
          previousStatus: 'pending',
          newStatus: cheque.status,
          timestamp: eventIso,
          date: eventIso.slice(0, 10),
          time: cheque.status === 'overdue' ? '00:01:00' : '14:30:00',
          amount: cheque.amount,
          bankName: cheque.bankName,
          payerParty: cheque.payerParty,
          payeeParty: cheque.payeeParty,
          chequeType: cheque.chequeType,
          source: cheque.status === 'overdue' ? 'Auto-Maturity Check' : 'Ledger Record',
          notes:
            cheque.status === 'bounced'
              ? 'Recorded as bounced in ledger records.'
              : cheque.status === 'cleared'
              ? 'Cleared in ledger records.'
              : cheque.status === 'presented'
              ? 'Presented at bank for collection.'
              : `Maturity date (${cheque.chequeDate}) passed without clearance.`,
          isBaselineRecord: true
        });
      }
    }
  });

  return [...persistedLogs, ...syntheticLogs].sort((a, b) => {
    const tA = new Date(a.timestamp).getTime() || 0;
    const tB = new Date(b.timestamp).getTime() || 0;
    return tB - tA;
  });
}

export interface ChequeSourceVoucherRef {
  ledgerType: 'Customer Ledger' | 'Raw Supplier Ledger' | 'Painter Ledger' | 'Custom Ledger';
  ledgerName: string;
  entryId: string;
  date: string;
  time?: string;
  desc: string;
  detail?: string;
  debit: number;
  credit: number;
  method?: string;
  accountNumber?: string;
  txnId?: string;
  batchId?: string;
}

export interface ChequeInvoiceReferenceItem {
  txnId: string;
  date: string;
  time: string;
  factory: string;
  itemsSummary: string;
  itemCount: number;
  sizes?: string;
  colors?: string;
  total: number;
  paid: boolean;
  method?: string | null;
  batchId?: string;
  trackingNumber?: string;
  gatePassNo?: string;
  gateSequenceNo?: string;
  matchReason: 'Direct Invoice Link' | 'Cheque # Referenced' | 'Batch Match' | 'Recent Customer Invoice';
  isDirectMatch: boolean;
  payments: CustomerPayment[];
  totalPaidOnInvoice: number;
}

export interface ChequeBatchMetadataItem {
  batchId: string;
  batchSummary?: TrackedChequeBatchSummary;
  linkedTransactions: Transaction[];
  relatedCheques: ChequeRecord[];
  trackingNumbers: string[];
  relatedProject?: ProductionProjectCostEstimate;
}

export type ChequeBatchCostBasis =
  | 'Project Costing'
  | 'Product BOM'
  | 'Job-Work BOM'
  | 'Rod Size Spec'
  | 'Rate Estimate';

export interface ChequeBatchItemCostLine {
  key: string;
  txnId: string;
  txnDate: string;
  itemName: string;
  size?: string;
  qty: number;
  sellRate: number;
  lineRevenue: number;
  projectedUnitCost: number;
  projectedTotalCost: number;
  costBasis: ChequeBatchCostBasis;
  isJobWork: boolean;
  batchId?: string;
}

export interface ChequeBatchProfitabilitySummary {
  hasInvoices: boolean;
  scopeType: 'batch_linked' | 'direct_invoice' | 'customer_fallback' | 'none';
  scopeLabel: string;
  invoiceCount: number;
  totalUnits: number;
  invoiceBilledTotal: number;
  cashAndClearedReceived: number;
  pendingChequeAmount: number;
  bouncedChequeAmount: number;
  totalReceived: number;
  projectedCost: number;
  netProfit: number;
  realizedCashProfit: number;
  profitMarginPercent: number | null;
  costCoveragePercent: number | null;
  collectionRatePercent: number | null;
  projectedProfitOnBilled: number;
  itemBreakdown: ChequeBatchItemCostLine[];
}

export interface ChequeAggregatedDetailContext {
  cheque: ChequeRecord;
  historyTimeline: ChequeStatusLogEntry[];
  sourceVouchers: ChequeSourceVoucherRef[];
  invoiceReferences: ChequeInvoiceReferenceItem[];
  batchIds: string[];
  trackingNumbers: string[];
  batchDueAlert: BatchDueAlertStatus;
  batchMetadataList: ChequeBatchMetadataItem[];
  batchProfitability: ChequeBatchProfitabilitySummary;
}

function buildLiveMaterialRateMap(state: AppState): Record<string, number> {
  const rates: Record<string, number> = {
    'm.s. steel pipe': 290,
    'm.s. heavy pipe': 295,
    'steel pipe': 290,
    'heavy pipe': 295,
    'safety bolt': 15,
    'cotter pin': 15,
    'rubber bushing': 6,
    'canopy ring': 6,
    'powder': 1200,
    'paint': 1200
  };

  // Update from production projects first (lower priority than latest raw supplier bills)
  (state.productionProjects || []).forEach(proj => {
    (proj.materialEstimates || []).forEach(mat => {
      if (mat.sourceType === 'customer_provided' || !mat.unitRate || mat.unitRate <= 0) return;
      const key = mat.materialName.trim().toLowerCase();
      if (key) rates[key] = mat.unitRate;
    });
  });

  // Override with latest live supplier purchase ledger rates
  (state.rawSuppliers || []).forEach(sup => {
    (sup.entries || []).forEach(entry => {
      if (entry.isReversal || entry.isReturn || !entry.stockName) return;
      const key = entry.stockName.trim().toLowerCase();
      if (entry.rate && entry.rate > 0) {
        rates[key] = entry.rate;
      } else if (entry.credit > 0) {
        const qty = (entry.weightIn || 0) > 0 ? entry.weightIn! : entry.itemsIn || 0;
        if (qty > 0) {
          rates[key] = Number((entry.credit / qty).toFixed(2));
        }
      }
    });
  });

  return rates;
}

function lookupMaterialRate(materialName: string, rateMap: Record<string, number>): number {
  const lower = materialName.trim().toLowerCase();
  if (rateMap[lower] !== undefined) return rateMap[lower];

  // Fuzzy match longest key contained in materialName or vice versa
  const keys = Object.keys(rateMap).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    if (lower.includes(k) || k.includes(lower)) {
      return rateMap[k];
    }
  }

  if (lower.includes('heavy') && lower.includes('pipe')) return rateMap['m.s. heavy pipe'] || 295;
  if (lower.includes('pipe') || lower.includes('steel')) return rateMap['m.s. steel pipe'] || 290;
  if (lower.includes('bolt') || lower.includes('pin')) return rateMap['safety bolt'] || 15;
  if (lower.includes('bushing') || lower.includes('rubber') || lower.includes('canopy')) {
    return rateMap['rubber bushing'] || 6;
  }
  if (lower.includes('powder') || lower.includes('paint')) return rateMap['powder'] || 1200;
  return 0;
}

function inferPipeWeightFromRodText(text: string): { weightKg: number; isHeavy: boolean } | null {
  const lower = text.toLowerCase();
  const isHeavy = lower.includes('heavy') || lower.includes('industrial') || lower.includes('14g') || lower.includes('14 gauge');
  if (lower.includes('48')) return { weightKg: isHeavy ? 2.35 : 2.25, isHeavy };
  if (lower.includes('36')) return { weightKg: isHeavy ? 1.75 : 1.7, isHeavy };
  if (lower.includes('30')) return { weightKg: 1.4, isHeavy };
  if (lower.includes('24')) return { weightKg: isHeavy ? 1.25 : 1.1, isHeavy };
  if (lower.includes('20')) return { weightKg: 1.25, isHeavy };
  if (lower.includes('18')) return { weightKg: 0.8, isHeavy };
  if (lower.includes('12')) return { weightKg: 0.6, isHeavy };
  if (lower.includes('6"') || lower.includes('6 inch')) return { weightKg: 0.35, isHeavy };
  if (lower.includes('pedestal')) return { weightKg: 1.25, isHeavy };
  if (lower.includes('rod') || lower.includes('down')) return { weightKg: 0.85, isHeavy };
  return null;
}

function estimateInvoiceItemProjectedCost(
  state: AppState,
  txn: Transaction,
  itemName: string,
  itemSize: string | undefined,
  sellRate: number,
  itemBatchId: string | undefined,
  rateMap: Record<string, number>
): { unitCost: number; basis: ChequeBatchCostBasis } {
  const catalog = [...(state.products || []), ...(state.items || [])];
  const cleanName = itemName.replace(/\([^)]*\)/g, '').trim().toLowerCase();
  const fullNameLower = itemName.trim().toLowerCase();
  const isJobWork = Boolean(txn.isJobWork);

  // 1. Check for an explicitly matching ProductionProjectCostEstimate
  const activeBatchUpper = (itemBatchId || txn.batchId || '').trim().toUpperCase();
  const factoryLower = (txn.factory || '').trim().toLowerCase();
  const sizeDigitsMatch = `${itemSize || ''} ${itemName}`.match(/\b(6|12|16|18|20|24|30|36|42|48|60)\b/);
  const itemSizeToken = sizeDigitsMatch ? sizeDigitsMatch[1] : '';

  const matchedProject = (state.productionProjects || []).find(proj => {
    if (!proj.productionCostPerUnit || proj.productionCostPerUnit <= 0) return false;
    const projJobWork = Boolean(proj.customerSuppliedWeightSavedKg && proj.customerSuppliedWeightSavedKg > 0) ||
      (proj.materialEstimates || []).some(m => m.sourceType === 'customer_provided');
    if (projJobWork !== isJobWork) return false;

    const batchMatched =
      Boolean(activeBatchUpper) &&
      (proj.projectName.toUpperCase().includes(activeBatchUpper) ||
        Boolean(proj.notes && proj.notes.toUpperCase().includes(activeBatchUpper)));

    const partyMatched = Boolean(factoryLower) && proj.targetPartyName.trim().toLowerCase() === factoryLower;
    const projDigitsMatch = proj.rodSize.match(/\b(6|12|16|18|20|24|30|36|42|48|60)\b/);
    const sizeAligned = !itemSizeToken || !projDigitsMatch || itemSizeToken === projDigitsMatch[1];

    // Guard against matching a custom quoted project to a totally different price tier unless batch-explicit
    const priceAligned =
      batchMatched ||
      (sellRate > 0 && proj.quotedPricePerUnit > 0 && Math.abs(proj.quotedPricePerUnit - sellRate) <= Math.max(sellRate, proj.quotedPricePerUnit) * 0.25);

    return (batchMatched && sizeAligned) || (partyMatched && sizeAligned && priceAligned);
  });

  if (matchedProject) {
    return {
      unitCost: Number(matchedProject.productionCostPerUnit.toFixed(2)),
      basis: 'Project Costing'
    };
  }

  // 2. Match against Product Catalog BOM Recipe
  const matchedProduct =
    catalog.find(p => p.name.trim().toLowerCase() === cleanName || p.name.trim().toLowerCase() === fullNameLower) ||
    catalog.find(p => {
      const pLower = p.name.trim().toLowerCase();
      return (cleanName && pLower.includes(cleanName)) || (pLower && fullNameLower.includes(pLower));
    }) ||
    (itemSizeToken
      ? catalog.find(
          p =>
            Boolean(p.recipe && p.recipe.length > 0) &&
            (Boolean(p.size && p.size.includes(itemSizeToken)) || p.name.includes(itemSizeToken))
        )
      : undefined);

  if (matchedProduct && matchedProduct.recipe && matchedProduct.recipe.length > 0) {
    let unitCost = 0;
    matchedProduct.recipe.forEach(rec => {
      const matLower = rec.material.toLowerCase();
      const isPipe = matLower.includes('pipe') || matLower.includes('steel');
      if (rec.customerSupplied || (isJobWork && isPipe)) {
        return; // Customer supplied material carries Rs 0 cost
      }
      const matRate = lookupMaterialRate(rec.material, rateMap);
      const consumption = rec.weightPerUnit ?? rec.itemsPerUnit ?? 0;
      unitCost += matRate * consumption;
    });

    // If Job-Work order and matched product recipe didn't produce a non-zero fitting cost, include standard fitting/operation cost
    if (isJobWork && unitCost === 0) {
      const boltsRate = lookupMaterialRate('Safety Bolt & Cotter Pin', rateMap);
      unitCost = boltsRate;
    }

    return {
      unitCost: Number(unitCost.toFixed(2)),
      basis: isJobWork ? 'Job-Work BOM' : 'Product BOM'
    };
  }

  // 3. Infer BOM cost from rod dimension / size specification
  const rodSpec = inferPipeWeightFromRodText(`${itemName} ${itemSize || ''}`);
  if (rodSpec) {
    const pipeRate = isJobWork
      ? 0
      : rodSpec.isHeavy
      ? rateMap['m.s. heavy pipe'] || 295
      : rateMap['m.s. steel pipe'] || 290;
    const hardwareCost =
      (rateMap['safety bolt'] || 15) +
      (itemName.toLowerCase().includes('pedestal') ? 0 : rateMap['rubber bushing'] || 6);
    const unitCost = pipeRate * rodSpec.weightKg + hardwareCost;
    return {
      unitCost: Number(unitCost.toFixed(2)),
      basis: isJobWork ? 'Job-Work BOM' : 'Rod Size Spec'
    };
  }

  // 4. Fallback ratio when an uncatalogued / custom line has no BOM or rod spec
  const fallbackRatio = isJobWork ? 0.65 : 0.82;
  return {
    unitCost: Number((Math.max(0, sellRate) * fallbackRatio).toFixed(2)),
    basis: 'Rate Estimate'
  };
}

export interface BatchKpiTrendPoint {
  batchId: string;
  displayLabel: string;
  earliestDateISO: string;
  earliestDateLabel: string;
  invoiceCount: number;
  totalUnits: number;
  billedRevenue: number;
  projectedCost: number;
  projectedProfit: number;
  actualProfit: number;
  realizedCashProfit: number;
  projectedMarginPct: number | null;
  actualMarginPct: number | null;
  efficiencyPct: number | null;
  profitVariance: number;
  totalReceived: number;
  cashAndClearedReceived: number;
  pendingChequeAmount: number;
  bouncedChequeAmount: number;
  collectionRatePercent: number | null;
  isSelectedChequeBatch: boolean;
  isOrderFallback: boolean;
  chequeCount: number;
  primaryChequeId?: string;
}

export interface BatchKpiDashboardSummary {
  points: BatchKpiTrendPoint[];
  selectedBatchPoint: BatchKpiTrendPoint | null;
  totalBatches: number;
  avgEfficiencyPct: number | null;
  totalProjectedProfit: number;
  totalActualProfit: number;
  overallVariance: number;
  efficiencyDeltaTrendPct: number | null;
  hasMultipleBatches: boolean;
  basisMode: 'with_cheques' | 'cash_only';
}

function evaluateTransactionsBatchProfitabilityCore(params: {
  state: AppState;
  scopedTransactions: Transaction[];
  allCheques: ChequeRecord[];
  paymentsByTxnId: Map<string, CustomerPayment[]>;
  rateMap: Record<string, number>;
  chequeStatusByNorm: Map<string, ChequeStatus>;
  scopeBatchIds: string[];
  hasDirectScope: boolean;
  selectedChequeId?: string;
  scopeType: ChequeBatchProfitabilitySummary['scopeType'];
  scopeLabel: string;
}): ChequeBatchProfitabilitySummary {
  const {
    state,
    scopedTransactions,
    allCheques,
    paymentsByTxnId,
    rateMap,
    chequeStatusByNorm,
    scopeBatchIds,
    hasDirectScope,
    selectedChequeId,
    scopeType,
    scopeLabel
  } = params;

  if (scopedTransactions.length === 0) {
    return {
      hasInvoices: false,
      scopeType: 'none',
      scopeLabel: 'No Linked Sales Invoices',
      invoiceCount: 0,
      totalUnits: 0,
      invoiceBilledTotal: 0,
      cashAndClearedReceived: 0,
      pendingChequeAmount: 0,
      bouncedChequeAmount: 0,
      totalReceived: 0,
      projectedCost: 0,
      netProfit: 0,
      realizedCashProfit: 0,
      profitMarginPercent: null,
      costCoveragePercent: null,
      collectionRatePercent: null,
      projectedProfitOnBilled: 0,
      itemBreakdown: []
    };
  }

  const scopedTxnIdSet = new Set(scopedTransactions.map(t => t.id));
  const scopeBatchSet = new Set(scopeBatchIds.map(b => b.trim().toUpperCase()));

  // Gather incoming (customer_received or endorsed_to_supplier) cheques tied to these orders or batches
  const linkedIncomingChequeMap = new Map<string, ChequeRecord>();

  allCheques.forEach(c => {
    if (c.chequeType === 'company_issued') return;

    const cBatches = new Set<string>();
    if (c.batchId) cBatches.add(c.batchId.trim().toUpperCase());
    (c.batchIds || []).forEach(b => cBatches.add(b.trim().toUpperCase()));

    const matchesBatch = Array.from(scopeBatchSet).some(b => cBatches.has(b));
    const matchesTxn = (c.linkedOrderIds || []).some(id => scopedTxnIdSet.has(id));
    const isSelfInDirectScope = Boolean(selectedChequeId && c.id === selectedChequeId && hasDirectScope);

    if (matchesBatch || matchesTxn || isSelfInDirectScope) {
      linkedIncomingChequeMap.set(normalizeChequeNo(c.chequeNo), c);
    }
  });

  // Also ensure customer ledger entries referencing scoped txnIds without linkedOrderIds get included
  (state.customerLedgers || []).forEach(acc => {
    (acc.entries || []).forEach(entry => {
      if (entry.isReversal || !entry.chequeNo || !entry.txnId || !scopedTxnIdSet.has(entry.txnId)) return;
      const norm = normalizeChequeNo(entry.chequeNo);
      if (!linkedIncomingChequeMap.has(norm)) {
        const matchChq = allCheques.find(c => normalizeChequeNo(c.chequeNo) === norm);
        if (matchChq && matchChq.chequeType !== 'company_issued') {
          linkedIncomingChequeMap.set(norm, matchChq);
        }
      }
    });
  });

  // Aggregate invoice billed total, item costs, and non-bounced invoice payments without double-counting cheques
  let invoiceBilledTotal = 0;
  let totalUnits = 0;
  let projectedCost = 0;
  let cashAndClearedFromTxns = 0;
  const matchedChequeNormsInPayments = new Set<string>();
  const itemBreakdown: ChequeBatchItemCostLine[] = [];

  scopedTransactions.forEach(txn => {
    invoiceBilledTotal += txn.total || 0;

    const parsedItems = parseTransactionItems(txn);
    parsedItems.forEach((item, idx) => {
      const qty = Math.max(0, item.qty || 0);
      totalUnits += qty;
      const est = estimateInvoiceItemProjectedCost(
        state,
        txn,
        item.name,
        item.size,
        item.rate,
        item.batchId,
        rateMap
      );
      const lineCost = Number((qty * est.unitCost).toFixed(2));
      projectedCost += lineCost;

      itemBreakdown.push({
        key: `${txn.id}_${idx}_${item.name}`,
        txnId: txn.id,
        txnDate: txn.date,
        itemName: item.name,
        size: item.size,
        qty,
        sellRate: item.rate,
        lineRevenue: item.total,
        projectedUnitCost: est.unitCost,
        projectedTotalCost: lineCost,
        costBasis: est.basis,
        isJobWork: Boolean(txn.isJobWork),
        batchId: item.batchId || txn.batchId
      });
    });

    const payments = paymentsByTxnId.get(txn.id) || [];
    let validCashOrClearedOnTxn = 0;

    payments.forEach(p => {
      const amt = p.amount || 0;
      if (amt <= 0) return;

      // Check if this payment row references a tracked cheque
      const detailNorm = p.detail ? normalizeChequeNo(p.detail) : '';
      let matchedLinkedCheque: ChequeRecord | undefined;

      linkedIncomingChequeMap.forEach((c, norm) => {
        if (detailNorm && detailNorm.includes(norm)) {
          matchedLinkedCheque = c;
        }
      });

      if (matchedLinkedCheque) {
        matchedChequeNormsInPayments.add(normalizeChequeNo(matchedLinkedCheque.chequeNo));
        if (matchedLinkedCheque.status === 'cleared') {
          validCashOrClearedOnTxn += amt;
        }
        // pending / presented / overdue / bounced are classified separately via linkedIncomingChequeMap
        return;
      }

      // Check if payment references ANY bounced cheque elsewhere in the system
      let isBouncedPayment = false;
      if (detailNorm) {
        chequeStatusByNorm.forEach((st, norm) => {
          if ((st === 'bounced' || st === 'returned') && detailNorm.includes(norm)) {
            isBouncedPayment = true;
          }
        });
      }
      if (isBouncedPayment) return;

      validCashOrClearedOnTxn += amt;
    });

    if (txn.paid) {
      // Subtract any still-pending linked cheque bound directly to this txn so we don't double-count
      let pendingOverlapOnPaidTxn = 0;
      linkedIncomingChequeMap.forEach(c => {
        if (
          (c.linkedOrderIds || []).includes(txn.id) &&
          (c.status === 'pending' || c.status === 'presented' || c.status === 'overdue')
        ) {
          pendingOverlapOnPaidTxn += c.amount || 0;
        }
      });
      cashAndClearedFromTxns += Math.max(
        validCashOrClearedOnTxn,
        Math.max(0, (txn.total || 0) - pendingOverlapOnPaidTxn)
      );
    } else {
      cashAndClearedFromTxns += validCashOrClearedOnTxn;
    }
  });

  // Account for linked incoming cheques (pending/presented/overdue, bounced, and any cleared cheques not yet in CustomerPayments)
  let pendingChequeAmount = 0;
  let bouncedChequeAmount = 0;
  let additionalClearedCheques = 0;

  linkedIncomingChequeMap.forEach((c, norm) => {
    const amt = c.amount || 0;
    if (c.status === 'bounced' || c.status === 'returned') {
      bouncedChequeAmount += amt;
    } else if (c.status === 'cleared') {
      if (!matchedChequeNormsInPayments.has(norm)) {
        // Only add if scoped invoices aren't already fully settled via txn.paid/payments
        const remainingInvoiceCapacity = Math.max(
          0,
          invoiceBilledTotal - cashAndClearedFromTxns - additionalClearedCheques
        );
        if (remainingInvoiceCapacity > 0) {
          additionalClearedCheques += Math.min(amt, remainingInvoiceCapacity);
        }
      }
    } else {
      // pending, presented, overdue
      pendingChequeAmount += amt;
    }
  });

  const cashAndClearedReceived = Number((cashAndClearedFromTxns + additionalClearedCheques).toFixed(2));
  const totalReceived = Number((cashAndClearedReceived + pendingChequeAmount).toFixed(2));
  projectedCost = Number(projectedCost.toFixed(2));

  const netProfit = Number((totalReceived - projectedCost).toFixed(2));
  const realizedCashProfit = Number((cashAndClearedReceived - projectedCost).toFixed(2));
  const projectedProfitOnBilled = Number((invoiceBilledTotal - projectedCost).toFixed(2));

  const profitMarginPercent =
    totalReceived > 0 ? Number(((netProfit / totalReceived) * 100).toFixed(1)) : null;
  const costCoveragePercent =
    projectedCost > 0 ? Number(((totalReceived / projectedCost) * 100).toFixed(1)) : null;
  const collectionRatePercent =
    invoiceBilledTotal > 0 ? Number(((totalReceived / invoiceBilledTotal) * 100).toFixed(1)) : null;

  return {
    hasInvoices: true,
    scopeType,
    scopeLabel,
    invoiceCount: scopedTransactions.length,
    totalUnits,
    invoiceBilledTotal: Number(invoiceBilledTotal.toFixed(2)),
    cashAndClearedReceived,
    pendingChequeAmount: Number(pendingChequeAmount.toFixed(2)),
    bouncedChequeAmount: Number(bouncedChequeAmount.toFixed(2)),
    totalReceived,
    projectedCost,
    netProfit,
    realizedCashProfit,
    profitMarginPercent,
    costCoveragePercent,
    collectionRatePercent,
    projectedProfitOnBilled,
    itemBreakdown
  };
}

function computeBatchProfitability(
  state: AppState,
  selectedCheque: ChequeRecord,
  allCheques: ChequeRecord[],
  invoiceReferences: ChequeInvoiceReferenceItem[],
  batchMetadataList: ChequeBatchMetadataItem[],
  paymentsByTxnId: Map<string, CustomerPayment[]>,
  scopeBatchIds: string[]
): ChequeBatchProfitabilitySummary {
  const txnById = new Map<string, Transaction>();
  (state.transactions || []).forEach(t => txnById.set(t.id, t));

  const directTxnsMap = new Map<string, Transaction>();
  const fallbackTxnsMap = new Map<string, Transaction>();

  invoiceReferences.forEach(ref => {
    const txn = txnById.get(ref.txnId);
    if (!txn) return;
    if (ref.isDirectMatch) {
      directTxnsMap.set(txn.id, txn);
    } else {
      fallbackTxnsMap.set(txn.id, txn);
    }
  });

  batchMetadataList.forEach(meta => {
    meta.linkedTransactions.forEach(txn => {
      directTxnsMap.set(txn.id, txn);
    });
  });

  const hasDirectScope = directTxnsMap.size > 0;
  const scopedTransactions = hasDirectScope
    ? Array.from(directTxnsMap.values())
    : Array.from(fallbackTxnsMap.values());

  const scopeType: ChequeBatchProfitabilitySummary['scopeType'] =
    scopedTransactions.length === 0
      ? 'none'
      : scopeBatchIds.length > 0 && hasDirectScope
      ? 'batch_linked'
      : hasDirectScope
      ? 'direct_invoice'
      : 'customer_fallback';

  const scopeLabel =
    scopeType === 'batch_linked'
      ? `Batch ${scopeBatchIds.join(', ')}`
      : scopeType === 'direct_invoice'
      ? `Linked Invoice${scopedTransactions.length > 1 ? 's' : ''}`
      : scopeType === 'customer_fallback'
      ? 'Recent Customer Orders (No Direct Link)'
      : 'No Linked Sales Invoices';

  const rateMap = buildLiveMaterialRateMap(state);
  const chequeStatusByNorm = new Map<string, ChequeStatus>();
  allCheques.forEach(c => {
    chequeStatusByNorm.set(normalizeChequeNo(c.chequeNo), c.status);
  });

  return evaluateTransactionsBatchProfitabilityCore({
    state,
    scopedTransactions,
    allCheques,
    paymentsByTxnId,
    rateMap,
    chequeStatusByNorm,
    scopeBatchIds,
    hasDirectScope,
    selectedChequeId: selectedCheque.id,
    scopeType,
    scopeLabel
  });
}

function toSortableDateISO(rawDate?: string): string {
  if (!rawDate) return '9999-12-31';
  const trimmed = rawDate.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const fromDmy = dmyToISO(trimmed);
  if (fromDmy) return fromDmy;
  return '9999-12-31';
}

function formatBatchShortLabel(batchId: string): string {
  const lotMatch = batchId.match(/(LOT\d+|[A-Z0-9]+)$/i);
  if (batchId.startsWith('ORD-')) return batchId;
  if (batchId.length > 14 && lotMatch) {
    return lotMatch[1].toUpperCase();
  }
  return batchId.replace(/^BATCH-/i, '');
}

/**
 * Computes chronological batch-to-batch KPI efficiency trends comparing projected
 * profitability (billed revenue - projected BOM/project cost) vs actual profitability
 * (collected/realized revenue - projected cost) across all production batches.
 */
export function computeBatchKpiTrends(
  state: AppState,
  selectedCheque: ChequeRecord | null,
  allCheques: ChequeRecord[],
  basisMode: 'with_cheques' | 'cash_only' = 'with_cheques'
): BatchKpiDashboardSummary {
  const transactions = state.transactions || [];
  if (transactions.length === 0) {
    return {
      points: [],
      selectedBatchPoint: null,
      totalBatches: 0,
      avgEfficiencyPct: null,
      totalProjectedProfit: 0,
      totalActualProfit: 0,
      overallVariance: 0,
      efficiencyDeltaTrendPct: null,
      hasMultipleBatches: false,
      basisMode
    };
  }

  const rateMap = buildLiveMaterialRateMap(state);
  const chequeStatusByNorm = new Map<string, ChequeStatus>();
  const batchIdByOrderId = new Map<string, string>();
  const chequesByBatchMap = new Map<string, ChequeRecord[]>();

  allCheques.forEach(c => {
    chequeStatusByNorm.set(normalizeChequeNo(c.chequeNo), c.status);
    const cBatch = c.batchId?.trim().toUpperCase() || c.batchIds?.[0]?.trim().toUpperCase();
    if (cBatch) {
      (c.linkedOrderIds || []).forEach(ordId => {
        if (!batchIdByOrderId.has(ordId)) {
          batchIdByOrderId.set(ordId, cBatch);
        }
      });
    }
    const allCBatches = new Set<string>();
    if (c.batchId?.trim()) allCBatches.add(c.batchId.trim().toUpperCase());
    (c.batchIds || []).forEach(b => {
      if (b.trim()) allCBatches.add(b.trim().toUpperCase());
    });
    allCBatches.forEach(bId => {
      const arr = chequesByBatchMap.get(bId) || [];
      arr.push(c);
      chequesByBatchMap.set(bId, arr);
    });
  });

  const paymentsByTxnId = new Map<string, CustomerPayment[]>();
  (state.customerPayments || []).forEach(p => {
    const arr = paymentsByTxnId.get(p.txnId) || [];
    arr.push(p);
    paymentsByTxnId.set(p.txnId, arr);
  });

  const selectedBatchSet = new Set<string>();
  const selectedOrderSet = new Set<string>();
  if (selectedCheque) {
    if (selectedCheque.batchId?.trim()) selectedBatchSet.add(selectedCheque.batchId.trim().toUpperCase());
    (selectedCheque.batchIds || []).forEach(b => {
      if (b.trim()) selectedBatchSet.add(b.trim().toUpperCase());
    });
    (selectedCheque.linkedOrderIds || []).forEach(o => selectedOrderSet.add(o));
  }

  const groups = new Map<
    string,
    { batchId: string; isOrderFallback: boolean; txns: Transaction[]; earliestISO: string; earliestLabel: string }
  >();

  transactions.forEach(txn => {
    const explicitBatch =
      txn.batchId?.trim().toUpperCase() ||
      batchIdByOrderId.get(txn.id) ||
      txn.itemBatches?.split(',')[0]?.trim().toUpperCase();

    const groupKey = explicitBatch || `ORD-${txn.id}`;
    const isOrderFallback = !explicitBatch;
    const txnISO = toSortableDateISO(txn.date);

    const existing = groups.get(groupKey);
    if (!existing) {
      groups.set(groupKey, {
        batchId: groupKey,
        isOrderFallback,
        txns: [txn],
        earliestISO: txnISO,
        earliestLabel: txn.date || txnISO
      });
    } else {
      existing.txns.push(txn);
      if (txnISO < existing.earliestISO) {
        existing.earliestISO = txnISO;
        existing.earliestLabel = txn.date || txnISO;
      }
    }
  });

  const points: BatchKpiTrendPoint[] = Array.from(groups.values())
    .sort((a, b) => a.earliestISO.localeCompare(b.earliestISO) || a.batchId.localeCompare(b.batchId))
    .map(group => {
      const scopeBatchIds = group.isOrderFallback ? [] : [group.batchId];
      const summary = evaluateTransactionsBatchProfitabilityCore({
        state,
        scopedTransactions: group.txns,
        allCheques,
        paymentsByTxnId,
        rateMap,
        chequeStatusByNorm,
        scopeBatchIds,
        hasDirectScope: true,
        selectedChequeId: selectedCheque?.id,
        scopeType: group.isOrderFallback ? 'direct_invoice' : 'batch_linked',
        scopeLabel: group.batchId
      });

      const batchTxnIds = new Set(group.txns.map(t => t.id));
      const linkedChequesForBatch = !group.isOrderFallback
        ? chequesByBatchMap.get(group.batchId) || []
        : allCheques.filter(c => (c.linkedOrderIds || []).some(id => batchTxnIds.has(id)));

      const isSelectedChequeBatch =
        (!group.isOrderFallback && selectedBatchSet.has(group.batchId)) ||
        group.txns.some(t => selectedOrderSet.has(t.id));

      const primaryCheque =
        (isSelectedChequeBatch && selectedCheque ? selectedCheque : undefined) ||
        linkedChequesForBatch[0];

      const projectedProfit = summary.projectedProfitOnBilled;
      const actualProfit =
        basisMode === 'cash_only' ? summary.realizedCashProfit : summary.netProfit;
      const revenueBasis =
        basisMode === 'cash_only' ? summary.cashAndClearedReceived : summary.totalReceived;

      const projectedMarginPct =
        summary.invoiceBilledTotal > 0
          ? Number(((projectedProfit / summary.invoiceBilledTotal) * 100).toFixed(1))
          : null;
      const actualMarginPct =
        revenueBasis > 0 ? Number(((actualProfit / revenueBasis) * 100).toFixed(1)) : null;

      let efficiencyPct: number | null = null;
      if (projectedProfit > 0) {
        efficiencyPct = Number(((actualProfit / projectedProfit) * 100).toFixed(1));
      } else if (projectedProfit === 0) {
        efficiencyPct = actualProfit >= 0 ? 100 : 0;
      }

      const profitVariance = Number((actualProfit - projectedProfit).toFixed(2));

      return {
        batchId: group.batchId,
        displayLabel: formatBatchShortLabel(group.batchId),
        earliestDateISO: group.earliestISO,
        earliestDateLabel: group.earliestLabel,
        invoiceCount: summary.invoiceCount,
        totalUnits: summary.totalUnits,
        billedRevenue: summary.invoiceBilledTotal,
        projectedCost: summary.projectedCost,
        projectedProfit,
        actualProfit,
        realizedCashProfit: summary.realizedCashProfit,
        projectedMarginPct,
        actualMarginPct,
        efficiencyPct,
        profitVariance,
        totalReceived: summary.totalReceived,
        cashAndClearedReceived: summary.cashAndClearedReceived,
        pendingChequeAmount: summary.pendingChequeAmount,
        bouncedChequeAmount: summary.bouncedChequeAmount,
        collectionRatePercent: summary.collectionRatePercent,
        isSelectedChequeBatch,
        isOrderFallback: group.isOrderFallback,
        chequeCount: linkedChequesForBatch.length,
        primaryChequeId: primaryCheque?.id
      };
    });

  const totalProjectedProfit = Number(
    points.reduce((s, p) => s + p.projectedProfit, 0).toFixed(2)
  );
  const totalActualProfit = Number(
    points.reduce((s, p) => s + p.actualProfit, 0).toFixed(2)
  );
  const overallVariance = Number((totalActualProfit - totalProjectedProfit).toFixed(2));
  const avgEfficiencyPct =
    totalProjectedProfit > 0
      ? Number(((totalActualProfit / totalProjectedProfit) * 100).toFixed(1))
      : null;

  let efficiencyDeltaTrendPct: number | null = null;
  if (points.length >= 2) {
    const prev = points[points.length - 2];
    const curr = points[points.length - 1];
    if (prev.efficiencyPct !== null && curr.efficiencyPct !== null) {
      efficiencyDeltaTrendPct = Number((curr.efficiencyPct - prev.efficiencyPct).toFixed(1));
    }
  }

  const selectedBatchPoint =
    points.find(p => p.isSelectedChequeBatch) || (points.length > 0 ? points[points.length - 1] : null);

  return {
    points,
    selectedBatchPoint,
    totalBatches: points.length,
    avgEfficiencyPct,
    totalProjectedProfit,
    totalActualProfit,
    overallVariance,
    efficiencyDeltaTrendPct,
    hasMultipleBatches: points.length > 1,
    basisMode
  };
}

/**
 * Aggregates complete contextual intelligence for a selected cheque:
 * 1. Timestamped audit trail & source ledger vouchers
 * 2. Original invoice / sales order references & linked customer payments
 * 3. Associated production batch metadata, tracking numbers, and due-window warnings
 * 4. Batch profitability (total received vs projected cost across underlying invoice items)
 */
export function resolveChequeDetailContext(
  state: AppState,
  cheque: ChequeRecord
): ChequeAggregatedDetailContext {
  const normKey = normalizeChequeNo(cheque.chequeNo);
  const allCheques = extractAllCheques(state);

  // 1. Chronological History Timeline for this cheque
  const historyTimeline = buildChequeAuditTimeline(state).filter(
    l => l.normalizedChequeNo === normKey || normalizeChequeNo(l.chequeNo) === normKey
  );

  // 2. Originating Ledger Vouchers
  const sourceVouchers: ChequeSourceVoucherRef[] = [];
  const directTxnIds = new Set<string>(cheque.linkedOrderIds || []);
  const batchIdSet = new Set<string>();
  if (cheque.batchId && cheque.batchId.trim()) batchIdSet.add(cheque.batchId.trim().toUpperCase());
  (cheque.batchIds || []).forEach(b => {
    if (b && b.trim()) batchIdSet.add(b.trim().toUpperCase());
  });

  (state.customerLedgers || []).forEach(acc => {
    (acc.entries || []).forEach(entry => {
      const entryNorm = entry.chequeNo ? normalizeChequeNo(entry.chequeNo) : '';
      const isMatch =
        entry.id === cheque.customerEntryId || (normKey && entryNorm && entryNorm === normKey);
      if (!isMatch || entry.isReversal) return;

      sourceVouchers.push({
        ledgerType: 'Customer Ledger',
        ledgerName: acc.name,
        entryId: entry.id,
        date: entry.date,
        time: entry.time,
        desc: entry.desc,
        detail: entry.detail,
        debit: entry.debit,
        credit: entry.credit,
        method: entry.method,
        accountNumber: entry.accountNumber,
        txnId: entry.txnId,
        batchId: entry.batchId
      });
      if (entry.txnId) directTxnIds.add(entry.txnId);
      if (entry.batchId && entry.batchId.trim()) batchIdSet.add(entry.batchId.trim().toUpperCase());
    });
  });

  (state.rawSuppliers || []).forEach(sup => {
    (sup.entries || []).forEach(entry => {
      const entryNorm = entry.chequeNo ? normalizeChequeNo(entry.chequeNo) : '';
      const isMatch =
        entry.id === cheque.supplierEntryId || (normKey && entryNorm && entryNorm === normKey);
      if (!isMatch || entry.isReversal) return;

      sourceVouchers.push({
        ledgerType: 'Raw Supplier Ledger',
        ledgerName: sup.name,
        entryId: entry.id,
        date: entry.date,
        time: entry.time,
        desc: entry.desc,
        detail: entry.detail,
        debit: entry.debit,
        credit: entry.credit,
        method: entry.method,
        accountNumber: entry.accountNumber,
        batchId: entry.batchId
      });
      if (entry.batchId && entry.batchId.trim()) batchIdSet.add(entry.batchId.trim().toUpperCase());
    });
  });

  (state.painters || []).forEach(pnt => {
    (pnt.entries || []).forEach(entry => {
      const entryNorm = entry.chequeNo ? normalizeChequeNo(entry.chequeNo) : '';
      const isMatch =
        (cheque.otherLedgerType === 'paint' && entry.id === cheque.otherEntryId) ||
        (normKey && entryNorm && entryNorm === normKey);
      if (!isMatch) return;

      sourceVouchers.push({
        ledgerType: 'Painter Ledger',
        ledgerName: pnt.name,
        entryId: entry.id,
        date: entry.date,
        time: entry.time,
        desc: entry.desc,
        detail: entry.detail,
        debit: entry.debit,
        credit: entry.credit,
        method: entry.method,
        accountNumber: entry.accountNumber,
        batchId: entry.batchId
      });
      if (entry.batchId && entry.batchId.trim()) batchIdSet.add(entry.batchId.trim().toUpperCase());
    });
  });

  (state.customLedgersList || []).forEach(cul => {
    (cul.entries || []).forEach(entry => {
      const entryNorm = entry.chequeNo ? normalizeChequeNo(entry.chequeNo) : '';
      const isMatch =
        (cheque.otherLedgerType === 'custom' && entry.id === cheque.otherEntryId) ||
        (normKey && entryNorm && entryNorm === normKey);
      if (!isMatch) return;

      sourceVouchers.push({
        ledgerType: 'Custom Ledger',
        ledgerName: cul.name,
        entryId: entry.id,
        date: entry.date,
        time: entry.time,
        desc: entry.desc,
        detail: entry.detail,
        debit: entry.debit,
        credit: entry.credit,
        method: entry.method,
        accountNumber: entry.accountNumber
      });
    });
  });

  // Also capture payment records mentioning this cheque # so their txnId links to original invoice
  const paymentMatchedTxnIds = new Set<string>();
  const paymentsByTxnId = new Map<string, CustomerPayment[]>();
  (state.customerPayments || []).forEach(p => {
    const arr = paymentsByTxnId.get(p.txnId) || [];
    arr.push(p);
    paymentsByTxnId.set(p.txnId, arr);

    if (normKey && p.detail && normalizeChequeNo(p.detail).includes(normKey)) {
      paymentMatchedTxnIds.add(p.txnId);
    }
  });

  // 3. Original Invoice References from Transactions
  const invoiceReferences: ChequeInvoiceReferenceItem[] = [];
  const matchedTxnIds = new Set<string>();

  const toInvoiceRef = (
    txn: Transaction,
    matchReason: ChequeInvoiceReferenceItem['matchReason'],
    isDirectMatch: boolean
  ): ChequeInvoiceReferenceItem => {
    const payments = paymentsByTxnId.get(txn.id) || [];
    const totalPaidOnInvoice = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
    return {
      txnId: txn.id,
      date: txn.date,
      time: txn.time,
      factory: txn.factory || cheque.customerLedgerName || 'Direct / Cash Sale',
      itemsSummary: txn.itemsSummary,
      itemCount: txn.itemCount,
      sizes: txn.sizes,
      colors: txn.colors,
      total: txn.total,
      paid: txn.paid,
      method: txn.method,
      batchId: txn.batchId,
      trackingNumber: txn.trackingNumber,
      gatePassNo: txn.gatePass?.gatePassNo,
      gateSequenceNo: txn.gateSequenceNo || txn.gatePass?.gateSequenceNo,
      matchReason,
      isDirectMatch,
      payments,
      totalPaidOnInvoice
    };
  };

  (state.transactions || []).forEach(txn => {
    const txnBankNorm = txn.detailBank ? normalizeChequeNo(txn.detailBank) : '';
    const txnOnlineNorm = txn.detailOnline ? normalizeChequeNo(txn.detailOnline) : '';
    const txnNotesNorm = txn.batchNotes ? normalizeChequeNo(txn.batchNotes) : '';

    const hasDirectOrderId = directTxnIds.has(txn.id);
    const hasChequeTokenInTxn =
      Boolean(normKey) &&
      (txnBankNorm.includes(normKey) ||
        txnOnlineNorm.includes(normKey) ||
        txnNotesNorm.includes(normKey) ||
        paymentMatchedTxnIds.has(txn.id));

    const txnBatchTokens = new Set<string>();
    if (txn.batchId && txn.batchId.trim()) txnBatchTokens.add(txn.batchId.trim().toUpperCase());
    if (txn.itemBatches) {
      txn.itemBatches.split(',').forEach(b => {
        if (b.trim()) txnBatchTokens.add(b.trim().toUpperCase());
      });
    }
    const hasBatchIntersection = Array.from(batchIdSet).some(b => txnBatchTokens.has(b));

    if (hasDirectOrderId) {
      matchedTxnIds.add(txn.id);
      invoiceReferences.push(toInvoiceRef(txn, 'Direct Invoice Link', true));
      txnBatchTokens.forEach(b => batchIdSet.add(b));
    } else if (hasChequeTokenInTxn) {
      matchedTxnIds.add(txn.id);
      invoiceReferences.push(toInvoiceRef(txn, 'Cheque # Referenced', true));
      txnBatchTokens.forEach(b => batchIdSet.add(b));
    } else if (hasBatchIntersection) {
      matchedTxnIds.add(txn.id);
      invoiceReferences.push(toInvoiceRef(txn, 'Batch Match', true));
    }
  });

  // Fallback for customer cheques with no explicit Order ID / Batch link on the voucher:
  // surface recent invoices belonging to the same customer party clearly tagged as party context
  const customerPartyName = cheque.customerLedgerName || (cheque.chequeType !== 'company_issued' ? cheque.payerParty : undefined);
  if (invoiceReferences.length === 0 && customerPartyName) {
    const targetLower = customerPartyName.trim().toLowerCase();
    const customerTxns = (state.transactions || [])
      .filter(t => t.factory && t.factory.trim().toLowerCase() === targetLower)
      .slice(-3)
      .reverse();

    customerTxns.forEach(txn => {
      if (!matchedTxnIds.has(txn.id)) {
        matchedTxnIds.add(txn.id);
        invoiceReferences.push(toInvoiceRef(txn, 'Recent Customer Invoice', false));
      }
    });
  }

  // 4. Associated Batch Metadata & Tracking Identifiers
  const finalBatchIds = Array.from(batchIdSet);
  const trackingSet = new Set<string>();
  const batchSummaries = summarizeTrackedChequeBatches(allCheques, DEFAULT_BATCH_DUE_WARNING_DAYS);

  const batchMetadataList: ChequeBatchMetadataItem[] = finalBatchIds.map(bId => {
    const batchSummary = batchSummaries.find(s => s.batchId === bId);
    const linkedTransactions = (state.transactions || []).filter(txn => {
      if (txn.batchId && txn.batchId.trim().toUpperCase() === bId) return true;
      if (txn.itemBatches) {
        return txn.itemBatches
          .split(',')
          .some(part => part.trim().toUpperCase() === bId);
      }
      return false;
    });

    const trkForBatch = new Set<string>();
    linkedTransactions.forEach(t => {
      if (t.trackingNumber && t.trackingNumber.trim()) {
        trkForBatch.add(t.trackingNumber.trim());
        trackingSet.add(t.trackingNumber.trim());
      }
      if (t.itemTrackingNumbers) {
        t.itemTrackingNumbers.split(',').forEach(part => {
          if (part.trim()) {
            trkForBatch.add(part.trim());
            trackingSet.add(part.trim());
          }
        });
      }
    });

    const relatedCheques = allCheques.filter(other => {
      if (other.id === cheque.id) return false;
      return (
        other.batchId?.toUpperCase() === bId ||
        Boolean(other.batchIds?.some(x => x.toUpperCase() === bId))
      );
    });

    const partyLower = (cheque.customerLedgerName || cheque.payerParty || '').toLowerCase();
    const relatedProject = (state.productionProjects || []).find(
      p =>
        p.projectName.toUpperCase().includes(bId) ||
        Boolean(p.notes && p.notes.toUpperCase().includes(bId)) ||
        (partyLower && p.targetPartyName.toLowerCase() === partyLower)
    );

    return {
      batchId: bId,
      batchSummary,
      linkedTransactions,
      relatedCheques,
      trackingNumbers: Array.from(trkForBatch),
      relatedProject
    };
  });

  // Also capture tracking numbers from direct-matched invoices even if batchId was empty
  invoiceReferences
    .filter(inv => inv.isDirectMatch && inv.trackingNumber)
    .forEach(inv => {
      if (inv.trackingNumber) trackingSet.add(inv.trackingNumber);
    });

  const batchDueAlert =
    cheque.batchDueAlert ||
    evaluateBatchDueWindow(cheque.chequeDate, cheque.status, DEFAULT_BATCH_DUE_WARNING_DAYS);

  const batchProfitability = computeBatchProfitability(
    state,
    cheque,
    allCheques,
    invoiceReferences,
    batchMetadataList,
    paymentsByTxnId,
    finalBatchIds
  );

  return {
    cheque,
    historyTimeline,
    sourceVouchers,
    invoiceReferences,
    batchIds: finalBatchIds,
    trackingNumbers: Array.from(trackingSet),
    batchDueAlert,
    batchMetadataList,
    batchProfitability
  };
}
