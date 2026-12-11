import { AppState, RecycleBinItem, RecycleBinItemType, Transaction } from '../types';

/**
 * Generate a unique ID for a recycle bin item
 */
export function createRecycleBinId(): string {
  return `bin_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
}

/**
 * Helper to wrap any deleted entity into a RecycleBinItem
 */
export function buildRecycleBinItem(params: {
  itemType: RecycleBinItemType;
  originalId: string;
  title: string;
  subtitle?: string;
  amount?: number;
  deletedBy?: string;
  parentEntityName?: string;
  payload: any;
}): RecycleBinItem {
  return {
    id: createRecycleBinId(),
    itemType: params.itemType,
    originalId: params.originalId,
    title: params.title,
    subtitle: params.subtitle,
    amount: params.amount,
    deletedAt: new Date().toISOString(),
    deletedBy: params.deletedBy || 'Admin',
    parentEntityName: params.parentEntityName,
    payload: JSON.parse(JSON.stringify(params.payload))
  };
}

/**
 * Priority map ensuring parent accounts/entities are restored before child ledger entries
 * during batch restores ("Restore All" / "Restore Selected").
 */
const RESTORE_PRIORITY: Record<RecycleBinItemType, number> = {
  factory: 1,
  customer: 1,
  custom_ledger: 1,
  painter: 1,
  supplier: 1,
  worker: 1,
  scrap_buyer: 1,
  product: 1,
  raw_stock: 1,
  investor: 1,
  transaction: 2,
  payment: 3,
  expense: 3,
  withdrawal: 3,
  inquiry: 3,
  product_return: 3,
  investment_record: 3,
  factory_ledger_entry: 4,
  custom_ledger_entry: 4,
  paint_entry: 4,
  raw_entry: 4,
  labour_entry: 4,
  scrap_entry: 4
};

/**
 * Sorts recycle bin items so parent accounts restore safely before child entries.
 */
export function sortRecycleBinParentFirst(items: RecycleBinItem[]): RecycleBinItem[] {
  return [...items].sort((a, b) => {
    const pA = RESTORE_PRIORITY[a.itemType] ?? 5;
    const pB = RESTORE_PRIORITY[b.itemType] ?? 5;
    if (pA !== pB) return pA - pB;
    return Date.parse(a.deletedAt || '') - Date.parse(b.deletedAt || '');
  });
}

/**
 * Restores an item from the recycle bin back into the active application state
 */
export function restoreItemFromBin(binItem: RecycleBinItem, state: AppState): AppState {
  const existingBin = state.recycleBin || [];
  // Guard against duplicate clicks or already-restored/purged items
  if (!existingBin.some(b => b.id === binItem.id)) {
    return state;
  }

  const currentBin = existingBin.filter(b => b.id !== binItem.id);
  const payload = binItem.payload;
  if (!payload) {
    return { ...state, recycleBin: currentBin };
  }

  switch (binItem.itemType) {
    case 'transaction': {
      // Restore the sales transaction
      const txn = payload.transaction || payload;
      if (!txn || !txn.id) {
        return { ...state, recycleBin: currentBin };
      }
      const alreadyExists = (state.transactions || []).some(t => t.id === txn.id);
      const updatedTxns = alreadyExists ? state.transactions : [txn, ...(state.transactions || [])];

      // Restore customer payment(s) if present (supports single or multi-payment payloads)
      let updatedPayments = [...(state.customerPayments || [])];
      const paymentsToRestore = [
        ...(Array.isArray(payload.customerPayments) ? payload.customerPayments : []),
        ...(payload.customerPayment ? [payload.customerPayment] : [])
      ];
      for (const pay of paymentsToRestore) {
        if (pay && pay.id && !updatedPayments.some(p => p.id === pay.id)) {
          updatedPayments = [pay, ...updatedPayments];
        }
      }

      // Restore customer ledger entries if removed
      let updatedCustomerLedgers = state.customerLedgers || [];
      if (Array.isArray(payload.customerLedgerEntries) && payload.customerLedgerEntries.length > 0 && txn.factory) {
        const hasLedger = updatedCustomerLedgers.some(cl => cl.name === txn.factory);
        if (hasLedger) {
          updatedCustomerLedgers = updatedCustomerLedgers.map(cl => {
            if (cl.name === txn.factory) {
              const existingIds = new Set((cl.entries || []).map(e => e.id));
              const toAdd = payload.customerLedgerEntries.filter((e: any) => e && !existingIds.has(e.id));
              return {
                ...cl,
                entries: [...(cl.entries || []), ...toAdd]
              };
            }
            return cl;
          });
        } else {
          updatedCustomerLedgers = [
            ...updatedCustomerLedgers,
            {
              name: txn.factory,
              entries: payload.customerLedgerEntries
            }
          ];
        }
      }

      return {
        ...state,
        recycleBin: currentBin,
        transactions: updatedTxns,
        customerPayments: updatedPayments,
        customerLedgers: updatedCustomerLedgers
      };
    }

    case 'payment': {
      const payment = payload;
      if (!payment || !payment.id) {
        return { ...state, recycleBin: currentBin };
      }
      const alreadyExists = (state.customerPayments || []).some(p => p.id === payment.id);
      return {
        ...state,
        recycleBin: currentBin,
        customerPayments: alreadyExists
          ? state.customerPayments
          : [payment, ...(state.customerPayments || [])]
      };
    }

    case 'product': {
      const prod = payload;
      const alreadyInProducts = (state.products || []).some(p => p.id === prod.id);
      const alreadyInItems = (state.items || []).some(p => p.id === prod.id);
      return {
        ...state,
        recycleBin: currentBin,
        products: alreadyInProducts ? state.products : [...(state.products || []), prod],
        items: alreadyInItems ? (state.items || []) : [...(state.items || []), prod]
      };
    }

    case 'raw_stock': {
      const stockItem = payload;
      if (!stockItem || !stockItem.name) {
        return { ...state, recycleBin: currentBin };
      }
      const normalizedName = String(stockItem.name).trim().toLowerCase();
      const alreadyExists = (state.rawStock || []).some(
        rs => (stockItem.id && rs.id === stockItem.id) || rs.name.trim().toLowerCase() === normalizedName
      );
      return {
        ...state,
        recycleBin: currentBin,
        rawStock: alreadyExists ? state.rawStock : [...(state.rawStock || []), stockItem]
      };
    }

    case 'customer':
    case 'factory': {
      const factory = payload.factory || (payload.location !== undefined || payload.contact !== undefined ? payload : { name: payload.name || binItem.originalId, location: '', contact: '' });
      const targetName = factory.name || binItem.originalId;
      const alreadyExists = (state.factories || []).some(f => f.name === targetName);

      const ledgerPayload = payload.customerLedger || (Array.isArray(payload.entries) ? { name: targetName, entries: payload.entries } : null);
      let updatedCustomerLedgers = state.customerLedgers || [];
      if (ledgerPayload) {
        const ledgerExists = updatedCustomerLedgers.some(cl => cl.name === targetName);
        if (!ledgerExists) {
          updatedCustomerLedgers = [...updatedCustomerLedgers, ledgerPayload];
        } else if (Array.isArray(ledgerPayload.entries) && ledgerPayload.entries.length > 0) {
          updatedCustomerLedgers = updatedCustomerLedgers.map(cl => {
            if (cl.name !== targetName) return cl;
            const existingIds = new Set((cl.entries || []).map(e => e.id));
            const missing = ledgerPayload.entries.filter((e: any) => e && !existingIds.has(e.id));
            return missing.length > 0 ? { ...cl, entries: [...(cl.entries || []), ...missing] } : cl;
          });
        }
      } else if (!updatedCustomerLedgers.some(cl => cl.name === targetName)) {
        updatedCustomerLedgers = [...updatedCustomerLedgers, { name: targetName, entries: [] }];
      }

      return {
        ...state,
        recycleBin: currentBin,
        factories: alreadyExists ? state.factories : [...(state.factories || []), factory],
        customerLedgers: updatedCustomerLedgers
      };
    }

    case 'factory_ledger_entry': {
      const entry = payload;
      const targetName = binItem.parentEntityName;
      if (!targetName) return { ...state, recycleBin: currentBin };

      const existingLedgers = state.customerLedgers || [];
      const hasTargetLedger = existingLedgers.some(cl => cl.name === targetName);
      const updatedCustomerLedgers = hasTargetLedger
        ? existingLedgers.map(cl => {
            if (cl.name === targetName && !(cl.entries || []).some(e => e.id === entry.id)) {
              return {
                ...cl,
                entries: [...(cl.entries || []), entry]
              };
            }
            return cl;
          })
        : [...existingLedgers, { name: targetName, entries: [entry] }];

      return {
        ...state,
        recycleBin: currentBin,
        customerLedgers: updatedCustomerLedgers
      };
    }

    case 'custom_ledger': {
      const ledger = payload;
      const alreadyExists = (state.customLedgersList || []).some(cl => cl.id === ledger.id);
      return {
        ...state,
        recycleBin: currentBin,
        customLedgersList: alreadyExists ? state.customLedgersList : [...(state.customLedgersList || []), ledger]
      };
    }

    case 'custom_ledger_entry': {
      const entry = payload;
      const ledgerRef = binItem.parentEntityName;
      return {
        ...state,
        recycleBin: currentBin,
        customLedgersList: (state.customLedgersList || []).map(cl => {
          if ((cl.id === ledgerRef || cl.name === ledgerRef) && !(cl.entries || []).some(e => e.id === entry.id)) {
            return {
              ...cl,
              entries: [...(cl.entries || []), entry]
            };
          }
          return cl;
        })
      };
    }

    case 'painter': {
      const painter = payload;
      const alreadyExists = (state.painters || []).some(p => p.name === painter.name);
      return {
        ...state,
        recycleBin: currentBin,
        painters: alreadyExists ? state.painters : [...(state.painters || []), painter]
      };
    }

    case 'paint_entry': {
      const entry = payload;
      const painterName = binItem.parentEntityName;
      const existingPainters = state.painters || [];
      const hasPainter = painterName ? existingPainters.some(p => p.name === painterName) : false;
      const updatedPainters = hasPainter
        ? existingPainters.map(p => {
            if (p.name === painterName && !(p.entries || []).some(e => e.id === entry.id)) {
              return {
                ...p,
                entries: [...(p.entries || []), entry]
              };
            }
            return p;
          })
        : painterName
        ? [...existingPainters, { name: painterName, entries: [entry] }]
        : existingPainters;

      return {
        ...state,
        recycleBin: currentBin,
        painters: updatedPainters
      };
    }

    case 'supplier': {
      const supplier = payload;
      const alreadyExists = (state.rawSuppliers || []).some(s => s.name === supplier.name);
      return {
        ...state,
        recycleBin: currentBin,
        rawSuppliers: alreadyExists ? state.rawSuppliers : [...(state.rawSuppliers || []), supplier]
      };
    }

    case 'raw_entry': {
      const entry = payload;
      const supplierName = binItem.parentEntityName;
      const existingSuppliers = state.rawSuppliers || [];
      const hasSupplier = supplierName ? existingSuppliers.some(s => s.name === supplierName) : false;
      const updatedSuppliers = hasSupplier
        ? existingSuppliers.map(s => {
            if (s.name === supplierName && !(s.entries || []).some(e => e.id === entry.id)) {
              return {
                ...s,
                entries: [...(s.entries || []), entry]
              };
            }
            return s;
          })
        : supplierName
        ? [...existingSuppliers, { name: supplierName, entries: [entry] }]
        : existingSuppliers;

      return {
        ...state,
        recycleBin: currentBin,
        rawSuppliers: updatedSuppliers
      };
    }

    case 'worker': {
      const worker = payload;
      const alreadyInWorkers = (state.workers || []).some(w => w.name === worker.name);
      const alreadyInLabour = (state.labourWorkers || []).some(w => w.name === worker.name);
      return {
        ...state,
        recycleBin: currentBin,
        workers: alreadyInWorkers ? state.workers : [...(state.workers || []), worker],
        labourWorkers: alreadyInLabour ? state.labourWorkers : [...(state.labourWorkers || []), worker]
      };
    }

    case 'labour_entry': {
      const entry = payload;
      const workerName = binItem.parentEntityName;
      return {
        ...state,
        recycleBin: currentBin,
        workers: (state.workers || []).map(w => {
          if (w.name === workerName && !(w.entries || []).some(e => e.id === entry.id)) {
            return {
              ...w,
              entries: [...(w.entries || []), entry]
            };
          }
          return w;
        }),
        labourWorkers: (state.labourWorkers || []).map(w => {
          if (w.name === workerName && !(w.entries || []).some(e => e.id === entry.id)) {
            return {
              ...w,
              entries: [...(w.entries || []), entry]
            };
          }
          return w;
        })
      };
    }

    case 'scrap_buyer': {
      const buyer = payload;
      const alreadyExists = (state.scrapBuyers || []).some(b => b.name === buyer.name);
      return {
        ...state,
        recycleBin: currentBin,
        scrapBuyers: alreadyExists ? state.scrapBuyers : [...(state.scrapBuyers || []), buyer]
      };
    }

    case 'scrap_entry': {
      const entry = payload;
      const buyerName = binItem.parentEntityName;
      const existingBuyers = state.scrapBuyers || [];
      const hasBuyer = buyerName ? existingBuyers.some(b => b.name === buyerName) : false;
      const updatedBuyers = hasBuyer
        ? existingBuyers.map(b => {
            if (b.name === buyerName && !(b.entries || []).some(e => e.id === entry.id)) {
              return {
                ...b,
                entries: [...(b.entries || []), entry]
              };
            }
            return b;
          })
        : buyerName
        ? [...existingBuyers, { name: buyerName, entries: [entry] }]
        : existingBuyers;

      return {
        ...state,
        recycleBin: currentBin,
        scrapBuyers: updatedBuyers
      };
    }

    case 'expense': {
      const expense = payload;
      const alreadyExists = (state.expenses || []).some(e => e.id === expense.id);
      return {
        ...state,
        recycleBin: currentBin,
        expenses: alreadyExists ? state.expenses : [expense, ...(state.expenses || [])]
      };
    }

    case 'withdrawal': {
      const withdrawal = payload;
      const alreadyExists = (state.withdrawals || []).some(w => w.id === withdrawal.id);
      return {
        ...state,
        recycleBin: currentBin,
        withdrawals: alreadyExists ? state.withdrawals : [withdrawal, ...(state.withdrawals || [])]
      };
    }

    case 'inquiry': {
      const inquiry = payload;
      const alreadyExists = (state.inquiries || []).some(i => i.id === inquiry.id);
      return {
        ...state,
        recycleBin: currentBin,
        inquiries: alreadyExists ? state.inquiries : [inquiry, ...(state.inquiries || [])]
      };
    }

    case 'product_return': {
      const ret = payload;
      const alreadyExists = (state.productReturns || []).some(r => r.id === ret.id);
      return {
        ...state,
        recycleBin: currentBin,
        productReturns: alreadyExists ? state.productReturns : [ret, ...(state.productReturns || [])]
      };
    }

    case 'investor': {
      const investor = payload.investor || payload;
      const linkedRecords = Array.isArray(payload.records) ? payload.records : [];
      const existingInvestors = state.investors || [];
      const alreadyExists = existingInvestors.some(i => i.id === investor.id);
      const existingInvestments = state.investments || [];
      const mergedInvestments = [...existingInvestments];
      for (const rec of linkedRecords) {
        if (rec && rec.id && !mergedInvestments.some(r => r.id === rec.id)) {
          mergedInvestments.unshift(rec);
        }
      }
      return {
        ...state,
        recycleBin: currentBin,
        investors: alreadyExists ? existingInvestors : [...existingInvestors, investor],
        investments: mergedInvestments
      };
    }

    case 'investment_record': {
      const record = payload;
      const existingInvestments = state.investments || [];
      const alreadyExists = existingInvestments.some(r => r.id === record.id);
      return {
        ...state,
        recycleBin: currentBin,
        investments: alreadyExists ? existingInvestments : [record, ...existingInvestments]
      };
    }

    default:
      return {
        ...state,
        recycleBin: currentBin
      };
  }
}

/**
 * Restores a set of recycle bin items safely in parent-first order.
 */
export function restoreMultipleFromBin(binItemIds: string[], state: AppState): { nextState: AppState; restoredItems: RecycleBinItem[] } {
  const idSet = new Set(binItemIds);
  const targets = sortRecycleBinParentFirst(
    (state.recycleBin || []).filter(item => idSet.has(item.id))
  );
  if (targets.length === 0) {
    return { nextState: state, restoredItems: [] };
  }

  let current = state;
  for (const item of targets) {
    current = restoreItemFromBin(item, current);
  }
  return { nextState: current, restoredItems: targets };
}

/**
 * Permanently deletes a single item from the recycle bin
 */
export function purgeItemFromBin(binItemId: string, state: AppState): AppState {
  return {
    ...state,
    recycleBin: (state.recycleBin || []).filter(b => b.id !== binItemId)
  };
}

/**
 * Permanently deletes multiple items from the recycle bin
 */
export function purgeMultipleFromBin(binItemIds: string[], state: AppState): AppState {
  const idSet = new Set(binItemIds);
  return {
    ...state,
    recycleBin: (state.recycleBin || []).filter(b => !idSet.has(b.id))
  };
}

/**
 * Empties all items from the recycle bin
 */
export function emptyRecycleBin(state: AppState): AppState {
  return {
    ...state,
    recycleBin: []
  };
}

/**
 * Computes age in whole days since an item was moved to the Recycle Bin.
 */
export function getRecycleBinAgeDays(deletedAtIso?: string): number {
  if (!deletedAtIso) return 0;
  const ts = Date.parse(deletedAtIso);
  if (isNaN(ts)) return 0;
  return Math.max(0, Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000)));
}

/**
 * Formats relative retention age in human-readable compact text.
 */
export function formatRecycleBinAge(deletedAtIso?: string, isUrdu = false): string {
  if (!deletedAtIso) return isUrdu ? 'ابھی' : 'Just now';
  const ts = Date.parse(deletedAtIso);
  if (isNaN(ts)) return isUrdu ? 'ابھی' : 'Just now';
  const diffMs = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return isUrdu ? 'ابھی' : 'Just now';
  if (mins < 60) return isUrdu ? `${mins} منٹ پہلے` : `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return isUrdu ? `${hours} گھنٹے پہلے` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return isUrdu ? `${days} دن پہلے` : `${days}d ago`;
  const months = Math.floor(days / 30);
  return isUrdu ? `${months} ماہ پہلے` : `${months}mo ago`;
}

