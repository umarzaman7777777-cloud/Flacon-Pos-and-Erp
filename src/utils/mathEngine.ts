import {
  AppState,
  CustomerLedgerEntry,
  RawEntry,
  PaintEntry,
  LabourEntry,
  ScrapEntry,
  Worker,
  Transaction,
} from '../types';

/**
 * Calculates detailed summary and running balances for a Customer / Factory Ledger.
 */
export interface LedgerRowWithBalance<T> {
  entry: T;
  runningBalance: number;
}

export function computeCustomerLedgerDetails(entries: CustomerLedgerEntry[] = []) {
  let totalDebit = 0;
  let totalCredit = 0;
  let running = 0;

  const rowsWithBalance: LedgerRowWithBalance<CustomerLedgerEntry>[] = entries.map(entry => {
    const d = Number(entry.debit) || 0;
    const c = Number(entry.credit) || 0;
    totalDebit += d;
    totalCredit += c;
    running += d - c;
    return {
      entry,
      runningBalance: running
    };
  });

  const netBalance = totalDebit - totalCredit;
  const status: 'owed' | 'advance' | 'settled' =
    netBalance > 0 ? 'owed' : netBalance < 0 ? 'advance' : 'settled';

  return {
    rowsWithBalance,
    entriesWithBalance: rowsWithBalance.map(r => ({ ...r.entry, runningBalance: r.runningBalance })),
    totalDebit,
    totalCredit,
    totalDebits: totalDebit,
    totalCredits: totalCredit,
    netBalance,
    status
  };
}

/**
 * Calculates detailed summary and running balances for a Raw Material Supplier.
 * Credit = Material received from supplier (we owe them)
 * Debit = Payment made to supplier (reduces debt)
 */
export function computeSupplierLedgerDetails(entries: RawEntry[] = []) {
  let totalPurchased = 0; // credits
  let totalPaid = 0; // debits
  let running = 0;

  const rowsWithBalance: LedgerRowWithBalance<RawEntry>[] = entries.map(entry => {
    const d = Number(entry.debit) || 0;
    const c = Number(entry.credit) || 0;
    totalPaid += d;
    totalPurchased += c;
    running += c - d; // positive running balance means workshop owes supplier
    return {
      entry,
      runningBalance: running
    };
  });

  const netPayable = totalPurchased - totalPaid;

  return {
    rowsWithBalance,
    entriesWithBalance: rowsWithBalance.map(r => ({ ...r.entry, runningBalance: r.runningBalance })),
    totalPurchased,
    totalPaid,
    totalDebits: totalPaid,
    totalCredits: totalPurchased,
    netPayable,
    netBalance: netPayable
  };
}

/**
 * Calculates detailed summary and running balances for a Painter Ledger.
 * Credit = Painting work done by painter (we owe painter)
 * Debit = Payment / Advance given to painter
 */
export function computePainterLedgerDetails(entries: PaintEntry[] = []) {
  let totalWork = 0; // credits
  let totalPaid = 0; // debits
  let running = 0;

  const rowsWithBalance: LedgerRowWithBalance<PaintEntry>[] = entries.map(entry => {
    const d = Number(entry.debit) || 0;
    const c = Number(entry.credit) || 0;
    totalPaid += d;
    totalWork += c;
    running += c - d;
    return {
      entry,
      runningBalance: running
    };
  });

  const netPayable = totalWork - totalPaid;

  return {
    rowsWithBalance,
    entriesWithBalance: rowsWithBalance.map(r => ({ ...r.entry, runningBalance: r.runningBalance })),
    totalWork,
    totalPaid,
    totalDebits: totalPaid,
    totalCredits: totalWork,
    netPayable,
    netBalance: netPayable
  };
}

/**
 * Calculates detailed summary and running balances for a Labour Worker.
 * Credit = Earned from daily attendance or piece-rate units
 * Debit = Wage payment, advance, loan, or penalty deduction
 */
