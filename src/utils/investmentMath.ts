import { DividendSchedule, InvestmentRecord, InvestorProfile } from '../types';

export type ProfitShareBasis = 'net_after_deductions' | 'operating_before_deductions';

export interface InvestorFinancialSummary {
  investor: InvestorProfile;
  totalInvested: number;
  capitalContributionPct: number;
  totalPrincipalPayback: number;
  totalProfitPayout: number;
  totalReturned: number;
  remainingPrincipalOwed: number;
  principalOverpaid: number;
  paybackProgressPct: number;
  subtractedOnInvestment: number;
  subtractedOnPayback: number;
  totalSubtractedFromProfit: number;
  agreedSharePct: number;
  effectiveSharePct: number;
  shareMode: 'agreed' | 'pro_rata' | 'unassigned';
  estimatedProfitShareEntitlement: number;
  remainingProfitShareOwed: number;
  profitShareOverpaid: number;
  profitPayoutProgressPct: number;
  totalRemainingClaim: number;
  roiPct: number;
  recordsCount: number;
  lastActivityDate: string | null;
  status: 'active_owed' | 'principal_settled' | 'profit_due' | 'settled' | 'no_capital';
}

export interface MonthlyInvestmentFlowPoint {
  monthKey: string;
  monthLabel: string;
  invested: number;
  principalPayback: number;
  profitPayout: number;
  profitDeducted: number;
}

export interface InvestorRunningLedgerRow {
  record: InvestmentRecord;
  runningInvested: number;
  runningPrincipalRepaid: number;
  runningPrincipalBalance: number;
  runningProfitPaid: number;
  runningProfitDeducted: number;
}

export interface PortfolioInvestmentSummary {
  investorSummaries: InvestorFinancialSummary[];
  totalInvestors: number;
  totalInvestedCapital: number;
  totalPrincipalPayback: number;
  totalProfitPayouts: number;
  totalPaidBackCombined: number;
  totalRemainingOwed: number;
  totalAgreedSharePct: number;
  ownerRetainedSharePct: number;
  isOverAllocated: boolean;
  totalProfitEntitledAllInvestors: number;
  totalRemainingProfitPayableAll: number;
  totalCombinedLiability: number;
  totalSubtractedUponInvestment: number;
  totalSubtractedUponPayback: number;
  totalSubtractedFromProfit: number;
  overallPaybackPct: number;
  profitDistributionPool: number;
  operatingProfitBeforeInvestments: number;
  netProfitAfterInvestments: number;
  ownerNetShareEstimate: number;
  monthlyFlows: MonthlyInvestmentFlowPoint[];
}

export function computeInvestorRunningPassbook(
  records: InvestmentRecord[],
  investorId: string
): InvestorRunningLedgerRow[] {
  const chronological = (records || [])
    .filter(r => r.investorId === investorId)
    .slice()
    .sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      return (a.time || '').localeCompare(b.time || '');
    });

  let runningInvested = 0;
  let runningPrincipalRepaid = 0;
  let runningProfitPaid = 0;
  let runningProfitDeducted = 0;

  return chronological.map(record => {
    if (!record.isReversed) {
      const amt = Number(record.amount) || 0;
      if (record.type === 'investment') {
        runningInvested += amt;
      } else if (record.type === 'payback') {
        runningPrincipalRepaid += amt;
      } else if (record.type === 'profit_payout') {
        runningProfitPaid += amt;
      }
      if (record.subtractFromProfit !== false) {
        runningProfitDeducted += amt;
      }
    }

    return {
      record,
      runningInvested,
      runningPrincipalRepaid,
      runningPrincipalBalance: Math.max(0, runningInvested - runningPrincipalRepaid),
      runningProfitPaid,
      runningProfitDeducted
    };
  });
}

