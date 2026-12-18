export type AppTheme = 'dark' | 'light';

export type ThemeMode = 'dark' | 'light' | 'blue' | 'retro' | 'minimal';

export type LogoTheme = 'amber' | 'ocean' | 'emerald' | 'royal' | 'crimson' | 'sunset' | 'steel' | 'gold' | 'cyan' | 'orange' | 'custom';

export type AppLanguage = 'en' | 'ur';

export type AppView =
  | 'overview'
  | 'products'
  | 'transactions'
  | 'factories'
  | 'sales'
  | 'expenses'
  | 'raw_material'
  | 'paint_ledger'
  | 'labour_ledger'
  | 'scrapledger'
  | 'withdrawal'
  | 'stock'
  | 'inventory_forecast'
  | 'forecast'
  | 'returns'
  | 'visual_studio'
  | 'backup'
  | 'notifications'
  | 'rawmaterial'
  | 'paint'
  | 'labourledger'
  | 'productreturns'
  | 'gallery'
  | 'exports'
  | 'visualstudio'
  | 'settings'
  | 'printer'
  | 'cheques'
  | 'batch_tracking'
  | 'investments'
  | 'sms_hub';

export type PrinterConnectionType = 'wifi' | 'bluetooth' | 'wired';
export type PrinterPaperSize =
  | 'a4'
  | 'letter'
  | 'legal'
  | 'a5'
  | 'b5'
  | '80mm'
  | '58mm'
  | '100mm'
  | 'custom';

export type PrintOrientation = 'portrait' | 'landscape';
export type PrintMargins = 'none' | 'compact' | 'normal' | 'wide' | 'custom';
export type PrintColorMode = 'color' | 'monochrome';

export interface PrintPageSetup {
  paperSize: PrinterPaperSize;
  orientation: PrintOrientation;
  margins: PrintMargins;
  customWidthMm?: number;
  customHeightMm?: number;
  customMarginMm?: number;
  customMarginTopMm?: number;
  customMarginBottomMm?: number;
  customMarginLeftMm?: number;
  customMarginRightMm?: number;
  scale: number; // e.g. 100, 90, 80, 110
  colorMode: PrintColorMode;
  includeLogo: boolean;
  includeUrduAmount: boolean;
  includeSignatures: boolean;
  includeTimestamp: boolean;
  includePageNumbers: boolean;
  includeQrCode?: boolean;
  showWatermark?: boolean;
  printCopies: number;
  footerNote: string;
}

export interface PrinterSettings {
  connectionType: PrinterConnectionType;
  paperSize: PrinterPaperSize;
  printerName: string;
  wifiIpAddress: string;
  wifiPort: number;
  bluetoothDeviceName: string;
  bluetoothPaired: boolean;
  bluetoothDeviceId?: string;
  wiredPortName: string;
  autoPrintOnSale: boolean;
  printCopies: number;
  includeLogo: boolean;
  includeUrduAmount: boolean;
  footerNote: string;
  // Page setup extensions
  orientation?: PrintOrientation;
  margins?: PrintMargins;
  scale?: number;
  colorMode?: PrintColorMode;
  includeSignatures?: boolean;
  includeTimestamp?: boolean;
  includePageNumbers?: boolean;
  includeQrCode?: boolean;
  showWatermark?: boolean;
  customWidthMm?: number;
  customHeightMm?: number;
  customMarginMm?: number;
}

export type OverviewQuickActionId =
  | 'book_order'
  | 'add_product'
  | 'record_payment'
  | 'generate_report'
  | 'gate_passes'
  | 'inward_pipe'
  | 'daily_expense'
  | 'customer_khata'
  | 'labour_wages'
  | 'batch_tracking'
  | 'investments'
  | 'sms_hub';

export type BackgroundStyle = 'blueprint' | 'steel_mesh' | 'radial_glow' | 'clean_matte';
export type BackgroundIntensity = 'subtle' | 'balanced' | 'vivid';