/**
 * Parses a transaction date string (YYYY-MM-DD, ISO, or DD/MM/YYYY) into UTC/local ms.
 */
export function parseTransactionDateMs(dateStr?: string): number | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // Standard ISO date YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = Date.parse(`${trimmed}T00:00:00`);
    return isNaN(ms) ? null : ms;
  }

  // DD/MM/YYYY format fallback
  const slashMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (slashMatch) {
    const ms = Date.parse(`${slashMatch[3]}-${slashMatch[2]}-${slashMatch[1]}T00:00:00`);
    return isNaN(ms) ? null : ms;
  }

  const fallback = Date.parse(trimmed);
  return isNaN(fallback) ? null : fallback;
}

/**
 * Finds transactions older than `maxAgeDays` (default 365 days / 1 year).
 */
export function findExpiredTransactions(
  transactions: Transaction[] = [],
  maxAgeDays: number = 365
): Transaction[] {
  const cutoffMs = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  return (transactions || []).filter(txn => {
    const ts = parseTransactionDateMs(txn?.date);
    return ts !== null && ts < cutoffMs;
  });
}

/**
 * Moves transactions older than `maxAgeDays` (default 1 year) into the Recycle Bin cleanly
 * without altering active ledger balances, enabling 1-click restoration if needed.
 */