export function computeInvestmentPortfolioSummary(params: {
  investors: InvestorProfile[];
  investments: InvestmentRecord[];
  operatingProfitBeforeInvestments: number;
  profitShareBasis?: ProfitShareBasis;
}): PortfolioInvestmentSummary {
  const {
    investors,
    investments,
    operatingProfitBeforeInvestments,
    profitShareBasis = 'net_after_deductions'
  } = params;

  const activeRecords = (investments || []).filter(r => !r.isReversed);

  const recordsByInvestorId = new Map<string, InvestmentRecord[]>();
  const orphanInvestors: InvestorProfile[] = [];
  const knownIds = new Set(investors.map(i => i.id));

  for (const rec of activeRecords) {
    const key = rec.investorId || rec.investorName;
    if (!recordsByInvestorId.has(key)) {
      recordsByInvestorId.set(key, []);
    }
    recordsByInvestorId.get(key)!.push(rec);

    if (rec.investorId && !knownIds.has(rec.investorId)) {
      knownIds.add(rec.investorId);
      orphanInvestors.push({
        id: rec.investorId,
        name: rec.investorName || 'Former Investor',
        createdAt: rec.date || ''
      });
    }
  }

  const allProfiles = [...investors, ...orphanInvestors];

  // First pass: calculate total invested & total deductions across all investors
  let totalInvestedPool = 0;
  let totalSubtractedFromProfitPool = 0;
  for (const rec of activeRecords) {
    const amt = Number(rec.amount) || 0;
    if (rec.type === 'investment') {
      totalInvestedPool += amt;
    }
    if (rec.subtractFromProfit !== false) {
      totalSubtractedFromProfitPool += amt;
    }
  }

  const netProfitAfterInvestments = operatingProfitBeforeInvestments - totalSubtractedFromProfitPool;
  const profitDistributionPool =
    profitShareBasis === 'operating_before_deductions'
      ? Math.max(0, operatingProfitBeforeInvestments)
      : Math.max(0, netProfitAfterInvestments);

  const investorSummaries: InvestorFinancialSummary[] = allProfiles.map(investor => {
    const recs = recordsByInvestorId.get(investor.id) || [];

    const totalInvested = recs
      .filter(r => r.type === 'investment')
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    const totalPrincipalPayback = recs
      .filter(r => r.type === 'payback')
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    const totalProfitPayout = recs
      .filter(r => r.type === 'profit_payout')
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    const totalReturned = totalPrincipalPayback + totalProfitPayout;
    const remainingPrincipalOwed = Math.max(0, totalInvested - totalPrincipalPayback);
    const principalOverpaid = Math.max(0, totalPrincipalPayback - totalInvested);

    const paybackProgressPct =
      totalInvested > 0
        ? Math.min(100, Math.round((totalPrincipalPayback / totalInvested) * 1000) / 10)
        : totalPrincipalPayback > 0
        ? 100
        : 0;

    const capitalContributionPct =
      totalInvestedPool > 0
        ? Math.round((totalInvested / totalInvestedPool) * 1000) / 10
        : 0;

    const subtractedOnInvestment = recs
      .filter(r => r.type === 'investment' && r.subtractFromProfit !== false)
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    const subtractedOnPayback = recs
      .filter(
        r => (r.type === 'payback' || r.type === 'profit_payout') && r.subtractFromProfit !== false
      )
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

    const totalSubtractedFromProfit = subtractedOnInvestment + subtractedOnPayback;

    const agreedSharePct = Math.max(0, Math.min(100, Number(investor.profitSharePct) || 0));
    const shareMode: InvestorFinancialSummary['shareMode'] =
      agreedSharePct > 0 ? 'agreed' : totalInvested > 0 ? 'pro_rata' : 'unassigned';
    const effectiveSharePct = agreedSharePct > 0 ? agreedSharePct : capitalContributionPct;

    const estimatedProfitShareEntitlement =
      effectiveSharePct > 0 && profitDistributionPool > 0
        ? Math.round((profitDistributionPool * effectiveSharePct) / 100)
        : 0;

    const remainingProfitShareOwed = Math.max(0, estimatedProfitShareEntitlement - totalProfitPayout);
    const profitShareOverpaid = Math.max(0, totalProfitPayout - estimatedProfitShareEntitlement);

    const profitPayoutProgressPct =
      estimatedProfitShareEntitlement > 0
        ? Math.min(100, Math.round((totalProfitPayout / estimatedProfitShareEntitlement) * 1000) / 10)
        : totalProfitPayout > 0
        ? 100
        : 0;

    const totalRemainingClaim = remainingPrincipalOwed + remainingProfitShareOwed;
    const roiPct =
      totalInvested > 0 ? Math.round((totalProfitPayout / totalInvested) * 1000) / 10 : 0;

    const sortedDates = recs
      .map(r => r.date)
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a));

    let status: InvestorFinancialSummary['status'] = 'no_capital';
    if (totalInvested === 0 && totalReturned === 0) {
      status = 'no_capital';
    } else if (remainingPrincipalOwed > 0) {
      status = 'active_owed';
    } else if (remainingProfitShareOwed > 0) {
      status = 'profit_due';
    } else if (totalInvested > 0 && totalProfitPayout > 0) {
      status = 'settled';
    } else {
      status = 'principal_settled';
    }

    return {
      investor,
      totalInvested,
      capitalContributionPct,
      totalPrincipalPayback,
      totalProfitPayout,
      totalReturned,
      remainingPrincipalOwed,
      principalOverpaid,
      paybackProgressPct,
      subtractedOnInvestment,
      subtractedOnPayback,
      totalSubtractedFromProfit,
      agreedSharePct,
      effectiveSharePct,
      shareMode,
      estimatedProfitShareEntitlement,
      remainingProfitShareOwed,
      profitShareOverpaid,
      profitPayoutProgressPct,
      totalRemainingClaim,
      roiPct,
      recordsCount: recs.length,
      lastActivityDate: sortedDates[0] || null,
      status
    };
  });

  const totalInvestedCapital = investorSummaries.reduce((s, i) => s + i.totalInvested, 0);
  const totalPrincipalPayback = investorSummaries.reduce((s, i) => s + i.totalPrincipalPayback, 0);
  const totalProfitPayouts = investorSummaries.reduce((s, i) => s + i.totalProfitPayout, 0);
  const totalPaidBackCombined = totalPrincipalPayback + totalProfitPayouts;
  const totalRemainingOwed = investorSummaries.reduce((s, i) => s + i.remainingPrincipalOwed, 0);

  const totalAgreedSharePct =
    Math.round(investorSummaries.reduce((s, i) => s + i.agreedSharePct, 0) * 10) / 10;
  const isOverAllocated = totalAgreedSharePct > 100;
  const ownerRetainedSharePct = Math.max(0, Math.round((100 - totalAgreedSharePct) * 10) / 10);

  const totalProfitEntitledAllInvestors = investorSummaries.reduce(
    (s, i) => s + i.estimatedProfitShareEntitlement,
    0
  );
  const totalRemainingProfitPayableAll = investorSummaries.reduce(
    (s, i) => s + i.remainingProfitShareOwed,
    0
  );
  const totalCombinedLiability = totalRemainingOwed + totalRemainingProfitPayableAll;

  const totalSubtractedUponInvestment = investorSummaries.reduce(
    (s, i) => s + i.subtractedOnInvestment,
    0
  );
  const totalSubtractedUponPayback = investorSummaries.reduce(
    (s, i) => s + i.subtractedOnPayback,
    0
  );
  const totalSubtractedFromProfit = totalSubtractedUponInvestment + totalSubtractedUponPayback;

  const overallPaybackPct =
    totalInvestedCapital > 0
      ? Math.min(100, Math.round((totalPrincipalPayback / totalInvestedCapital) * 1000) / 10)
      : 0;

  const ownerNetShareEstimate = Math.max(
    0,
    profitDistributionPool - totalProfitEntitledAllInvestors
  );

  // Build Monthly Cashflow Series across all active investment entries
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthMap = new Map<string, MonthlyInvestmentFlowPoint>();
  for (const rec of activeRecords) {
    const rawDate = (rec.date || '').trim();
    const ymMatch = rawDate.match(/^(\d{4})-(\d{2})/);
    const monthKey = ymMatch ? `${ymMatch[1]}-${ymMatch[2]}` : 'Other';
    let monthLabel = 'Undated';
    if (ymMatch) {
      const mIdx = Math.max(0, Math.min(11, parseInt(ymMatch[2], 10) - 1));
      monthLabel = `${monthNames[mIdx]} '${ymMatch[1].slice(2)}`;
    }
    if (!monthMap.has(monthKey)) {
      monthMap.set(monthKey, {
        monthKey,
        monthLabel,
        invested: 0,
        principalPayback: 0,
        profitPayout: 0,
        profitDeducted: 0
      });
    }
    const bucket = monthMap.get(monthKey)!;
    const amt = Number(rec.amount) || 0;
    if (rec.type === 'investment') bucket.invested += amt;
    else if (rec.type === 'payback') bucket.principalPayback += amt;
    else if (rec.type === 'profit_payout') bucket.profitPayout += amt;
    if (rec.subtractFromProfit !== false) bucket.profitDeducted += amt;
  }

  const monthlyFlows = Array.from(monthMap.values()).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );

  return {
    investorSummaries,
    totalInvestors: investorSummaries.length,
    totalInvestedCapital,
    totalPrincipalPayback,
    totalProfitPayouts,
    totalPaidBackCombined,
    totalRemainingOwed,
    totalAgreedSharePct,
    ownerRetainedSharePct,
    isOverAllocated,
    totalProfitEntitledAllInvestors,
    totalRemainingProfitPayableAll,
    totalCombinedLiability,
    totalSubtractedUponInvestment,
    totalSubtractedUponPayback,
    totalSubtractedFromProfit,
    overallPaybackPct,
    profitDistributionPool,
    operatingProfitBeforeInvestments,
    netProfitAfterInvestments,
    ownerNetShareEstimate,
    monthlyFlows
  };
}