export interface VisualSettings {
  theme: ThemeMode;
  logoTheme: LogoTheme;
  showBlueprintGrid?: boolean;
  blueprintGridScale?: number; // Minor division scale in pixels (10px - 80px, default 20px)
  backgroundStyle?: BackgroundStyle;
  backgroundIntensity?: BackgroundIntensity;
  density?: 'comfortable' | 'compact';
  fontSize?: 'small' | 'normal' | 'large';
  reduceMotion?: boolean;
  hapticFeedback?: boolean;
  hapticAudio?: boolean;
  lockLogoPosition?: 'inline' | 'stacked';
  lockLogoHeight?: number;
  lockLogoVariant?: 'image' | 'vector';
  lockLogoFrame?: 'badge' | 'frameless';
  lockLogoAlignment?: 'center' | 'left';
  printerSettings?: PrinterSettings;
  overviewQuickActions?: Partial<Record<OverviewQuickActionId, boolean>>;
}

export interface RawStockItem {
  id?: string;
  name: string;
  category?: string;
  weight?: number;
  items?: number;
  initialWeight?: number;
  initialItems?: number;
  initialQuantity?: number;
  quantity?: number;
  lowStockThreshold?: number;
  reorderLevel?: number;
  unit?: string;
  lastUpdated?: string;
  supplier?: string;
  supplierAssociation?: string;
}

export interface Inquiry {
  id: string;
  date: string;
  party: string;
  phone: string;
  detail: string;
  urgency: 'normal' | 'high' | 'urgent';
  resolved?: boolean;
}

export interface RecipeItem {
  material: string;
  weightPerUnit?: number;
  itemsPerUnit?: number;
  customerSupplied?: boolean;
}

export interface ProjectLabourOperation {
  id: string;
  name: string; // e.g. 'Pipe Cutting & Sizing', 'Punching & Hole Drilling', 'Swaging & Threading', 'Deburring & Buffing', 'Powder Coating & Curing', 'Hardware Assembly', 'Packaging & Bundling'
  ratePerUnit: number; // e.g. Rs 4.5/pc
  workerName?: string; // e.g. 'Ustad Tariq'
  totalCost: number; // ratePerUnit * batchQuantity
  notes?: string;
  isCompleted?: boolean;
}

export interface ProjectMaterialEstimate {
  id: string;
  materialName: string; // e.g. 'M.S. Steel Pipe 16G', 'Safety Bolt & Pin', 'Pure White Powder', 'Corrugated Sleeves'
  sourceType: 'factory_supplied' | 'customer_provided'; // Customer provided = Rs 0 cost to Falcon (Khari job work)
  consumptionPerUnit: number; // e.g. 0.85 (kg per rod) or 1 (pc per rod)
  unit: string; // 'kg', 'pcs', 'sets', 'grams'
  unitRate: number; // e.g. Rs 290/kg (0 if customer_provided)
  totalQuantityOrWeight: number; // consumptionPerUnit * batchQuantity
  totalCost: number; // unitRate * totalQuantityOrWeight (0 if customer_provided)
  notes?: string;
}