export function computeWorkerLedgerDetails(worker: Worker) {
  let totalEarned = 0;
  let totalPaid = 0;
  let running = 0;
  let totalItemWages = 0;
  let totalItemPieces = 0;
  let totalDailyWages = 0;
  let totalDailyShifts = 0;
  let presentDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let leaveDays = 0;

  const entries = worker.entries || [];
  const rowsWithBalance: LedgerRowWithBalance<LabourEntry>[] = entries.map(entry => {
    const c = Number(entry.credit) || 0;
    const d = Number(entry.debit) || 0;
    totalEarned += c;
    totalPaid += d;
    running += c - d; // positive means workshop owes worker; negative means worker took advance

    const isNonWorking =
      entry.status === 'absent' ||
      entry.status === 'leave' ||
      entry.workMode === 'non_working' ||
      entry.workMode === 'absent' ||
      entry.workMode === 'leave';

    if (entry.kind === 'attendance') {
      if (entry.status === 'present') presentDays += 1;
      else if (entry.status === 'half') halfDays += 1;
      else if (entry.status === 'absent') absentDays += 1;
      else if (entry.status === 'leave') leaveDays += 1;
    }

    if ((entry.kind === 'attendance' || c > 0) && !isNonWorking) {
      if (entry.workMode === 'product' || entry.itemName || entry.productName) {
        totalItemWages += c;
        totalItemPieces += Number(entry.units ?? entry.qty ?? 0);
      } else if (entry.workMode === 'work_type' || entry.workType || c > 0) {
        totalDailyWages += c;
        totalDailyShifts += Number(entry.shifts ?? entry.units ?? (entry.status === 'half' ? 0.5 : 1));
      }
    }

    return {
      entry,
      runningBalance: running
    };
  });

  const netPayable = totalEarned - totalPaid;
  const avgCostPerPiece = totalItemPieces > 0 ? totalItemWages / totalItemPieces : 0;
  const batchSet = new Set<string>();
  entries.forEach(entry => {
    if (entry.batchId && entry.batchId.trim()) {
      batchSet.add(entry.batchId.trim().toUpperCase());
    }
  });

  return {
    rowsWithBalance,
    entriesWithBalance: rowsWithBalance.map(r => ({ ...r.entry, runningBalance: r.runningBalance })),
    totalEarned,
    totalPaid,
    totalDebits: totalPaid,
    totalCredits: totalEarned,
    totalItemWages,
    totalItemPieces,
    avgCostPerPiece,
    batchIds: Array.from(batchSet),
    totalDailyWages,
    totalDailyShifts,
    presentDays,
    halfDays,
    absentDays,
    leaveDays,
    netPayable,
    netBalance: netPayable
  };
}

export interface BatchWorkerBreakdown {
  workerName: string;
  workType: string;
  rateType: Worker['rateType'];
  cost: number;
  pieceCost: number;
  dailyCost: number;
  units: number;
  shifts: number;
  entryCount: number;
  sharePct: number;
  costPerUnit: number;
}

export interface BatchOperationBreakdown {
  id: string;
  date: string;
  workerName: string;
  operation: string;
  mode: 'piece' | 'daily';
  units: number;
  shifts: number;
  cost: number;
}

export interface BatchLabourMetric {
  batchId: string;
  totalLaborCost: number;
  pieceLaborCost: number;
  dailyLaborCost: number;
  loggedUnits: number;
  loggedShifts: number;
  linkedOrderUnits: number;
  linkedOrderRevenue: number;
  effectiveUnits: number;
  unitSource: 'override' | 'logged' | 'order' | 'none';
  costPerUnit: number;
  pieceCostPerUnit: number;
  dailyCostPerUnit: number;
  laborShareOfRevenuePct: number;
  workerCount: number;
  entryCount: number;
  lastActivityDate: string;
  workersBreakdown: BatchWorkerBreakdown[];
  operationsBreakdown: BatchOperationBreakdown[];
}

export interface BatchLabourAnalyticsSummary {
  batches: BatchLabourMetric[];
  totalBatches: number;
  totalBatchLaborCost: number;
  totalBatchUnits: number;
  overallCostPerUnit: number;
  unbatchedLaborCost: number;
  unbatchedEntryCount: number;
}