export interface InvestorTimelineSeriesPoint {
  timeKey: string;
  timeLabel: string;
  totalCapital: number;
  totalPayout: number;
  totalPrincipalPayback: number;
  totalProfitPayout: number;
  periodCapital: number;
  periodPayout: number;
  periodPrincipalPayback: number;
  periodProfitPayout: number;
  [dynamicKey: string]: string | number;
}

export interface InvestorTimelineResult {
  points: InvestorTimelineSeriesPoint[];
  granularityUsed: 'daily' | 'monthly';
}

export function computeInvestorCumulativeTimeline(params: {
  investors: InvestorProfile[];
  investments: InvestmentRecord[];
  selectedInvestorId?: string;
  granularity?: 'auto' | 'daily' | 'monthly';
}): InvestorTimelineResult {
  const {
    investors,
    investments,
    selectedInvestorId = 'all',
    granularity = 'auto'
  } = params;

  const activeRecords = (investments || []).filter(r => {
    if (r.isReversed) return false;
    if (selectedInvestorId !== 'all' && r.investorId !== selectedInvestorId) return false;
    return true;
  });

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const uniqueDays = new Set(
    activeRecords.map(r => (r.date || '').trim()).filter(Boolean)
  );
  const granularityUsed: 'daily' | 'monthly' =
    granularity === 'daily'
      ? 'daily'
      : granularity === 'monthly'
      ? 'monthly'
      : uniqueDays.size <= 18
      ? 'daily'
      : 'monthly';

  const formatBucket = (rawDate: string): { key: string; label: string } => {
    const clean = (rawDate || '').trim();
    if (granularityUsed === 'daily') {
      const ymd = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (ymd) {
        const mIdx = Math.max(0, Math.min(11, parseInt(ymd[2], 10) - 1));
        return {
          key: `${ymd[1]}-${ymd[2]}-${ymd[3]}`,
          label: `${ymd[3]} ${monthNames[mIdx]}`
        };
      }
      return { key: clean || 'Other', label: clean || 'Undated' };
    }
    const ym = clean.match(/^(\d{4})-(\d{2})/);
    if (ym) {
      const mIdx = Math.max(0, Math.min(11, parseInt(ym[2], 10) - 1));
      return {
        key: `${ym[1]}-${ym[2]}`,
        label: `${monthNames[mIdx]} '${ym[1].slice(2)}`
      };
    }
    return { key: 'Other', label: 'Undated' };
  };

  // Track which investors appear
  const knownIds = new Set(investors.map(i => i.id));
  const trackedIds = new Set<string>();
  investors.forEach(i => {
    if (selectedInvestorId === 'all' || i.id === selectedInvestorId) {
      trackedIds.add(i.id);
    }
  });
  activeRecords.forEach(r => {
    const id = r.investorId || r.investorName;
    if (id && (selectedInvestorId === 'all' || id === selectedInvestorId)) {
      trackedIds.add(id);
    }
  });

  // Aggregate per-bucket deltas first
  interface BucketDelta {
    key: string;
    label: string;
    periodCapital: number;
    periodPrincipalPayback: number;
    periodProfitPayout: number;
    byInvestorCapital: Map<string, number>;
    byInvestorPayout: Map<string, number>;
  }

  const bucketMap = new Map<string, BucketDelta>();
  for (const rec of activeRecords) {
    const { key, label } = formatBucket(rec.date || '');
    if (!bucketMap.has(key)) {
      bucketMap.set(key, {
        key,
        label,
        periodCapital: 0,
        periodPrincipalPayback: 0,
        periodProfitPayout: 0,
        byInvestorCapital: new Map(),
        byInvestorPayout: new Map()
      });
    }
    const bucket = bucketMap.get(key)!;
    const invId = rec.investorId || rec.investorName;
    const amt = Number(rec.amount) || 0;

    if (rec.type === 'investment') {
      bucket.periodCapital += amt;
      bucket.byInvestorCapital.set(invId, (bucket.byInvestorCapital.get(invId) || 0) + amt);
    } else if (rec.type === 'payback' || rec.type === 'profit_payout') {
      if (rec.type === 'payback') bucket.periodPrincipalPayback += amt;
      else bucket.periodProfitPayout += amt;
      bucket.byInvestorPayout.set(invId, (bucket.byInvestorPayout.get(invId) || 0) + amt);
    }
  }

  const sortedBuckets = Array.from(bucketMap.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );

  // If only 1 bucket exists, prepend a zero origin point so area/line series visibly rise from baseline
  const runningByInvestorCapital = new Map<string, number>();
  const runningByInvestorPayout = new Map<string, number>();
  trackedIds.forEach(id => {
    runningByInvestorCapital.set(id, 0);
    runningByInvestorPayout.set(id, 0);
  });

  let runningTotalCapital = 0;
  let runningTotalPrincipal = 0;
  let runningTotalProfit = 0;

  const points: InvestorTimelineSeriesPoint[] = [];

  if (sortedBuckets.length === 1) {
    const originPoint: InvestorTimelineSeriesPoint = {
      timeKey: 'origin',
      timeLabel: 'Start',
      totalCapital: 0,
      totalPayout: 0,
      totalPrincipalPayback: 0,
      totalProfitPayout: 0,
      periodCapital: 0,
      periodPayout: 0,
      periodPrincipalPayback: 0,
      periodProfitPayout: 0
    };
    trackedIds.forEach(id => {
      originPoint[`cap_${id}`] = 0;
      originPoint[`pay_${id}`] = 0;
      originPoint[`pCap_${id}`] = 0;
      originPoint[`pPay_${id}`] = 0;
    });
    points.push(originPoint);
  }

  for (const b of sortedBuckets) {
    runningTotalCapital += b.periodCapital;
    runningTotalPrincipal += b.periodPrincipalPayback;
    runningTotalProfit += b.periodProfitPayout;
    const periodPayout = b.periodPrincipalPayback + b.periodProfitPayout;

    const point: InvestorTimelineSeriesPoint = {
      timeKey: b.key,
      timeLabel: b.label,
      totalCapital: runningTotalCapital,
      totalPayout: runningTotalPrincipal + runningTotalProfit,
      totalPrincipalPayback: runningTotalPrincipal,
      totalProfitPayout: runningTotalProfit,
      periodCapital: b.periodCapital,
      periodPayout,
      periodPrincipalPayback: b.periodPrincipalPayback,
      periodProfitPayout: b.periodProfitPayout
    };

    trackedIds.forEach(id => {
      const pCap = b.byInvestorCapital.get(id) || 0;
      const pPay = b.byInvestorPayout.get(id) || 0;
      const nextCap = (runningByInvestorCapital.get(id) || 0) + pCap;
      const nextPay = (runningByInvestorPayout.get(id) || 0) + pPay;
      runningByInvestorCapital.set(id, nextCap);
      runningByInvestorPayout.set(id, nextPay);
      point[`cap_${id}`] = nextCap;
      point[`pay_${id}`] = nextPay;
      point[`pCap_${id}`] = pCap;
      point[`pPay_${id}`] = pPay;
    });

    // Keep reference to avoid unused var warning if any
    void knownIds;
    points.push(point);
  }

  return { points, granularityUsed };
}