export interface ProductionProjectCostEstimate {
  id: string;
  projectName: string;
  targetType: 'customer' | 'factory';
  targetPartyName: string; // Factory name or Customer name (e.g. "Al-Madina Fan Workshop")
  targetPartyId?: string;
  rodSize: string; // '6"', '12"', '18"', '24"', '30"', '36"', '48"', '60"', 'Custom'
  gauge?: string; // '16 Gauge', '14 Gauge', '18 Gauge'
  diameter?: string; // '3/4"', '1"'
  batchQuantity: number; // e.g. 500 pcs
  date: string; // ISO date
  status: 'draft' | 'in_progress' | 'completed' | 'billed';
  materialEstimates: ProjectMaterialEstimate[];
  labourOperations: ProjectLabourOperation[];
  overheadPerUnit: number; // e.g. Rs 2.50/pc (Electricity, tooling wear, chemicals)
  quotedPricePerUnit: number; // e.g. Rs 340/pc (Selling or billed rate)
  totalMaterialCost: number;
  materialCostPerUnit: number;
  totalLabourCost: number;
  labourCostPerUnit: number;
  totalOverheadCost: number;
  overheadCostPerUnit: number;
  totalProductionCost: number;
  productionCostPerUnit: number;
  expectedRevenue: number;
  expectedProfitTotal: number;
  expectedProfitPerUnit: number;
  profitMarginPercent: number;
  customerSuppliedWeightSavedKg?: number; // Total kg steel provided by customer (Khari)
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RodBlueprintSpecs {
  rodType: 'ceiling' | 'pedestal';
  lengthInches: number;
  diameterInches?: string; // '3/4"', '1"', '1-1/4"', '1-1/2"'
  gauge: string; // '14 Gauge', '16 Gauge', '18 Gauge', '20 Gauge'
  hasTopClamp: boolean;
  hasBottomClamp: boolean;
  clampStyle:
    | 'welded_local'
    | 'non_welded'
    | 'special_type'
    | 'standard'
    | 'heavy_duty'
    | 'ring_collar'
    | 'welded_flange'
    | 'telescopic_sleeve';
  clampSize?: string; // '3/4"', '1"', '1-1/4"', '1-1/2"'
  clampGauge?: string; // '14 Gauge', '16 Gauge', '18 Gauge'
  threadType?: 'without_thread' | 'top_only' | 'bottom_only' | 'both_ends';
  threadStandard?: 'BSPT' | 'Metric' | 'NPT' | 'None';
  threadLengthInches?: number; // 1, 1.25, 1.5
  holeSizeMm: number; // 6, 8, 10, 12
  topHoleCount: number; // 0, 1, 2
  bottomHoleCount: number; // 0, 1, 2
  hasSafetySlit: boolean;
  hasWireConduit: boolean;
  canopyRings: boolean;
  // Garter Pin / Safety Cotter Pin Component Specs
  hasGarterPin?: boolean;
  garterPinType?: 'split_cotter' | 'hairpin_r_clip' | 'through_bolt_locknut';
  garterPinDiameterMm?: number;
  garterPinLengthMm?: number;
  garterPinMaterial?: 'zinc_plated_steel' | 'stainless_steel' | 'brass';
  finishColor?: string;
  notes?: string;
  // Extended Precision Engineering & Factory Detail Specs
  topHoleOffsetMm?: number;
  bottomHoleOffsetMm?: number;
  slitWidthMm?: number;
  slitLengthMm?: number;
  slitOffsetMm?: number;
  wallThicknessMm?: number;
  innerDiameterMm?: number;
  pipeEndCut?: 'square_deburred' | 'chamfer_45' | 'beveled' | 'slotted';
  clampBoltSize?: 'M6' | 'M8' | 'M10';
  clampEarWidthMm?: number;
  clampEarSpacingMm?: number;
  clampBoltLengthMm?: number;
  maxWiringCables?: number;
  coatingType?: 'powder_coated' | 'liquid_enamel' | 'chrome_plated' | 'galvanized' | 'raw_primed';
  toleranceMm?: number;
  loadRatingKg?: number;
  tensileStrengthKg?: number;
  engineerSignOff?: string;
  cadRevision?: string;
  batchCode?: string;
  weightKgOverride?: number;
}

export interface Product {
  id: number;
  name: string;
  price: number;
  cat: string;
  color?: string;
  size?: string;
  sizes?: string[];
  gauge?: string;
  weight?: string;
  stock?: number;
  reorderLevel?: number;
  recipe?: RecipeItem[];
  device?: string;
  blueprintSpecs?: RodBlueprintSpecs;
  imageUrl?: string;
}

export interface CartLine {
  id: number;
  name: string;
  price: number;
  qty: number;
  color?: string | null;
  size?: string | null;
  weight?: string | null;
  batchId?: string;
  trackingNumber?: string;
}

export interface CustomerPayment {
  txnId: string;
  id: string;
  date: string;
  time: string;
  amount: number;
  method: string;
  detail: string;
  receivedBy?: string;
  receivedIn?: string;
  receiptUrl?: string;
  device?: string;
}

export interface GatePassData {
  fileData: string; // Base64 data URI for PDF or Image
  fileName: string;
  fileType: 'pdf' | 'image';
  fileSize?: number;
  uploadedAt: string;
  docVaultId?: string;
  gatePassNo?: string;
  gateSequence?: number;
  gateSequenceNo?: string;
  receivedBy?: string;
  receiverRole?: string;
  gatePost?: string;
  vehicleNo?: string;
  driverName?: string;
  notes?: string;
  verified?: boolean;
  receiptType?: 'factory_customer' | 'raw_material_supplier';
  partyName?: string;
  orderRefId?: string;
}

export interface Transaction {
  id: string;
  date: string;
  time: string;
  itemsSummary: string;
  itemCount: number;
  itemCounts?: string;
  itemRates?: string;
  itemProductIds?: string;
  total: number;
  factory?: string | null;
  confirmed?: boolean;
  sizes?: string;
  colors?: string;
  paid: boolean;
  method?: string | null;
  detailCash?: string;
  detailBank?: string;
  detailOnline?: string;
  receiptUrl?: string;
  gatePass?: GatePassData;
  gatePassVerified?: boolean;
  gateSequence?: number;
  gateSequenceNo?: string;
  gateReceivedBy?: string;
  gateReceivedAt?: string;
  gatePost?: string;
  device?: string;
  isJobWork?: boolean;
  writtenOff?: number;
  batchId?: string;
  trackingNumber?: string;
  itemBatches?: string;
  itemTrackingNumbers?: string;
  rawDeducted?: boolean;
  batchNotes?: string;
  customerSignature?: string;
}

export interface Factory {
  name: string;
  location: string;
  contact: string;
}

export interface LedgerColumnConfig {
  showDate: boolean;
  showTime: boolean;
  showDesc: boolean;
  showDebit: boolean;
  showCredit: boolean;
  showBalance: boolean;
  showMethod: boolean;
  showPaidBy: boolean;
  showPaidTo: boolean;
  showAccount: boolean;
  showRef: boolean;
  showTax: boolean;
}

export interface CustomerLedgerEntry {
  id: string;
  date: string;
  time?: string;
  desc: string;
  debit: number;
  credit: number;
  method?: string;
  detail?: string;
  receivedBy?: string;
  receivedIn?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  chequeDate?: string;
  chequeStatus?: 'pending' | 'presented' | 'cleared' | 'bounced' | 'overdue' | 'returned' | '';
  isEndorsedCheque?: boolean;
  endorsedToSupplier?: string;
  endorsedFromCustomer?: string;
  reversalEntryId?: string;
  isReversal?: boolean;
  taxPercent?: number;
  taxAmt?: number;
  txnId?: string;
  batchId?: string;
  receiptUrl?: string;
  contraStockType?: 'raw' | 'product' | 'custom';
  contraItemName?: string;
  contraQty?: number;
  contraUnit?: string;
  contraRate?: number;
  contraStockApplied?: boolean;
  device?: string;
}

export type ChequeStatus = 'pending' | 'presented' | 'cleared' | 'bounced' | 'overdue' | 'returned';

export interface BatchDueAlertStatus {
  isWithinWarningWindow: boolean;
  isDueToday: boolean;
  isOverdue: boolean;
  daysUntilDue: number | null;
  urgencyLevel: 'none' | 'within_3_days' | 'due_today' | 'overdue';
  label: string;
}

export type ChequeType =
  | 'customer_received'
  | 'endorsed_to_supplier'
  | 'company_issued';

export interface ChequeRecord {
  id: string;
  chequeNo: string;
  bankName: string;
  amount: number;
  issueDate: string;
  chequeDate: string; // Due / maturity clearing date
  status: ChequeStatus;
  chequeType: ChequeType;
  payerParty: string; // e.g. "Al-Madina Fan Workshop" or "Falcon Rod Maker"
  payeeParty: string; // e.g. "Falcon Rod Maker" or "Ittefaq Steel Mills"
  customerLedgerName?: string;
  customerEntryId?: string;
  supplierName?: string;
  supplierEntryId?: string;
  otherLedgerType?: 'paint' | 'labour' | 'custom' | 'withdrawal';
  otherLedgerName?: string;
  otherEntryId?: string;
  isCrossLinked: boolean; // True if this cheque links a customer receipt to a supplier payment!
  reversalApplied?: boolean;
  reversalDate?: string;
  reversalNotes?: string;
  isOverdue: boolean;
  daysRemaining: number;
  notes?: string;
  batchId?: string;
  batchIds?: string[];
  linkedOrderIds?: string[];
  batchDueAlert?: BatchDueAlertStatus;
  isBatchDueSoon?: boolean;
}

export interface ChequeStatusLogEntry {
  id: string;
  chequeNo: string;
  normalizedChequeNo: string;
  previousStatus: ChequeStatus | 'created';
  newStatus: ChequeStatus;
  timestamp: string;
  date: string;
  time: string;
  amount: number;
  bankName: string;
  payerParty: string;
  payeeParty: string;
  chequeType?: ChequeType;
  batchId?: string;
  source?: string;
  notes?: string;
  reversedParties?: string[];
  isBaselineRecord?: boolean;
}

export interface CustomerLedgerAccount {
  name: string;
  entries: CustomerLedgerEntry[];
}

export interface PaintEntry {
  id: string;
  date: string;
  time: string;
  desc: string;
  color?: string;
  itemSize?: string;
  itemType?: string;
  itemFactory?: string;
  itemCount?: string;
  ratePerItem?: string;
  debit: number;
  credit: number;
  entryType?: 'billing' | 'dispatch_outward' | 'receive_inward';
  dispatchedQty?: number;
  receivedQty?: number;
  rejectedQty?: number;
  rejectionReason?: string;
  batchId?: string;
  method?: string;
  detail?: string;
  receivedBy?: string;
  receivedIn?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  chequeDate?: string;
  chequeStatus?: string;
  receiptUrl?: string;
  device?: string;
}

export interface Painter {
  name: string;
  colours?: string[];
  entries: PaintEntry[];
}

export interface RawEntry {
  id: string;
  date: string;
  time: string;
  desc: string;
  stockName?: string;
  isReturn?: boolean;
  weightIn?: number;
  itemsIn?: number;
  unitType?: 'weight' | 'quantity' | 'both';
  itemUnit?: string;
  weightUnit?: 'kg' | 'grams';
  rateType?: string;
  rate?: number;
  weight?: string;
  bundleCount?: string;
  gaugeCount?: string;
  sizeCount?: string;
  debit: number;
  credit: number;
  method?: string;
  detail?: string;
  receivedBy?: string;
  receivedIn?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  chequeDate?: string;
  chequeStatus?: string;
  isEndorsedCheque?: boolean;
  endorsedToSupplier?: string;
  endorsedFromCustomer?: string;
  reversalEntryId?: string;
  isReversal?: boolean;
  receiptUrl?: string;
  gatePass?: GatePassData;
  gateSequence?: number;
  gateSequenceNo?: string;
  gatePassNo?: string;
  gateReceivedAt?: string;
  orderDate?: string;
  expectedDeliveryDate?: string;
  gatePost?: string;
  batchId?: string;
  contraStockType?: 'raw' | 'product' | 'custom';
  contraDirection?: 'received_from_party' | 'given_to_party';
  contraItemName?: string;
  contraQty?: number;
  contraUnit?: string;
  contraRate?: number;
  contraStockApplied?: boolean;
  device?: string;
}

export interface RawSupplier {
  name: string;
  entries: RawEntry[];
}

export interface ScrapEntry {
  id: string;
  date: string;
  time: string;
  desc: string;
  itemName?: string;
  type?: string;
  weight?: number;
  rate?: number;
  debit: number;
  credit: number;
  method?: string;
  detail?: string;
  receivedBy?: string;
  receivedIn?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  chequeDate?: string;
  chequeStatus?: string;
  returnId?: string;
  device?: string;
}

export interface ScrapBuyer {
  name: string;
  phone?: string;
  defaultGrade?: string;
  defaultRate?: number;
  entries: ScrapEntry[];
}

export interface WithdrawalEntry {
  id: string;
  date: string;
  time?: string;
  desc: string;
  amount: number;
  method: string;
  detail: string;
  note?: string;
  isReversed?: boolean;
  chequeDate?: string;
  chequeStatus?: string;
  withdrawnBy?: string;
  withdrawnIn?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  device?: string;
}

export interface LabourPieceRate {
  size: string;
  rate: number;
  rodSize?: string;
  guardSize?: string;
  weight?: string;
  sticks?: string;
  ready?: number;
}

export interface LabourEntry {
  id: string;
  date: string;
  time: string;
  kind: 'attendance' | 'payment' | 'advance' | 'loan' | 'damage';
  status?: 'present' | 'half' | 'absent' | 'leave';
  workMode?: 'product' | 'work_type' | 'non_working' | 'absent' | 'leave';
  itemName?: string;
  productName?: string;
  size?: string;
  units?: number;
  qty?: number;
  rate?: number;
  note?: string;
  debit: number;
  credit: number;
  workType?: string;
  method?: string;
  detail?: string;
  receivedBy?: string;
  receivedIn?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  chequeDate?: string;
  itemComponents?: string;
  dutyShift?: 'full' | 'half' | 'custom' | string;
  shifts?: number;
  dailyWageRate?: number;
  batchId?: string;
  outputUnits?: number;
  receiptUrl?: string;
  device?: string;
}

export interface Worker {
  name: string;
  phone?: string;
  workType: string;
  rateType: 'daily' | 'piece' | 'hourly' | 'both';
  rate: number;
  pieceRates?: LabourPieceRate[];
  startDate?: string;
  endDate?: string;
  entries: LabourEntry[];
}

export interface CustomLedgerEntry {
  id: string;
  date: string;
  time: string;
  desc: string;
  size?: string;
  qty?: number;
  rate?: number;
  itemColour?: string;
  sizeCount?: string;
  itemCount?: string;
  ratePerItem?: string;
  weight?: string;
  weightPerItem?: number;
  weightPerScrap?: number;
  remainingWeight?: number | string;
  debit: number;
  credit: number;
  method?: string;
  detail?: string;
  receivedBy?: string;
  receivedIn?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  chequeDate?: string;
  chequeStatus?: string;
  itemMethod?: string;
  itemWeightStatus?: string;
  selfWeightStock?: number;
  material?: string;
  jobWorkTxnIds?: string[];
  receiptUrl?: string;
  contraStockType?: 'raw' | 'product' | 'custom';
  contraItemName?: string;
  contraQty?: number;
  contraUnit?: string;
  contraRate?: number;
  contraStockApplied?: boolean;
  device?: string;
}

export interface CustomLedger {
  id: string;
  name: string;
  weightStock?: {
    [key: string]: {
      weight: number;
      weightPerItem: number;
      weightPerScrap: number;
      remaining: number;
    };
  };
  selfWeightStock?: number;
  entries: CustomLedgerEntry[];
}

export interface ProductReturn {
  id: string;
  date: string;
  factory: string;
  product?: string;
  productName?: string;
  quantity?: number;
  qty?: number;
  reason: string;
  originalOrderId?: string;
  status: 'pending' | 'resolved';
  resolution?: 'reworked' | 'scrapped';
  resolutionNotes?: string;
  loggedAt?: string;
  resolvedAt?: string;
  estimatedProcessingCost?: number;
  reworkCost?: number;
  billingChoice?: string;
  refundAmount?: number;
  destinationChoice?: string;
  extraCustomerMaterial?: number;
  compensationRs?: number;
  compensationWeight?: number;
  device?: string;
}

export interface Expense {
  id: string;
  date: string;
  time?: string;
  desc: string;
  category: string;
  amount: number;
  method: string;
  detail?: string;
  paidBy?: string;
  paidTo?: string;
  accountNumber?: string;
  bankName?: string;
  chequeNo?: string;
  chequeDate?: string;
  chequeStatus?: string;
  taxPercent?: number;
  taxAmt?: number;
  receiptUrl?: string;
  device?: string;
}

export type InvestmentEntryType = 'investment' | 'payback' | 'profit_payout';

export interface InvestorProfile {
  id: string;
  name: string;
  phone?: string;
  cnic?: string;
  address?: string;
  roleOrRelation?: string;
  profitSharePct?: number;
  agreementDate?: string;
  photoUrl?: string;
  signatureUrl?: string;
  notes?: string;
  createdAt: string;
}

export interface InvestmentProofAttachment {
  fileData: string; // Base64 data URI for JPG/PNG Image or PDF
  fileName: string;
  fileType: 'pdf' | 'image';
  fileSize?: number;
  uploadedAt: string;
  docVaultId?: string;
}

export interface InvestmentRecord {
  id: string;
  investorId: string;
  investorName: string;
  type: InvestmentEntryType;
  date: string;
  time?: string;
  amount: number;
  method: string;
  referenceNo?: string;
  purposeOrNote: string;
  subtractFromProfit: boolean;
  isReversed?: boolean;
  attachmentSignatureUrl?: string;
  paymentMode?: 'full' | 'installment';
  installmentLabel?: string;
  proofAttachment?: InvestmentProofAttachment;
  device?: string;
}

export type DividendBasisMode = 'capital_pro_rata' | 'agreed_share' | 'equal_split';
export type DividendPoolSource = 'live_net_profit' | 'live_operating_profit' | 'fixed_pool';

export interface DividendExecutionLog {
  id: string;
  monthKey: string; // YYYY-MM
  executedDate: string; // YYYY-MM-DD
  executedAt: string; // ISO
  totalDistributed: number;
  investorCount: number;
  mode: 'automatic' | 'manual';
  breakdown?: { investorId: string; investorName: string; amount: number; sharePct: number }[];
}

export interface DividendSchedule {
  id: string;
  name: string;
  isActive: boolean;
  dayOfMonth: number; // 1..31 (29-31 treated as last day of shorter months)
  basisMode: DividendBasisMode;
  profitPoolSource: DividendPoolSource;
  fixedPoolOrAmount: number;
  ownerRetainedPct: number;
  includedInvestorIds?: string[];
  method: string;
  subtractFromProfit: boolean;
  autoExecuteOnDueDate: boolean;
  startMonth: string; // YYYY-MM
  lastExecutedMonth?: string; // YYYY-MM
  lastExecutedAt?: string;
  executionHistory?: DividendExecutionLog[];
  notes?: string;
  createdAt: string;
}

export interface AppState {
  theme: AppTheme;
  logoTheme: LogoTheme;
  customLogoColor?: string;
  bgStyle: 'plain' | 'grid' | 'gradient' | 'steel';
  bgIntensity: number;
  textSize: 'small' | 'medium' | 'large';
  density: 'comfortable' | 'compact';
  reduceMotion: boolean;
  highContrast: boolean;
  iconStyle: 'sharp' | 'rounded';
  shadowIntensity: 'default' | 'none';
  language: AppLanguage;
  pin: string;
  recoveryAnswer: string;
  autolockMinutes: number;
  autolockSeconds?: number; // 30, 60 (1m), 300 (5m), 0 (never)
  lockOnMinimize?: boolean; // Instantly lock when app is minimized / switched to background
  deviceName: string;
  ntn: string;
  salesTaxReg: string;
  exportCompanyName: string;
  exportCompanyAddress: string;
  exportCompanyPhone: string;
  exportCompanyEmail: string;
  exportHeaderStyle: string;
  exportHeaderFontSize: string;
  exportHeaderFontWeight: string;
  exportHeaderCustomName: string;
  exportHeaderCustomSub: string;
  exportHeaderCustomLine: string;
  exportHeaderCustomBg: string;
  paperSize: 'a4' | 'letter' | 'legal' | 'a5';
  exportColorMode: 'colour' | 'bw';
  exportLanguage: 'en' | 'ur';
  voiceReplyEnabled: boolean;
  companyName: string;
  companyTagline: string;
  visualSettings: VisualSettings;
  products: Product[];
  items: Product[];
  factories: Factory[];
  customerLedgers: CustomerLedgerAccount[];
  painters: Painter[];
  rawSuppliers: RawSupplier[];
  labourWorkers: Worker[];
  workers: Worker[];
  scrapBuyers: ScrapBuyer[];
  withdrawals: WithdrawalEntry[];
  customLedgersList: CustomLedger[];
  returns: ProductReturn[];
  productReturns: ProductReturn[];
  expenses: Expense[];
  transactions: Transaction[];
  customerPayments: CustomerPayment[];
  rawStock: RawStockItem[];
  productionProjects?: ProductionProjectCostEstimate[];
  investors?: InvestorProfile[];
  investments?: InvestmentRecord[];
  dividendSchedules?: DividendSchedule[];
  investmentPortfolioMemo?: string;
  investmentPortfolioMemoUpdatedAt?: string;
  cart: CartLine[];
  nextTxnId: string;
  inquiries: Inquiry[];
  signatureUrl?: string;
  stampUrl?: string;
  expenseCategories: string[];
  workTypes: string[];
  rodSizes?: string[];
  rodWeights?: string[];
  guardSizes: string[];
  guardWeights: string[];
  stickCounts: string[];
  productColours: string[];
  productNames: string[];
  productSizes: string[];
  productWeights: string[];
  rawItemNames: string[];
  rawLedgerDescriptions: string[];
  rawWeights: string[];
  rawBundleCounts: string[];
  rawGaugeCounts: string[];
  rawSizeCounts: string[];
  rawMaterialReorderLevels: Record<string, number>;
  rawMaterialItemReorderLevels: Record<string, number>;
  rawMaterialUnits: Record<string, string>;
  rawMaterialResetAt: Record<string, { weight?: { date: string; time: string }; items?: { date: string; time: string } }>;
  sigStampImg?: string | null;
  exportedItems?: ExportedItem[];
  cloudTokens?: CloudTokensState;
  recycleBin?: RecycleBinItem[];
  chequeStatusLogs?: ChequeStatusLogEntry[];
  batchNotes?: Record<string, BatchNoteEntry>;
}

export interface BatchNoteEntry {
  batchKey: string;
  note: string;
  updatedAt: string;
}

export type RecycleBinItemType =
  | 'transaction'
  | 'customer'
  | 'payment'
  | 'product'
  | 'factory'
  | 'factory_ledger_entry'
  | 'custom_ledger'
  | 'custom_ledger_entry'
  | 'painter'
  | 'paint_entry'
  | 'supplier'
  | 'raw_entry'
  | 'worker'
  | 'labour_entry'
  | 'scrap_buyer'
  | 'scrap_entry'
  | 'expense'
  | 'withdrawal'
  | 'inquiry'
  | 'raw_stock'
  | 'product_return'
  | 'investor'
  | 'investment_record';

export interface RecycleBinItem {
  id: string;
  originalId: string;
  itemType: RecycleBinItemType;
  title: string;
  subtitle?: string;
  amount?: number;
  deletedAt: string;
  deletedBy?: string;
  parentEntityName?: string;
  payload: any;
}

export interface CloudTokensState {
  sheetsToken?: string;
  sheetsExpiresAt?: number;
  sheetsEmail?: string;
  spreadsheetId?: string;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  driveToken?: string;
  driveExpiresAt?: number;
  driveEmail?: string;
  driveFolderId?: string;
  lastSyncedAt?: string;
}

export interface ExportedItem {
  id: string;
  title: string;
  category: 'invoice' | 'report' | 'blueprint' | 'receipt' | 'backup';
  format: 'jpg' | 'pdf' | 'csv' | 'json';
  createdAt: string;
  fileName: string;
  fileSize?: string;
  dataUrl?: string;
  description?: string;
  recordCount?: number;
  totalAmount?: number;
  customerName?: string;
}

export type ExportFontFamily = 'helvetica' | 'times' | 'courier';
export type ExportPaperSize = 'a4' | 'letter' | 'legal' | 'a5' | 'b5' | '80mm' | '58mm';
export type ExportOrientation = 'portrait' | 'landscape';

export interface ExportThemePreset {
  id: string;
  name: string;
  headerBgColor: string;
  headerTextColor: string;
  headerSubtitleColor: string;
  tableHeaderBgColor: string;
  tableHeaderTextColor: string;
  accentColor: string;
  description?: string;
}

export interface ExportMediaPlacement {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

export interface ExportDocumentConfig {
  configVersion?: number;
  presetId?: string;
  headerBgColor: string;
  headerTextColor: string;
  headerSubtitleColor: string;
  tableHeaderBgColor: string;
  tableHeaderTextColor: string;
  accentColor: string;
  fontFamily: ExportFontFamily;
  fontSize: 'compact' | 'normal' | 'large';
  paperSize: ExportPaperSize;
  orientation: ExportOrientation;
  showLogo: boolean;
  showDate: boolean;
  showStripedRows: boolean;
  showBorders: boolean;
  showSignatureLine: boolean;
  showAccentBar: boolean;
  showQrCode?: boolean;
  showOfficialSignature?: boolean;
  showOfficialStamp?: boolean;
  certificationLabel?: string;
  signaturePlacement?: ExportMediaPlacement;
  stampPlacement?: ExportMediaPlacement;
  companyName?: string;
  subtitle?: string;
  customNote?: string;
}

export interface ExportTablePayload {
  title: string;
  headers: string[];
  rows: (string | number)[][];
  filename: string;
  companyName?: string;
  subtitle?: string;
  balanceFooterText?: string;
  defaultFormat?: 'pdf' | 'jpg' | 'both';
  initialOrientation?: ExportOrientation;
  initialPaperSize?: ExportPaperSize;
}