export function computeBatchLabourMetrics(
  workers: Worker[],
  transactions: Transaction[] = [],
  batchUnitOverrides: Record<string, number> = {}
): BatchLabourAnalyticsSummary {
  type Accumulator = {
    batchId: string;
    totalLaborCost: number;
    pieceLaborCost: number;
    dailyLaborCost: number;
    loggedUnits: number;
    loggedShifts: number;
    entryCount: number;
    lastActivityDate: string;
    workerMap: Map<string, BatchWorkerBreakdown>;
    operations: BatchOperationBreakdown[];
  };

  const batchMap = new Map<string, Accumulator>();
  const orderUnitsMap = new Map<string, number>();
  const orderRevenueMap = new Map<string, number>();

  for (const tx of transactions) {
    if (!tx.batchId || !tx.batchId.trim()) continue;
    const key = tx.batchId.trim().toUpperCase();
    orderUnitsMap.set(key, (orderUnitsMap.get(key) || 0) + (Number(tx.itemCount) || 0));
    orderRevenueMap.set(key, (orderRevenueMap.get(key) || 0) + (Number(tx.total) || 0));
  }

  let unbatchedLaborCost = 0;
  let unbatchedEntryCount = 0;

  for (const w of workers) {
    for (const entry of w.entries || []) {
      const credit = Number(entry.credit) || 0;
      const isNonWorking =
        entry.status === 'absent' ||
        entry.status === 'leave' ||
        entry.workMode === 'non_working' ||
        entry.workMode === 'absent' ||
        entry.workMode === 'leave';

      if (isNonWorking) continue;
      if (entry.kind !== 'attendance' && credit <= 0) continue;

      const rawBatch = entry.batchId?.trim();
      if (!rawBatch) {
        if (credit > 0 || entry.kind === 'attendance') {
          unbatchedLaborCost += credit;
          unbatchedEntryCount += 1;
        }
        continue;
      }

      const batchKey = rawBatch.toUpperCase();
      let acc = batchMap.get(batchKey);
      if (!acc) {
        acc = {
          batchId: batchKey,
          totalLaborCost: 0,
          pieceLaborCost: 0,
          dailyLaborCost: 0,
          loggedUnits: 0,
          loggedShifts: 0,
          entryCount: 0,
          lastActivityDate: entry.date || '',
          workerMap: new Map(),
          operations: []
        };
        batchMap.set(batchKey, acc);
      }

      const isPiece = Boolean(entry.workMode === 'product' || entry.itemName || entry.productName);
      const entryUnits = isPiece
        ? Number(entry.outputUnits ?? entry.units ?? entry.qty ?? 0) || 0
        : Number(entry.outputUnits ?? 0) || 0;
      const entryShifts = isPiece
        ? 0
        : Number(entry.shifts ?? entry.units ?? (entry.status === 'half' ? 0.5 : 1)) || 0;

      acc.totalLaborCost += credit;
      if (isPiece) acc.pieceLaborCost += credit;
      else acc.dailyLaborCost += credit;
      acc.loggedUnits += entryUnits;
      acc.loggedShifts += entryShifts;
      acc.entryCount += 1;
      if (entry.date && (!acc.lastActivityDate || entry.date > acc.lastActivityDate)) {
        acc.lastActivityDate = entry.date;
      }

      let wb = acc.workerMap.get(w.name);
      if (!wb) {
        wb = {
          workerName: w.name,
          workType: w.workType || 'Workshop Labour',
          rateType: w.rateType,
          cost: 0,
          pieceCost: 0,
          dailyCost: 0,
          units: 0,
          shifts: 0,
          entryCount: 0,
          sharePct: 0,
          costPerUnit: 0
        };
        acc.workerMap.set(w.name, wb);
      }
      wb.cost += credit;
      if (isPiece) wb.pieceCost += credit;
      else wb.dailyCost += credit;
      wb.units += entryUnits;
      wb.shifts += entryShifts;
      wb.entryCount += 1;

      acc.operations.push({
        id: entry.id,
        date: entry.date,
        workerName: w.name,
        operation:
          entry.itemName ||
          entry.productName ||
          entry.itemComponents ||
          entry.workType ||
          entry.note ||
          (isPiece ? 'Piece Work' : 'Daily Shift'),
        mode: isPiece ? 'piece' : 'daily',
        units: entryUnits,
        shifts: entryShifts,
        cost: credit
      });
    }
  }

  const batches: BatchLabourMetric[] = [];
  let totalBatchLaborCost = 0;
  let totalBatchUnits = 0;

  batchMap.forEach(acc => {
    const linkedOrderUnits = orderUnitsMap.get(acc.batchId) || 0;
    const linkedOrderRevenue = orderRevenueMap.get(acc.batchId) || 0;
    const overrideUnits = Number(batchUnitOverrides[acc.batchId]) || 0;

    let effectiveUnits = 0;
    let unitSource: BatchLabourMetric['unitSource'] = 'none';
    if (overrideUnits > 0) {
      effectiveUnits = overrideUnits;
      unitSource = 'override';
    } else if (linkedOrderUnits > 0) {
      effectiveUnits = linkedOrderUnits;
      unitSource = 'order';
    } else if (acc.loggedUnits > 0) {
      effectiveUnits = acc.loggedUnits;
      unitSource = 'logged';
    }

    const costPerUnit = effectiveUnits > 0 ? acc.totalLaborCost / effectiveUnits : 0;
    const pieceCostPerUnit = effectiveUnits > 0 ? acc.pieceLaborCost / effectiveUnits : 0;
    const dailyCostPerUnit = effectiveUnits > 0 ? acc.dailyLaborCost / effectiveUnits : 0;
    const laborShareOfRevenuePct =
      linkedOrderRevenue > 0 ? (acc.totalLaborCost / linkedOrderRevenue) * 100 : 0;

    const workersBreakdown: BatchWorkerBreakdown[] = Array.from(acc.workerMap.values())
      .map(wb => ({
        ...wb,
        sharePct: acc.totalLaborCost > 0 ? (wb.cost / acc.totalLaborCost) * 100 : 0,
        costPerUnit: effectiveUnits > 0 ? wb.cost / effectiveUnits : 0
      }))
      .sort((a, b) => b.cost - a.cost);

    const operationsBreakdown = [...acc.operations].sort((a, b) => b.date.localeCompare(a.date));

    totalBatchLaborCost += acc.totalLaborCost;
    totalBatchUnits += effectiveUnits;

    batches.push({
      batchId: acc.batchId,
      totalLaborCost: acc.totalLaborCost,
      pieceLaborCost: acc.pieceLaborCost,
      dailyLaborCost: acc.dailyLaborCost,
      loggedUnits: acc.loggedUnits,
      loggedShifts: acc.loggedShifts,
      linkedOrderUnits,
      linkedOrderRevenue,
      effectiveUnits,
      unitSource,
      costPerUnit,
      pieceCostPerUnit,
      dailyCostPerUnit,
      laborShareOfRevenuePct,
      workerCount: workersBreakdown.length,
      entryCount: acc.entryCount,
      lastActivityDate: acc.lastActivityDate,
      workersBreakdown,
      operationsBreakdown
    });
  });

  batches.sort((a, b) => b.costPerUnit - a.costPerUnit || b.totalLaborCost - a.totalLaborCost);

  const overallCostPerUnit = totalBatchUnits > 0 ? totalBatchLaborCost / totalBatchUnits : 0;

  return {
    batches,
    totalBatches: batches.length,
    totalBatchLaborCost,
    totalBatchUnits,
    overallCostPerUnit,
    unbatchedLaborCost,
    unbatchedEntryCount
  };
}