export interface CapitalProfitSplitRow {
  investorId: string;
  investorName: string;
  photoUrl?: string;
  capitalContributed: number;
  capitalWeightPct: number;
  effectiveShareOfProfitPct: number;
  calculatedProfitShare: number;
  alreadyPaidProfit: number;
  netPayableAfterPaid: number;
  agreedSharePct: number;
  agreedAmountAtSamePool: number;
  varianceVsAgreedAmount: number;
  included: boolean;
}

export interface CapitalProfitSplitResult {
  distributableProfit: number;
  ownerRetainedPct: number;
  ownerRetainedAmount: number;
  investorPoolPct: number;
  investorPoolAmount: number;
  includedCapitalTotal: number;
  includedCount: number;
  rows: CapitalProfitSplitRow[];
  totalAllocatedToInvestors: number;
  totalAlreadyPaidProfit: number;
  totalNetPayableAfterPaid: number;
}

export function computeCapitalProfitSplit(params: {
  investorSummaries: InvestorFinancialSummary[];
  distributableProfit: number;
  ownerRetainedPct?: number;
  includedInvestorIds?: string[];
}): CapitalProfitSplitResult {
  const {
    investorSummaries,
    distributableProfit,
    ownerRetainedPct = 0,
    includedInvestorIds
  } = params;

  const cleanPool = Math.max(0, Number(distributableProfit) || 0);
  const clampedOwnerPct = Math.max(0, Math.min(100, Number(ownerRetainedPct) || 0));
  const investorPoolPct = Math.round((100 - clampedOwnerPct) * 10) / 10;

  const ownerRetainedAmount = Math.round((cleanPool * clampedOwnerPct) / 100);
  const investorPoolAmount = Math.max(0, Math.round(cleanPool) - ownerRetainedAmount);

  const includedSet = includedInvestorIds ? new Set(includedInvestorIds) : null;

  const includedCapitalTotal = investorSummaries.reduce((sum, s) => {
    const isInc = includedSet ? includedSet.has(s.investor.id) : true;
    return isInc ? sum + (Number(s.totalInvested) || 0) : sum;
  }, 0);

  // Compute exact floating shares for largest-remainder rounding so sum === investorPoolAmount
  const preRows = investorSummaries.map(s => {
    const isInc = includedSet ? includedSet.has(s.investor.id) : true;
    const cap = Number(s.totalInvested) || 0;
    const weightRatio = isInc && includedCapitalTotal > 0 ? cap / includedCapitalTotal : 0;
    const capitalWeightPct = Math.round(weightRatio * 10000) / 100;
    const effectiveShareOfProfitPct = Math.round(weightRatio * investorPoolPct * 100) / 100;
    const exactAmount = weightRatio * investorPoolAmount;
    const flooredAmount = Math.floor(exactAmount);
    const remainder = exactAmount - flooredAmount;

    return {
      summary: s,
      included: isInc,
      cap,
      weightRatio,
      capitalWeightPct,
      effectiveShareOfProfitPct,
      flooredAmount,
      remainder
    };
  });

  // Distribute leftover rounded rupees fairly to highest remainders among included contributors
  const flooredSum = preRows.reduce((sum, r) => sum + r.flooredAmount, 0);
  let leftoverRupees = Math.max(0, investorPoolAmount - flooredSum);

  const allocationByIndex = preRows.map(r => r.flooredAmount);
  if (leftoverRupees > 0 && includedCapitalTotal > 0) {
    const sortedIndices = preRows
      .map((r, idx) => ({ idx, rem: r.remainder, eligible: r.included && r.cap > 0 }))
      .filter(item => item.eligible)
      .sort((a, b) => b.rem - a.rem);

    for (let i = 0; i < sortedIndices.length && leftoverRupees > 0; i++) {
      allocationByIndex[sortedIndices[i].idx] += 1;
      leftoverRupees -= 1;
    }
  }

  const rows: CapitalProfitSplitRow[] = preRows.map((item, idx) => {
    const s = item.summary;
    const calculatedProfitShare = allocationByIndex[idx];
    const alreadyPaidProfit = Number(s.totalProfitPayout) || 0;
    const netPayableAfterPaid = Math.max(0, calculatedProfitShare - alreadyPaidProfit);
    const agreedSharePct = Number(s.agreedSharePct) || 0;
    const agreedAmountAtSamePool =
      agreedSharePct > 0 ? Math.round((cleanPool * agreedSharePct) / 100) : 0;
    const varianceVsAgreedAmount =
      agreedSharePct > 0 ? calculatedProfitShare - agreedAmountAtSamePool : 0;

    return {
      investorId: s.investor.id,
      investorName: s.investor.name,
      photoUrl: s.investor.photoUrl,
      capitalContributed: item.cap,
      capitalWeightPct: item.capitalWeightPct,
      effectiveShareOfProfitPct: item.effectiveShareOfProfitPct,
      calculatedProfitShare,
      alreadyPaidProfit,
      netPayableAfterPaid,
      agreedSharePct,
      agreedAmountAtSamePool,
      varianceVsAgreedAmount,
      included: item.included
    };
  });

  const includedCount = rows.filter(r => r.included).length;
  const totalAllocatedToInvestors = rows.reduce((sum, r) => sum + r.calculatedProfitShare, 0);
  const totalAlreadyPaidProfit = rows.reduce(
    (sum, r) => sum + (r.included ? r.alreadyPaidProfit : 0),
    0
  );
  const totalNetPayableAfterPaid = rows.reduce((sum, r) => sum + r.netPayableAfterPaid, 0);

  return {
    distributableProfit: Math.round(cleanPool),
    ownerRetainedPct: clampedOwnerPct,
    ownerRetainedAmount,
    investorPoolPct,
    investorPoolAmount,
    includedCapitalTotal,
    includedCount,
    rows,
    totalAllocatedToInvestors,
    totalAlreadyPaidProfit,
    totalNetPayableAfterPaid
  };
}