export function archiveExpiredTransactionsToRecycleBin(
  state: AppState,
  maxAgeDays: number = 365
): { nextState: AppState; movedCount: number; movedIds: string[] } {
  const expired = findExpiredTransactions(state.transactions || [], maxAgeDays);
  if (expired.length === 0) {
    return { nextState: state, movedCount: 0, movedIds: [] };
  }

  const expiredIdSet = new Set(expired.map(t => t.id));
  const existingBin = state.recycleBin || [];
  const existingTxnBinIds = new Set(
    existingBin.filter(b => b.itemType === 'transaction').map(b => b.originalId)
  );

  const newBinItems: RecycleBinItem[] = expired
    .filter(txn => !existingTxnBinIds.has(txn.id))
    .map(txn =>
      buildRecycleBinItem({
        itemType: 'transaction',
        originalId: txn.id,
        title: `Order #${txn.id || 'N/A'} - ${txn.factory || 'Walk-in'}`,
        subtitle: `Expired (>1yr · ${txn.date || 'N/A'}) • ${txn.itemCount || 0} items • PKR ${(txn.total || 0).toLocaleString()}`,
        amount: txn.total,
        deletedBy: 'Batch Expiration Cleanup (>1yr)',
        parentEntityName: txn.factory || undefined,
        payload: {
          transaction: txn
        }
      })
    );

  const nextState: AppState = {
    ...state,
    transactions: (state.transactions || []).filter(t => !expiredIdSet.has(t.id)),
    recycleBin: [...newBinItems, ...existingBin]
  };

  return {
    nextState,
    movedCount: expired.length,
    movedIds: expired.map(t => t.id)
  };
}