/**
 * Calculates detailed summary and running balances for a Scrap Buyer.
 * Debit = Scrap taken by buyer (buyer owes us)
 * Credit = Payment received from buyer (cash/bank)
 */
export function computeScrapBuyerLedgerDetails(entries: ScrapEntry[] = []) {
  let totalSold = 0; // debits
  let totalReceived = 0; // credits
  let running = 0;

  const rowsWithBalance: LedgerRowWithBalance<ScrapEntry>[] = entries.map(entry => {
    const d = Number(entry.debit) || 0;
    const c = Number(entry.credit) || 0;
    totalSold += d;
    totalReceived += c;
    running += d - c;
    return {
      entry,
      runningBalance: running
    };
  });

  const netReceivable = totalSold - totalReceived;

  return {
    rowsWithBalance,
    entriesWithBalance: rowsWithBalance.map(r => ({ ...r.entry, runningBalance: r.runningBalance })),
    totalSold,
    totalReceived,
    totalDebits: totalSold,
    totalCredits: totalReceived,
    netReceivable,
    netBalance: netReceivable
  };
}

/**
 * Helper to match a date string against 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all'
 */
export function matchesPeriod(dateStr: string, period: string): boolean {
  if (!dateStr || period === 'all') return true;

  const now = new Date();
  let entryDate: Date;

  // Check if DD/MM/YYYY
  if (dateStr.includes('/')) {
    const parts = dateStr.split('/');
    if (parts.length === 3) {
      entryDate = new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
    } else {
      entryDate = new Date(dateStr);
    }
  } else {
    entryDate = new Date(dateStr);
  }

  if (isNaN(entryDate.getTime())) return true;

  if (period === 'daily') {
    return (
      entryDate.getDate() === now.getDate() &&
      entryDate.getMonth() === now.getMonth() &&
      entryDate.getFullYear() === now.getFullYear()
    );
  }

  if (period === 'weekly') {
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return entryDate >= sevenDaysAgo && entryDate <= now;
  }

  if (period === 'monthly') {
    return (
      entryDate.getMonth() === now.getMonth() &&
      entryDate.getFullYear() === now.getFullYear()
    );
  }

  if (period === 'yearly') {
    return entryDate.getFullYear() === now.getFullYear();
  }

  return true;
}