export interface MonthlyScheduleStatus {
  currentMonthKey: string;
  currentDay: number;
  effectiveDayThisMonth: number;
  scheduledDateThisMonth: string;
  hasRunThisMonth: boolean;
  isDueNow: boolean;
  nextRunDateISO: string;
  daysUntilNext: number;
}

function daysInMonth(year: number, month1To12: number): number {
  return new Date(year, month1To12, 0).getDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getMonthlyScheduleStatus(
  schedule: DividendSchedule,
  referenceDate: Date = new Date()
): MonthlyScheduleStatus {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth() + 1;
  const currentDay = referenceDate.getDate();
  const currentMonthKey = `${year}-${pad2(month)}`;

  const requestedDay = Math.max(1, Math.min(31, Math.round(schedule.dayOfMonth || 1)));
  const maxDaysThisMonth = daysInMonth(year, month);
  const effectiveDayThisMonth = Math.min(requestedDay, maxDaysThisMonth);
  const scheduledDateThisMonth = `${year}-${pad2(month)}-${pad2(effectiveDayThisMonth)}`;

  const hasRunThisMonth = schedule.lastExecutedMonth === currentMonthKey;
  const pastStartMonth = !schedule.startMonth || currentMonthKey >= schedule.startMonth;
  const isDueNow = Boolean(
    schedule.isActive &&
      pastStartMonth &&
      !hasRunThisMonth &&
      currentDay >= effectiveDayThisMonth
  );

  let nextYear = year;
  let nextMonth = month;
  if (hasRunThisMonth || currentDay > effectiveDayThisMonth) {
    nextMonth += 1;
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
  }
  if (schedule.startMonth && `${nextYear}-${pad2(nextMonth)}` < schedule.startMonth) {
    const [sy, sm] = schedule.startMonth.split('-').map(Number);
    if (sy && sm) {
      nextYear = sy;
      nextMonth = sm;
    }
  }

  const nextEffectiveDay = Math.min(requestedDay, daysInMonth(nextYear, nextMonth));
  const nextRunDateISO = `${nextYear}-${pad2(nextMonth)}-${pad2(nextEffectiveDay)}`;

  const todayMidnight = new Date(year, month - 1, currentDay).getTime();
  const nextMidnight = new Date(nextYear, nextMonth - 1, nextEffectiveDay).getTime();
  const daysUntilNext = Math.round((nextMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

  return {
    currentMonthKey,
    currentDay,
    effectiveDayThisMonth,
    scheduledDateThisMonth,
    hasRunThisMonth,
    isDueNow,
    nextRunDateISO,
    daysUntilNext
  };
}

export interface DividendProjectedRow {
  investorId: string;
  investorName: string;
  sharePct: number;
  payoutAmount: number;
}

export interface DividendDistributionPreview {
  poolAmount: number;
  ownerRetainedPct: number;
  ownerRetainedAmount: number;
  investorPoolAmount: number;
  rows: DividendProjectedRow[];
  totalAllocated: number;
}

export function computeDividendScheduleDistribution(params: {
  schedule: DividendSchedule;
  investorSummaries: InvestorFinancialSummary[];
  monthlyNetProfit: number;
  operatingProfitBeforeInvestments: number;
}): DividendDistributionPreview {
  const {
    schedule,
    investorSummaries,
    monthlyNetProfit,
    operatingProfitBeforeInvestments
  } = params;

  const poolAmount =
    schedule.profitPoolSource === 'fixed_pool'
      ? Math.max(0, Math.round(schedule.fixedPoolOrAmount || 0))
      : schedule.profitPoolSource === 'live_operating_profit'
      ? Math.max(0, Math.round(operatingProfitBeforeInvestments || 0))
      : Math.max(0, Math.round(monthlyNetProfit || 0));

  const includedSet =
    schedule.includedInvestorIds && schedule.includedInvestorIds.length > 0
      ? new Set(schedule.includedInvestorIds)
      : null;

  const eligibleSummaries = investorSummaries.filter(s =>
    includedSet ? includedSet.has(s.investor.id) : true
  );

  const clampedOwnerPct = Math.max(0, Math.min(100, Number(schedule.ownerRetainedPct) || 0));
  const ownerRetainedAmount = Math.round((poolAmount * clampedOwnerPct) / 100);
  const investorPoolAmount = Math.max(0, poolAmount - ownerRetainedAmount);

  if (eligibleSummaries.length === 0 || investorPoolAmount <= 0) {
    return {
      poolAmount,
      ownerRetainedPct: clampedOwnerPct,
      ownerRetainedAmount,
      investorPoolAmount,
      rows: eligibleSummaries.map(s => ({
        investorId: s.investor.id,
        investorName: s.investor.name,
        sharePct: 0,
        payoutAmount: 0
      })),
      totalAllocated: 0
    };
  }

  if (schedule.basisMode === 'capital_pro_rata') {
    const split = computeCapitalProfitSplit({
      investorSummaries: eligibleSummaries,
      distributableProfit: poolAmount,
      ownerRetainedPct: clampedOwnerPct,
      includedInvestorIds: eligibleSummaries.map(s => s.investor.id)
    });
    return {
      poolAmount: split.distributableProfit,
      ownerRetainedPct: split.ownerRetainedPct,
      ownerRetainedAmount: split.ownerRetainedAmount,
      investorPoolAmount: split.investorPoolAmount,
      rows: split.rows
        .filter(r => r.included)
        .map(r => ({
          investorId: r.investorId,
          investorName: r.investorName,
          sharePct: r.capitalWeightPct,
          payoutAmount: r.calculatedProfitShare
        })),
      totalAllocated: split.totalAllocatedToInvestors
    };
  }

  // Compute raw weights for 'agreed_share' or 'equal_split'
  const rawWeights = eligibleSummaries.map(s => {
    if (schedule.basisMode === 'agreed_share') {
      return Math.max(0, Number(s.agreedSharePct) || 0);
    }
    return 1;
  });

  const weightSum = rawWeights.reduce((acc, w) => acc + w, 0);
  const effectiveWeights =
    weightSum > 0
      ? rawWeights
      : eligibleSummaries.map(() => 1);
  const denom = effectiveWeights.reduce((acc, w) => acc + w, 0);

  const pre = eligibleSummaries.map((s, idx) => {
    const ratio = denom > 0 ? effectiveWeights[idx] / denom : 0;
    const exact = ratio * investorPoolAmount;
    const floored = Math.floor(exact);
    return {
      investorId: s.investor.id,
      investorName: s.investor.name,
      sharePct: Math.round(ratio * 10000) / 100,
      floored,
      remainder: exact - floored
    };
  });

  let leftover = Math.max(0, investorPoolAmount - pre.reduce((s, r) => s + r.floored, 0));
  const amounts = pre.map(p => p.floored);
  if (leftover > 0) {
    const ranked = pre
      .map((p, idx) => ({ idx, rem: p.remainder }))
      .sort((a, b) => b.rem - a.rem);
    for (let i = 0; i < ranked.length && leftover > 0; i++) {
      amounts[ranked[i].idx] += 1;
      leftover -= 1;
    }
  }

  const rows: DividendProjectedRow[] = pre.map((p, idx) => ({
    investorId: p.investorId,
    investorName: p.investorName,
    sharePct: p.sharePct,
    payoutAmount: amounts[idx]
  }));

  return {
    poolAmount,
    ownerRetainedPct: clampedOwnerPct,
    ownerRetainedAmount,
    investorPoolAmount,
    rows,
    totalAllocated: rows.reduce((s, r) => s + r.payoutAmount, 0)
  };
}