/**
 * Calculates complete live mathematical figures for the whole ERP:
 * - Live Cash in Hand (Tijori Register)
 * - Receivables
 * - Payables
 * - Finished Goods Inventory Value
 * - Raw Material Inventory Value
 * - Total Workshop Asset Valuation
 * - Filtered Sales & Orders
 * - Filtered Expenses & Costs
 * - Gross & Net Profits
 */
export function computeSystemFinancials(
  state: AppState,
  salesPeriod: string = 'monthly',
  summaryPeriod: string = 'monthly'
) {
  // 1. ALL-TIME CASH IN HAND (Exact physical cash register in workshop)
  let cashInflow = 0;
  let cashOutflow = 0;

  // Direct cash sales from transactions that were paid at POS
  state.transactions.forEach(t => {
    if (t.paid && (!t.method || t.method.toLowerCase().includes('cash'))) {
      cashInflow += t.total;
    }
  });

  // Recorded customer payments
  state.customerPayments.forEach(p => {
    if (!p.method || p.method.toLowerCase().includes('cash')) {
      cashInflow += p.amount;
    }
  });

  // Scrap sales cash received
  state.scrapBuyers.forEach(b => {
    b.entries.forEach(e => {
      if (e.credit && (!e.method || e.method.toLowerCase().includes('cash'))) {
        cashInflow += e.credit;
      }
    });
  });

  // Overhead expenses paid in cash
  state.expenses.forEach(e => {
    if (!e.method || e.method.toLowerCase().includes('cash')) {
      cashOutflow += e.amount;
    }
  });

  // Raw material supplier payments in cash
  state.rawSuppliers.forEach(s => {
    s.entries.forEach(e => {
      if (e.debit && (!e.method || e.method.toLowerCase().includes('cash'))) {
        cashOutflow += e.debit;
      }
    });
  });

  // Painter payments in cash
  state.painters.forEach(p => {
    p.entries.forEach(e => {
      if (e.debit && (!e.method || e.method.toLowerCase().includes('cash'))) {
        cashOutflow += e.debit;
      }
    });
  });

  // Labour wage payments in cash
  (state.workers || state.labourWorkers || []).forEach(w => {
    w.entries.forEach(e => {
      if (e.debit && (!e.method || e.method.toLowerCase().includes('cash'))) {
        cashOutflow += e.debit;
      }
    });
  });

  // Custom Job-Work ledger cash payments received
  (state.customLedgersList || []).forEach(cl => {
    cl.entries.forEach(e => {
      if (e.credit && (!e.desc?.toLowerCase().includes('bank') && !e.desc?.toLowerCase().includes('cheque'))) {
        cashInflow += e.credit;
      }
    });
  });

  // Withdrawals in cash
  state.withdrawals.forEach(w => {
    if (!w.isReversed && (!w.method || w.method.toLowerCase().includes('cash'))) {
      cashOutflow += w.amount;
    }
  });

  // Investor inflows & paybacks in cash
  const activeInvestments = (state.investments || []).filter(inv => !inv.isReversed);
  activeInvestments.forEach(inv => {
    const isCash = !inv.method || inv.method.toLowerCase().includes('cash');
    if (!isCash) return;
    if (inv.type === 'investment') {
      cashInflow += Number(inv.amount) || 0;
    } else {
      cashOutflow += Number(inv.amount) || 0;
    }
  });

  const cashInHand = cashInflow - cashOutflow;

  // 2. RECEIVABLES & PAYABLES
  const factoryReceivables = state.customerLedgers.reduce((acc, cl) => {
    const details = computeCustomerLedgerDetails(cl.entries);
    return details.netBalance > 0 ? acc + details.netBalance : acc;
  }, 0);

  const customLedgerReceivables = (state.customLedgersList || []).reduce((acc, cl) => {
    const debit = cl.entries.reduce((s, e) => s + (e.debit || 0), 0);
    const credit = cl.entries.reduce((s, e) => s + (e.credit || 0), 0);
    const bal = debit - credit;
    return bal > 0 ? acc + bal : acc;
  }, 0);

  const totalReceivables = factoryReceivables + customLedgerReceivables;

  const factoryAdvances = state.customerLedgers.reduce((acc, cl) => {
    const details = computeCustomerLedgerDetails(cl.entries);
    return details.netBalance < 0 ? acc + Math.abs(details.netBalance) : acc;
  }, 0);

  const customLedgerAdvances = (state.customLedgersList || []).reduce((acc, cl) => {
    const debit = cl.entries.reduce((s, e) => s + (e.debit || 0), 0);
    const credit = cl.entries.reduce((s, e) => s + (e.credit || 0), 0);
    const bal = debit - credit;
    return bal < 0 ? acc + Math.abs(bal) : acc;
  }, 0);

  const totalCustomerAdvances = factoryAdvances + customLedgerAdvances;

  const supplierPayables = state.rawSuppliers.reduce((acc, s) => {
    const details = computeSupplierLedgerDetails(s.entries);
    return details.netPayable > 0 ? acc + details.netPayable : acc;
  }, 0);

  const painterPayables = state.painters.reduce((acc, p) => {
    const details = computePainterLedgerDetails(p.entries);
    return details.netPayable > 0 ? acc + details.netPayable : acc;
  }, 0);

  const labourPayables = (state.workers || state.labourWorkers || []).reduce((acc, w) => {
    const details = computeWorkerLedgerDetails(w);
    return details.netPayable > 0 ? acc + details.netPayable : acc;
  }, 0);

  const totalPayables = supplierPayables + painterPayables + labourPayables + totalCustomerAdvances;

  // 3. INVENTORY & ASSET VALUATIONS
  const finishedGoodsValue = state.products.reduce((acc, p) => {
    return acc + (p.stock || 0) * (p.price || 0);
  }, 0);

  const rawStockValue = state.rawStock.reduce((acc, item) => {
    const w = item.weight !== undefined ? item.weight : (item.initialWeight || 0);
    const q = item.quantity !== undefined ? item.quantity : (item.items !== undefined ? item.items : (item.initialQuantity || item.initialItems || 0));
    // Average raw steel price 290 Rs/kg, fittings 15 Rs/pc
    const wVal = w * 290;
    const qVal = q * 15;
    return acc + wVal + qVal;
  }, 0);

  const totalAssetValuation = cashInHand + totalReceivables + finishedGoodsValue + rawStockValue - totalPayables;

  // 4. PERIOD-FILTERED SALES & ORDERS
  const filteredSalesTxns = state.transactions.filter(t => matchesPeriod(t.date, salesPeriod));
  const periodSalesTotal = filteredSalesTxns.reduce((s, t) => s + t.total, 0);
  const periodOrdersCount = filteredSalesTxns.length;
  const periodItemsSold = filteredSalesTxns.reduce((s, t) => s + (t.itemCount || 0), 0);
  const periodAvgSale = periodOrdersCount > 0 ? periodSalesTotal / periodOrdersCount : 0;

  // 5. PERIOD-FILTERED EXPENSES & COST OF GOODS
  const filteredExpenses = state.expenses.filter(e => matchesPeriod(e.date, summaryPeriod));
  const periodExpensesTotal = filteredExpenses.reduce((s, e) => s + e.amount, 0);

  const filteredMaterialPayments = state.rawSuppliers.reduce((acc, s) => {
    return (
      acc +
      s.entries
        .filter(e => matchesPeriod(e.date, summaryPeriod))
        .reduce((sum, e) => sum + (e.debit || 0), 0)
    );
  }, 0);

  const filteredLabourPayments = (state.workers || state.labourWorkers || []).reduce((acc, w) => {
    return (
      acc +
      w.entries
        .filter(e => matchesPeriod(e.date, summaryPeriod))
        .reduce((sum, e) => sum + (e.debit || 0), 0)
    );
  }, 0);

  const filteredPainterPayments = state.painters.reduce((acc, p) => {
    return (
      acc +
      p.entries
        .filter(e => matchesPeriod(e.date, summaryPeriod))
        .reduce((sum, e) => sum + (e.debit || 0), 0)
    );
  }, 0);

  const filteredWithdrawals = state.withdrawals.filter(w => !w.isReversed && matchesPeriod(w.date, summaryPeriod));
  const periodWithdrawalsTotal = filteredWithdrawals.reduce((s, w) => s + w.amount, 0);

  const filteredInvestments = activeInvestments.filter(inv => matchesPeriod(inv.date, summaryPeriod));
  const periodInvestmentIn = filteredInvestments
    .filter(inv => inv.type === 'investment')
    .reduce((s, inv) => s + (Number(inv.amount) || 0), 0);
  const periodPaybackOut = filteredInvestments
    .filter(inv => inv.type === 'payback' || inv.type === 'profit_payout')
    .reduce((s, inv) => s + (Number(inv.amount) || 0), 0);
  const periodInvestmentDeductions = filteredInvestments
    .filter(inv => inv.subtractFromProfit !== false)
    .reduce((s, inv) => s + (Number(inv.amount) || 0), 0);

  const summarySalesTxns = state.transactions.filter(t => matchesPeriod(t.date, summaryPeriod));
  const summarySalesTotal = summarySalesTxns.reduce((s, t) => s + t.total, 0);

  const periodGrossProfit =
    summarySalesTotal - (filteredMaterialPayments + filteredLabourPayments + filteredPainterPayments);
  const periodOperatingProfitBeforeInvestments =
    summarySalesTotal -
    periodExpensesTotal -
    (filteredMaterialPayments + filteredLabourPayments + filteredPainterPayments) -
    periodWithdrawalsTotal;
  const periodNetProfit =
    periodOperatingProfitBeforeInvestments - periodInvestmentDeductions;

  return {
    cashInHand,
    cashInflow,
    cashOutflow,
    totalReceivables,
    totalPayables,
    supplierPayables,
    painterPayables,
    labourPayables,
    finishedGoodsValue,
    rawStockValue,
    totalAssetValuation,
    // Sales module
    periodSalesTotal,
    periodOrdersCount,
    periodItemsSold,
    periodAvgSale,
    // Summary module
    summarySalesTotal,
    periodExpensesTotal,
    filteredMaterialPayments,
    filteredLabourPayments,
    filteredPainterPayments,
    periodWithdrawalsTotal,
    periodInvestmentIn,
    periodPaybackOut,
    periodInvestmentDeductions,
    periodOperatingProfitBeforeInvestments,
    periodGrossProfit,
    periodNetProfit
  };
}
