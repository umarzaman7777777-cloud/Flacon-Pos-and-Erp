import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Plus,
  Minus,
  Edit2,
  Trash2,
  Search,
  SlidersHorizontal,
  Scale,
  ShoppingCart,
  Layers,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Copy,
  LayoutGrid,
  Table2,
  Download,
  Eye,
  X,
  Gauge,
  Ruler,
  Camera,
  Upload,
  Image as ImageIcon
} from 'lucide-react';
import { Product, AppLanguage, RecipeItem, RawStockItem, RawSupplier, CartLine } from '../types';
import { TRANSLATIONS } from '../utils/i18n';
import { fmt } from '../utils/helpers';
import { deriveMaterialUnitRates, MaterialUnitRates } from '../utils/batchProfitability';
import {
  compressProductImageFile,
  captureVideoFrameAsDataUrl,
  estimateDataUrlKb
} from '../utils/productImage';
import { TouchRangeSlider } from './TouchRangeSlider';

interface ProductsViewProps {
  products: Product[];
  activeCat: string;
  language: AppLanguage;
  rawMaterialNames: string[];
  rawStock?: RawStockItem[];
  rawSuppliers?: RawSupplier[];
  cart?: CartLine[];
  nextTxnId?: string;
  productColors: string[];
  productSizes: string[];
  productWeights: string[];
  onSelectCategory?: (cat: string) => void;
  onAddToCart: (product: Product, color?: string, size?: string, initialQty?: number) => void;
  onUpdateCartQty?: (id: number, delta: number, color?: string | null, size?: string | null) => void;
  onScrollToCart?: () => void;
  onSaveProduct: (product: Product, id?: number) => void;
  onDeleteProduct: (id: number) => void;
}

const DEFAULT_NONE_COLOR = 'None (Without Colour / Raw)';
const STANDARD_CATEGORIES = ['Rod (Ceiling)', 'Rod (Pedestal)', 'Bracket / Mounting Rod', 'Job Work Item'];
const STANDARD_READY_SIZES = ['R/6"', 'R/12"', 'R/18"', 'R/24"', 'R/30"', 'R/36"', 'R/48"', 'R/60"'];
const STANDARD_WEIGHTS = ['0.45 kg', '0.65 kg', '0.85 kg', '1.15 kg', '1.50 kg', '1.85 kg', '2.45 kg'];
const STANDARD_GAUGES = ['14 Gauge', '16 Gauge', '18 Gauge', '20 Gauge'];

type CatalogSortKey =
  | 'name'
  | 'category'
  | 'size_asc'
  | 'size_desc'
  | 'weight_asc'
  | 'weight_desc'
  | 'price_asc'
  | 'price_desc'
  | 'capacity_desc'
  | 'margin_desc';
type FinishFilter = 'all' | 'painted' | 'raw';
type BomFilter = 'all' | 'linked' | 'missing';
type ViewMode = 'grid' | 'table';

interface ProductAnalytics {
  materialCost: number;
  overheadCost: number;
  totalUnitCost: number;
  unitProfit: number;
  marginPercent: number;
  buildableUnits: number | null;
  bottleneckMaterial: string | null;
  hasRecipe: boolean;
  isRawColor: boolean;
  recipeDetails: Array<{
    material: string;
    usageLabel: string;
    unitCost: number;
    availableLabel: string;
    capacity: number | null;
  }>;
}

function isRawFinish(color?: string): boolean {
  if (!color) return true;
  const c = color.toLowerCase();
  return c.includes('none') || c.includes('without') || c.includes('raw') || c.includes('unpainted');
}

function matchesCategory(productCat: string | undefined, selectedCat: string): boolean {
  if (!selectedCat || selectedCat === 'All') return true;
  const pCat = (productCat || '').trim();
  if (pCat === selectedCat) return true;
  const lowerP = pCat.toLowerCase();
  if (selectedCat === 'Rod (Ceiling)') {
    return (
      pCat === 'Ceiling Fan Down Rod' ||
      pCat === 'Industrial Down Rod' ||
      lowerP.includes('ceiling') ||
      lowerP.includes('down rod')
    );
  }
  if (selectedCat === 'Rod (Pedestal)') {
    return (
      pCat === 'Pedestal Extension Rod' ||
      pCat === 'Bracket Fan Mounting Rod' ||
      lowerP.includes('pedestal')
    );
  }
  return false;
}

function normalizeSizeDimension(rawSize?: string): string | null {
  const trimmed = (rawSize || '').trim();
  if (!trimmed) return null;
  const match = trimmed.match(/(\d+(?:\.\d+)?)/);
  if (match) {
    return `${match[1]} inch`;
  }
  return trimmed;
}

function getSizeSortNumber(label: string): number {
  const match = label.match(/(\d+(?:\.\d+)?)/);
  return match ? parseFloat(match[1]) : Number.MAX_SAFE_INTEGER;
}

function normalizeWeightSpec(rawWeight?: string): string | null {
  const trimmed = (rawWeight || '').trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const match = lower.match(/(\d+(?:\.\d+)?)/);
  if (!match) return trimmed;
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return trimmed;
  const kgVal = lower.includes('g') && !lower.includes('kg') ? num / 1000 : num;
  const formatted = Number(kgVal.toFixed(2)).toString();
  return `${formatted} kg`;
}

function getWeightSortNumber(rawWeight?: string): number {
  const trimmed = (rawWeight || '').trim().toLowerCase();
  if (!trimmed) return Number.MAX_SAFE_INTEGER;
  const match = trimmed.match(/(\d+(?:\.\d+)?)/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const num = parseFloat(match[1]);
  if (!Number.isFinite(num)) return Number.MAX_SAFE_INTEGER;
  return trimmed.includes('g') && !trimmed.includes('kg') ? num / 1000 : num;
}

function getMaterialRate(matName: string, unit: 'kg' | 'pcs', rates: MaterialUnitRates): number {
  const lower = matName.toLowerCase();
  if (lower.includes('heavy')) return unit === 'kg' ? rates.heavyPipePerKg : rates.genericPcRate;
  if (lower.includes('pipe') || lower.includes('steel')) return unit === 'kg' ? rates.steelPipePerKg : rates.genericPcRate;
  if (lower.includes('powder') || lower.includes('paint') || lower.includes('coat')) return rates.powderPerKg;
  if (lower.includes('bolt') || lower.includes('cotter') || lower.includes('pin')) return rates.boltPerPc;
  if (lower.includes('bush') || lower.includes('rubber') || lower.includes('canopy')) return rates.bushingPerPc;
  return unit === 'kg' ? rates.genericKgRate : rates.genericPcRate;
}

function estimateOverhead(p: Pick<Product, 'name' | 'size' | 'color' | 'cat'>): number {
  const spec = `${p.name} ${p.size || ''}`.toLowerCase();
  let labour = 15;
  if (spec.includes('6"') || spec.includes('6 inch') || spec.includes('r/6')) labour = 10;
  else if (spec.includes('12"') || spec.includes('12 inch') || spec.includes('r/12')) labour = 12;
  else if (spec.includes('18"') || spec.includes('18 inch') || spec.includes('r/18')) labour = 15;
  else if (spec.includes('24"') || spec.includes('24 inch') || spec.includes('r/24')) labour = 17;
  else if (spec.includes('30"') || spec.includes('30 inch') || spec.includes('r/30')) labour = 19;
  else if (spec.includes('36') || spec.includes('48') || spec.includes('60')) labour = 21;
  else if ((p.cat || '').toLowerCase().includes('pedestal')) labour = 18;

  const isJobWork = (p.cat || '').toLowerCase().includes('job');
  const coating = !isRawFinish(p.color) && !isJobWork ? 7 : 0;
  return Math.round((isJobWork ? labour * 0.75 : labour + coating) + 2.5);
}

interface ProductThumbnailProps {
  imageUrl?: string;
  name: string;
  sizeClass?: string;
  roundedClass?: string;
  iconSize?: number;
}

const ProductThumbnail: React.FC<ProductThumbnailProps> = ({
  imageUrl,
  name,
  sizeClass = 'w-14 h-14',
  roundedClass = 'rounded-lg',
  iconSize = 20
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [imageUrl]);

  const trimmed = (imageUrl || '').trim();
  const showImage = Boolean(trimmed) && !hasError;

  return (
    <div
      className={`${sizeClass} ${roundedClass} shrink-0 overflow-hidden bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center`}
    >
      {showImage ? (
        <img
          src={trimmed}
          alt={`${name} thumbnail`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <ImageIcon size={iconSize} className="text-[var(--text-dim)]/55" aria-hidden="true" />
      )}
    </div>
  );
};

export const ProductsView: React.FC<ProductsViewProps> = ({
  products,
  activeCat,
  language,
  rawMaterialNames,
  rawStock = [],
  rawSuppliers = [],
  cart = [],
  nextTxnId,
  productColors,
  productSizes,
  productWeights,
  onSelectCategory,
  onAddToCart,
  onUpdateCartQty,
  onScrollToCart,
  onSaveProduct,
  onDeleteProduct
}) => {
  const [localCat, setLocalCat] = useState<string>(activeCat || 'All');
  const [searchTerm, setSearchTerm] = useState('');
  const [sizeFilter, setSizeFilter] = useState<string>('all');
  const [weightFilter, setWeightFilter] = useState<string>('all');
  const [finishFilter, setFinishFilter] = useState<FinishFilter>('all');
  const [bomFilter, setBomFilter] = useState<BomFilter>('all');
  const [sortBy, setSortBy] = useState<CatalogSortKey>('name');
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const [tapAddQty, setTapAddQty] = useState<number>(() => {
    try {
      const saved = parseInt(localStorage.getItem('falcon_pos_tap_qty') || '1', 10);
      return [1, 5, 10, 20].includes(saved) ? saved : 1;
    } catch {
      return 1;
    }
  });
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Modals
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [bomInspectProduct, setBomInspectProduct] = useState<Product | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<Product | null>(null);

  // Quick Order & Variant Slider Modal
  const [quantityModalProduct, setQuantityModalProduct] = useState<Product | null>(null);
  const [selectedQtyForProduct, setSelectedQtyForProduct] = useState(10);
  const [quickOrderColor, setQuickOrderColor] = useState(DEFAULT_NONE_COLOR);
  const [quickOrderSize, setQuickOrderSize] = useState('R/18"');

  // Form State
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState('Rod (Ceiling)');
  const [color, setColor] = useState(DEFAULT_NONE_COLOR);
  const [customColor, setCustomColor] = useState('');
  const [size, setSize] = useState('R/18"');
  const [weight, setWeight] = useState('0.85 kg');
  const [gauge, setGauge] = useState('16 Gauge');
  const [recipe, setRecipe] = useState<RecipeItem[]>([]);
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraFileInputRef = useRef<HTMLInputElement>(null);
  const galleryFileInputRef = useRef<HTMLInputElement>(null);

  // Preserved legacy stock & blueprint fields
  const [legacyPreservedStock, setLegacyPreservedStock] = useState<number | undefined>(undefined);
  const [legacyReorderLevel, setLegacyReorderLevel] = useState<number>(5);
  const [legacyBlueprintSpecs, setLegacyBlueprintSpecs] = useState<Product['blueprintSpecs']>(undefined);

  const effectiveCat = activeCat !== undefined ? activeCat : localCat;
  const isUr = language === 'ur';
  const t = (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key;

  const stopCamera = () => {
    const activeStream = cameraStreamRef.current;
    if (activeStream) {
      activeStream.getTracks().forEach(track => {
        try {
          track.stop();
        } catch {
          // ignore track cleanup error
        }
      });
      cameraStreamRef.current = null;
    }
    setCameraStream(null);
    setIsCameraActive(false);
  };

  const closeProductModal = () => {
    stopCamera();
    setModalOpen(false);
  };

  useEffect(() => {
    if (!isCameraActive || !cameraStream || !videoRef.current) return;
    const videoEl = videoRef.current;
    videoEl.srcObject = cameraStream;
    videoEl.play().catch(() => {
      // Autoplay handled silently if browser awaits user gesture
    });
  }, [isCameraActive, cameraStream]);

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach(track => {
          try {
            track.stop();
          } catch {
            // ignore cleanup errors on unmount
          }
        });
        cameraStreamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('falcon_pos_tap_qty', String(tapAddQty));
    } catch {
      // ignore storage errors
    }
  }, [tapAddQty]);

  useEffect(() => {
    const handleSlashSearch = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', handleSlashSearch);
    return () => window.removeEventListener('keydown', handleSlashSearch);
  }, []);

  const cartSummary = useMemo(() => {
    const qty = cart.reduce((s, l) => s + l.qty, 0);
    const total = cart.reduce((s, l) => s + l.price * l.qty, 0);
    return { qty, total };
  }, [cart]);

  const handleCategoryChange = (cat: string) => {
    setLocalCat(cat);
    onSelectCategory?.(cat);
  };

  // Merge standard sizes & weights with user-saved lists
  const sizePresets = useMemo(() => {
    const merged = [...STANDARD_READY_SIZES];
    (productSizes || []).forEach(s => {
      if (s && !merged.includes(s)) merged.push(s);
    });
    return merged;
  }, [productSizes]);

  const weightPresets = useMemo(() => {
    const merged = [...STANDARD_WEIGHTS];
    (productWeights || []).forEach(w => {
      if (w && !merged.includes(w)) merged.push(w);
    });
    return merged;
  }, [productWeights]);

  // Compile full available raw materials list from true rawStock inventory
  const availableRawMaterials = useMemo(() => {
    const list: Array<{
      name: string;
      category?: string;
      unit: 'kg' | 'pcs';
      availableWeight?: number;
      availableQty?: number;
      reorderLevel?: number;
    }> = [];
    const seen = new Set<string>();

    if (rawStock && rawStock.length > 0) {
      rawStock.forEach(rs => {
        const u: 'kg' | 'pcs' =
          rs.unit?.toLowerCase() === 'pcs' || rs.unit?.toLowerCase() === 'piece'
            ? 'pcs'
            : rs.weight !== undefined && rs.weight > 0
            ? 'kg'
            : rs.quantity !== undefined && rs.quantity > 0
            ? 'pcs'
            : 'kg';

        list.push({
          name: rs.name,
          category: rs.category || 'Raw Material',
          unit: u,
          availableWeight: rs.weight ?? rs.initialWeight ?? 0,
          availableQty: rs.quantity ?? rs.items ?? rs.initialQuantity ?? 0,
          reorderLevel: rs.reorderLevel
        });
        seen.add(rs.name);
      });
    }

    (rawMaterialNames || []).forEach(rmName => {
      if (!seen.has(rmName)) {
        const isPipe = rmName.toLowerCase().includes('pipe');
        list.push({
          name: rmName,
          category: isPipe ? 'Raw Material' : 'Fittings',
          unit: isPipe ? 'kg' : 'pcs',
          availableWeight: isPipe ? 350 : 0,
          availableQty: !isPipe ? 1000 : 0
        });
        seen.add(rmName);
      }
    });

    return list;
  }, [rawStock, rawMaterialNames]);

  const materialRates = useMemo(
    () => deriveMaterialUnitRates(rawSuppliers, rawStock),
    [rawSuppliers, rawStock]
  );

  // Color options: always ensure 'None (Without Colour / Raw)' is first
  const colorOptions = useMemo(() => {
    const list: string[] = [DEFAULT_NONE_COLOR];
    const defaultPalette = [
      'Matt Black',
      'Shine Black',
      'Pure White',
      'Off-White',
      'Smoke Grey',
      'Silver',
      'Golden',
      'Antique Brass'
    ];
    defaultPalette.forEach(c => {
      if (!list.includes(c)) list.push(c);
    });
    (productColors || []).forEach(c => {
      if (c && !list.includes(c) && !c.toLowerCase().includes('without') && !c.toLowerCase().includes('none')) {
        list.push(c);
      }
    });
    return list;
  }, [productColors]);

  // Discover all categories present + standard ones
  const categoryTabs = useMemo(() => {
    const tabs: Array<{ key: string; label: string; count: number }> = [
      { key: 'All', label: 'All Rods', count: products.length },
      {
        key: 'Rod (Ceiling)',
        label: 'Ceiling Fan Rods',
        count: products.filter(p => matchesCategory(p.cat, 'Rod (Ceiling)')).length
      },
      {
        key: 'Rod (Pedestal)',
        label: 'Pedestal Fan Rods',
        count: products.filter(p => matchesCategory(p.cat, 'Rod (Pedestal)')).length
      }
    ];
    const extras = new Set<string>();
    products.forEach(p => {
      const c = (p.cat || '').trim();
      if (c && !matchesCategory(c, 'Rod (Ceiling)') && !matchesCategory(c, 'Rod (Pedestal)')) {
        extras.add(c);
      }
    });
    extras.forEach(c => {
      tabs.push({
        key: c,
        label: c,
        count: products.filter(p => p.cat === c).length
      });
    });
    return tabs;
  }, [products]);

  // Distinct normalized rod size options for quick dimension chip filtering
  const sizeFilterOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      if (!matchesCategory(p.cat, effectiveCat)) continue;
      const dim = normalizeSizeDimension(p.size);
      if (!dim) continue;
      counts.set(dim, (counts.get(dim) || 0) + 1);
    }
    if (sizeFilter !== 'all' && !counts.has(sizeFilter)) {
      counts.set(sizeFilter, 0);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => {
        const diff = getSizeSortNumber(a) - getSizeSortNumber(b);
        return diff !== 0 ? diff : a.localeCompare(b);
      })
      .map(([label, count]) => ({ label, count }));
  }, [products, effectiveCat, sizeFilter]);

  // Distinct normalized rod weight options for quick weight chip/dropdown filtering
  const weightFilterOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      if (!matchesCategory(p.cat, effectiveCat)) continue;
      const w = normalizeWeightSpec(p.weight);
      if (!w) continue;
      counts.set(w, (counts.get(w) || 0) + 1);
    }
    if (weightFilter !== 'all' && !counts.has(weightFilter)) {
      counts.set(weightFilter, 0);
    }
    return Array.from(counts.entries())
      .sort(([a], [b]) => {
        const diff = getWeightSortNumber(a) - getWeightSortNumber(b);
        return diff !== 0 ? diff : a.localeCompare(b);
      })
      .map(([label, count]) => ({ label, count }));
  }, [products, effectiveCat, weightFilter]);

  const computeAnalytics = useMemo(() => {
    const map = new Map<number, ProductAnalytics>();

    for (const p of products) {
      const hasRecipe = Boolean(p.recipe && p.recipe.length > 0);
      const isRawColor = isRawFinish(p.color);
      let materialCost = 0;
      let minCap: number | null = null;
      let bottleneckMaterial: string | null = null;
      const recipeDetails: ProductAnalytics['recipeDetails'] = [];

      if (hasRecipe && p.recipe) {
        for (const rec of p.recipe) {
          const matchedStock = availableRawMaterials.find(
            m =>
              m.name.toLowerCase() === rec.material.toLowerCase() ||
              m.name.toLowerCase().includes(rec.material.toLowerCase()) ||
              rec.material.toLowerCase().includes(m.name.toLowerCase())
          );
          const isWeightBased = rec.weightPerUnit !== undefined && rec.weightPerUnit > 0;
          const unit: 'kg' | 'pcs' = isWeightBased ? 'kg' : 'pcs';
          const qtyUsed = isWeightBased ? rec.weightPerUnit || 0 : rec.itemsPerUnit || 0;
          const rate = rec.customerSupplied ? 0 : getMaterialRate(rec.material, unit, materialRates);
          const lineCost = qtyUsed * rate;
          materialCost += lineCost;

          let cap: number | null = null;
          let availLabel = 'Not tracked in stock';
          if (matchedStock && qtyUsed > 0) {
            if (isWeightBased) {
              const availKg = matchedStock.availableWeight ?? 0;
              cap = Math.floor(availKg / qtyUsed);
              availLabel = `${availKg.toFixed(1)} kg`;
            } else {
              const availPcs = matchedStock.availableQty ?? 0;
              cap = Math.floor(availPcs / qtyUsed);
              availLabel = `${availPcs} pcs`;
            }
            if (minCap === null || cap < minCap) {
              minCap = cap;
              bottleneckMaterial = rec.material;
            }
          }

          recipeDetails.push({
            material: rec.material,
            usageLabel: isWeightBased ? `${qtyUsed} kg` : `${qtyUsed} pcs`,
            unitCost: Math.round(lineCost),
            availableLabel: availLabel,
            capacity: cap
          });
        }
      } else {
        // Fallback estimate from weight spec
        const numericWeight = p.weight ? parseFloat(p.weight.replace(/[^\d.]/g, '')) || 0.85 : 0.85;
        const isHeavy = (p.name + (p.gauge || '')).toLowerCase().includes('heavy') || (p.gauge || '').includes('14');
        const pipeRate = isHeavy ? materialRates.heavyPipePerKg : materialRates.steelPipePerKg;
        materialCost = numericWeight * pipeRate + materialRates.boltPerPc + materialRates.bushingPerPc;
      }

      const roundedMat = Math.round(materialCost);
      const overheadCost = estimateOverhead(p);
      const totalUnitCost = roundedMat + overheadCost;
      const unitProfit = (Number(p.price) || 0) - totalUnitCost;
      const marginPercent = p.price > 0 ? (unitProfit / p.price) * 100 : 0;

      map.set(p.id, {
        materialCost: roundedMat,
        overheadCost,
        totalUnitCost,
        unitProfit,
        marginPercent,
        buildableUnits: minCap,
        bottleneckMaterial,
        hasRecipe,
        isRawColor,
        recipeDetails
      });
    }

    return map;
  }, [products, availableRawMaterials, materialRates]);

  // Cart qty lookup by product ID
  const cartQtyById = useMemo(() => {
    const counts = new Map<number, number>();
    for (const line of cart) {
      counts.set(line.id, (counts.get(line.id) || 0) + line.qty);
    }
    return counts;
  }, [cart]);

  // Filtered + Sorted list
  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();

    const list = products.filter(p => {
      if (!matchesCategory(p.cat, effectiveCat)) return false;

      if (sizeFilter !== 'all') {
        const prodDim = normalizeSizeDimension(p.size);
        if (prodDim !== sizeFilter) return false;
      }

      if (weightFilter !== 'all') {
        const prodWeight = normalizeWeightSpec(p.weight);
        if (prodWeight !== weightFilter) return false;
      }

      const rawColor = isRawFinish(p.color);
      if (finishFilter === 'raw' && !rawColor) return false;
      if (finishFilter === 'painted' && rawColor) return false;

      const hasBom = Boolean(p.recipe && p.recipe.length > 0);
      if (bomFilter === 'linked' && !hasBom) return false;
      if (bomFilter === 'missing' && hasBom) return false;

      if (q) {
        const recipeText = (p.recipe || []).map(r => r.material).join(' ').toLowerCase();
        const haystack = `${p.name} ${p.size || ''} ${p.color || ''} ${p.gauge || ''} ${p.cat || ''} ${p.weight || ''} ${recipeText}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });

    list.sort((a, b) => {
      const aStats = computeAnalytics.get(a.id);
      const bStats = computeAnalytics.get(b.id);
      switch (sortBy) {
        case 'category': {
          const catDiff = (a.cat || 'Rod (Ceiling)').localeCompare(b.cat || 'Rod (Ceiling)');
          return catDiff !== 0 ? catDiff : a.name.localeCompare(b.name);
        }
        case 'size_asc': {
          const aVal = a.size ? getSizeSortNumber(a.size) : Number.MAX_SAFE_INTEGER;
          const bVal = b.size ? getSizeSortNumber(b.size) : Number.MAX_SAFE_INTEGER;
          return aVal !== bVal ? aVal - bVal : a.name.localeCompare(b.name);
        }
        case 'size_desc': {
          const aRaw = a.size ? getSizeSortNumber(a.size) : -1;
          const bRaw = b.size ? getSizeSortNumber(b.size) : -1;
          const aVal = aRaw === Number.MAX_SAFE_INTEGER ? -1 : aRaw;
          const bVal = bRaw === Number.MAX_SAFE_INTEGER ? -1 : bRaw;
          return bVal !== aVal ? bVal - aVal : a.name.localeCompare(b.name);
        }
        case 'weight_asc': {
          const aVal = getWeightSortNumber(a.weight);
          const bVal = getWeightSortNumber(b.weight);
          return aVal !== bVal ? aVal - bVal : a.name.localeCompare(b.name);
        }
        case 'weight_desc': {
          const aRaw = getWeightSortNumber(a.weight);
          const bRaw = getWeightSortNumber(b.weight);
          const aVal = aRaw === Number.MAX_SAFE_INTEGER ? -1 : aRaw;
          const bVal = bRaw === Number.MAX_SAFE_INTEGER ? -1 : bRaw;
          return bVal !== aVal ? bVal - aVal : a.name.localeCompare(b.name);
        }
        case 'price_asc':
          return (a.price || 0) - (b.price || 0);
        case 'price_desc':
          return (b.price || 0) - (a.price || 0);
        case 'capacity_desc':
          return (bStats?.buildableUnits ?? -1) - (aStats?.buildableUnits ?? -1);
        case 'margin_desc':
          return (bStats?.marginPercent ?? -999) - (aStats?.marginPercent ?? -999);
        case 'name':
        default:
          return a.name.localeCompare(b.name);
      }
    });

    return list;
  }, [products, effectiveCat, sizeFilter, weightFilter, finishFilter, bomFilter, searchTerm, sortBy, computeAnalytics]);

  const hasActiveFilters = Boolean(
    searchTerm ||
      effectiveCat !== 'All' ||
      sizeFilter !== 'all' ||
      weightFilter !== 'all' ||
      finishFilter !== 'all' ||
      bomFilter !== 'all'
  );

  const resetAllFilters = () => {
    setSearchTerm('');
    handleCategoryChange('All');
    setSizeFilter('all');
    setWeightFilter('all');
    setFinishFilter('all');
    setBomFilter('all');
  };

  // Aggregate Catalog KPI Summary (over filtered products)
  const catalogKpis = useMemo(() => {
    const count = filteredProducts.length;
    if (count === 0) {
      return {
        count: 0,
        linkedBomCount: 0,
        missingBomCount: 0,
        minPrice: 0,
        maxPrice: 0,
        avgPrice: 0,
        avgMargin: 0,
        totalBuildableCap: 0
      };
    }

    let minPrice = Infinity;
    let maxPrice = 0;
    let sumPrice = 0;
    let sumMargin = 0;
    let linkedBomCount = 0;
    let totalBuildableCap = 0;

    for (const p of filteredProducts) {
      const priceVal = Number(p.price) || 0;
      if (priceVal < minPrice) minPrice = priceVal;
      if (priceVal > maxPrice) maxPrice = priceVal;
      sumPrice += priceVal;

      const stats = computeAnalytics.get(p.id);
      if (stats) {
        sumMargin += stats.marginPercent;
        if (stats.hasRecipe) linkedBomCount += 1;
        if (stats.buildableUnits !== null && stats.buildableUnits > 0) {
          totalBuildableCap += stats.buildableUnits;
        }
      }
    }

    return {
      count,
      linkedBomCount,
      missingBomCount: count - linkedBomCount,
      minPrice: minPrice === Infinity ? 0 : minPrice,
      maxPrice,
      avgPrice: Math.round(sumPrice / count),
      avgMargin: sumMargin / count,
      totalBuildableCap
    };
  }, [filteredProducts, computeAnalytics]);

  // Live modal recipe economics preview
  const modalEconomics = useMemo(() => {
    let matCost = 0;
    let minCap: number | null = null;
    for (const rec of recipe) {
      if (!rec.material) continue;
      const isWeightBased = rec.weightPerUnit !== undefined && rec.weightPerUnit > 0;
      const unit: 'kg' | 'pcs' = isWeightBased ? 'kg' : 'pcs';
      const qtyUsed = isWeightBased ? rec.weightPerUnit || 0 : rec.itemsPerUnit || 0;
      const rate = getMaterialRate(rec.material, unit, materialRates);
      matCost += qtyUsed * rate;

      const matched = availableRawMaterials.find(m => m.name === rec.material);
      if (matched && qtyUsed > 0) {
        const cap = isWeightBased
          ? Math.floor((matched.availableWeight ?? 0) / qtyUsed)
          : Math.floor((matched.availableQty ?? 0) / qtyUsed);
        if (minCap === null || cap < minCap) minCap = cap;
      }
    }
    const salePrice = parseFloat(price) || 0;
    const finalColor = color === 'Other' ? customColor : color;
    const overhead = estimateOverhead({ name, size, color: finalColor, cat: category });
    const roundedMat = Math.round(matCost);
    const estProfit = salePrice - roundedMat - overhead;
    const marginPct = salePrice > 0 ? (estProfit / salePrice) * 100 : 0;
    return {
      materialCost: roundedMat,
      overhead,
      estProfit,
      marginPct,
      maxBuildable: minCap
    };
  }, [recipe, price, color, customColor, name, size, category, materialRates, availableRawMaterials]);

  const populateColorState = (rawColor?: string) => {
    const pColor = rawColor || DEFAULT_NONE_COLOR;
    if (isRawFinish(pColor)) {
      setColor(DEFAULT_NONE_COLOR);
      setCustomColor('');
    } else if (colorOptions.includes(pColor)) {
      setColor(pColor);
      setCustomColor('');
    } else {
      setColor('Other');
      setCustomColor(pColor);
    }
  };

  const handleOpenAdd = () => {
    stopCamera();
    setEditingId(null);
    setName('');
    setPrice('');
    setCategory(effectiveCat && effectiveCat !== 'All' ? effectiveCat : 'Rod (Ceiling)');
    setColor(DEFAULT_NONE_COLOR);
    setCustomColor('');
    setSize('R/18"');
    setWeight('0.85 kg');
    setGauge('16 Gauge');
    setImageUrl(undefined);
    setImageError(null);
    setLegacyPreservedStock(undefined);
    setLegacyReorderLevel(5);
    setLegacyBlueprintSpecs(undefined);

    const pipeMat = availableRawMaterials.find(m => m.name.toLowerCase().includes('pipe')) || availableRawMaterials[0];
    const fittingMat = availableRawMaterials.find(
      m => m.name.toLowerCase().includes('bolt') || m.name.toLowerCase().includes('pin') || m.unit === 'pcs'
    );

    const initialRecipe: RecipeItem[] = [];
    if (pipeMat) {
      initialRecipe.push({ material: pipeMat.name, weightPerUnit: 0.85 });
    }
    if (fittingMat && fittingMat.name !== pipeMat?.name) {
      initialRecipe.push({ material: fittingMat.name, itemsPerUnit: 1 });
    }

    setRecipe(
      initialRecipe.length > 0
        ? initialRecipe
        : [{ material: availableRawMaterials[0]?.name || 'M.S. Steel Pipe', weightPerUnit: 0.85 }]
    );
    setModalOpen(true);
  };

  const handleOpenEdit = (p: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    stopCamera();
    setEditingId(p.id);
    setName(p.name);
    setPrice(String(p.price));
    setCategory(p.cat || (effectiveCat !== 'All' ? effectiveCat : 'Rod (Ceiling)'));
    populateColorState(p.color);
    setSize(p.size || 'R/18"');
    setWeight(p.weight || '0.85 kg');
    setGauge(p.gauge || '16 Gauge');
    setImageUrl(p.imageUrl);
    setImageError(null);
    setLegacyPreservedStock(p.stock);
    setLegacyReorderLevel(p.reorderLevel ?? 5);
    setLegacyBlueprintSpecs(p.blueprintSpecs);
    setRecipe(p.recipe ? p.recipe.map(r => ({ ...r })) : []);
    setModalOpen(true);
  };

  const handleOpenEditWithCamera = (p: Product, e: React.MouseEvent) => {
    handleOpenEdit(p, e);
    void handleStartLiveCamera();
  };

  const handleOpenClone = (p: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    stopCamera();
    setEditingId(null); // New product ID on save
    setName(`${p.name}-Copy`);
    setPrice(String(p.price));
    setCategory(p.cat || 'Rod (Ceiling)');
    populateColorState(p.color);
    setSize(p.size || 'R/18"');
    setWeight(p.weight || '0.85 kg');
    setGauge(p.gauge || '16 Gauge');
    setImageUrl(p.imageUrl);
    setImageError(null);
    setLegacyPreservedStock(undefined);
    setLegacyReorderLevel(p.reorderLevel ?? 5);
    setLegacyBlueprintSpecs(p.blueprintSpecs);
    setRecipe(p.recipe ? p.recipe.map(r => ({ ...r })) : []);
    setModalOpen(true);
  };

  const handleProductImageFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImageError(null);
    setIsProcessingImage(true);
    try {
      const compressed = await compressProductImageFile(file);
      stopCamera();
      setImageUrl(compressed);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleStartLiveCamera = async () => {
    setImageError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setImageError('Live webcam is unavailable here. Use "Take Photo" or "Upload Image" instead.');
      return;
    }

    stopCamera();
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 960 } },
          audio: false
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      cameraStreamRef.current = stream;
      setCameraStream(stream);
      setIsCameraActive(true);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access or use "Upload Image" instead.'
          : 'Could not open live camera. Use "Take Photo" or "Upload Image" instead.';
      setImageError(msg);
    }
  };

  const handleCaptureCameraFrame = () => {
    if (!videoRef.current) return;
    setImageError(null);
    try {
      const captured = captureVideoFrameAsDataUrl(videoRef.current);
      setImageUrl(captured);
      stopCamera();
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Failed to capture camera frame.');
    }
  };

  const handleOpenQuickOrder = (p: Product, e: React.MouseEvent) => {
    e.stopPropagation();
    setQuantityModalProduct(p);
    setSelectedQtyForProduct(10);
    setQuickOrderColor(p.color || DEFAULT_NONE_COLOR);
    setQuickOrderSize(p.size || 'R/18"');
  };

  const handleAddRecipeRow = () => {
    const firstMat = availableRawMaterials[0];
    const defaultName = firstMat?.name || 'M.S. Steel Pipe';
    const isPcs = firstMat?.unit === 'pcs';
    setRecipe([
      ...recipe,
      isPcs ? { material: defaultName, itemsPerUnit: 1 } : { material: defaultName, weightPerUnit: 0.85 }
    ]);
  };

  const handleRemoveRecipeRow = (index: number) => {
    setRecipe(recipe.filter((_, i) => i !== index));
  };

  const handleRecipeMaterialChange = (index: number, newMaterialName: string) => {
    const foundMat = availableRawMaterials.find(m => m.name === newMaterialName);
    const updated = [...recipe];
    const isPcs = foundMat?.unit === 'pcs';

    updated[index] = {
      material: newMaterialName,
      weightPerUnit: isPcs ? undefined : updated[index].weightPerUnit || 0.85,
      itemsPerUnit: isPcs ? updated[index].itemsPerUnit || 1 : undefined
    };
    setRecipe(updated);
  };

  const handleRecipeValueChange = (index: number, field: 'weightPerUnit' | 'itemsPerUnit', val: number) => {
    const updated = [...recipe];
    updated[index] = {
      ...updated[index],
      [field]: val
    };
    setRecipe(updated);
  };

  const handleToggleUnitMode = (index: number) => {
    const updated = [...recipe];
    const row = updated[index];
    if (row.weightPerUnit !== undefined) {
      updated[index] = { material: row.material, itemsPerUnit: 1, weightPerUnit: undefined };
    } else {
      updated[index] = { material: row.material, weightPerUnit: 0.85, itemsPerUnit: undefined };
    }
    setRecipe(updated);
  };

  const handleAutoSuggestName = () => {
    const cleanSize = size.replace(/[^\d]/g, '') || '18';
    const cleanColor =
      color === DEFAULT_NONE_COLOR
        ? 'Raw'
        : color === 'Other'
        ? customColor.trim().replace(/\s+/g, '-') || 'Custom'
        : color.replace(/\s+/g, '-');
    const prefix = category.toLowerCase().includes('pedestal') ? 'Pedestal-Fan-Rod' : 'Ceiling-Fan-Rod';
    setName(`${prefix}-${cleanSize}-${cleanColor}`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const finalColor = color === 'Other' ? customColor.trim() || 'Custom' : color;

    const cleanedRecipe = recipe
      .filter(r => r.material && r.material.trim())
      .map(r => ({
        material: r.material.trim(),
        weightPerUnit: typeof r.weightPerUnit === 'number' && r.weightPerUnit > 0 ? r.weightPerUnit : undefined,
        itemsPerUnit: typeof r.itemsPerUnit === 'number' && r.itemsPerUnit > 0 ? Math.round(r.itemsPerUnit) : undefined
      }));

    const prod: Product = {
      id: editingId ?? Date.now(),
      name: name.trim(),
      price: parseFloat(price) || 0,
      cat: category.trim() || 'Rod (Ceiling)',
      color: finalColor,
      size: size.trim(),
      weight: weight.trim(),
      gauge: gauge.trim(),
      stock: legacyPreservedStock,
      reorderLevel: legacyReorderLevel,
      recipe: cleanedRecipe,
      blueprintSpecs: legacyBlueprintSpecs,
      imageUrl: imageUrl || undefined
    };

    onSaveProduct(prod, editingId || undefined);
    closeProductModal();
  };

  const handleExportCatalogCsv = () => {
    const headers = [
      'ID',
      'Model Name',
      'Category',
      'Size',
      'Gauge',
      'Weight',
      'Finish / Colour',
      'Sale Price (PKR)',
      'Est BOM Material Cost (PKR)',
      'Est Overhead (PKR)',
      'Est Unit Profit (PKR)',
      'Margin (%)',
      'Buildable Capacity (pcs)',
      'Recipe Ingredients'
    ];

    const rows = filteredProducts.map(p => {
      const stats = computeAnalytics.get(p.id);
      const bomSummary = (p.recipe || [])
        .map(r => `${r.material}: ${r.weightPerUnit ? `${r.weightPerUnit}kg` : `${r.itemsPerUnit || 0}pcs`}`)
        .join('; ');
      return [
        p.id,
        `"${(p.name || '').replace(/"/g, '""')}"`,
        `"${(p.cat || '').replace(/"/g, '""')}"`,
        `"${(p.size || '').replace(/"/g, '""')}"`,
        `"${(p.gauge || '').replace(/"/g, '""')}"`,
        `"${(p.weight || '').replace(/"/g, '""')}"`,
        `"${(p.color || DEFAULT_NONE_COLOR).replace(/"/g, '""')}"`,
        p.price || 0,
        stats?.materialCost ?? 0,
        stats?.overheadCost ?? 0,
        stats?.unitProfit ?? 0,
        stats ? stats.marginPercent.toFixed(1) : '0.0',
        stats?.buildableUnits ?? 'N/A',
        `"${bomSummary.replace(/"/g, '""')}"`
      ].join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `falcon-rod-catalog-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const inspectStats = bomInspectProduct ? computeAnalytics.get(bomInspectProduct.id) : undefined;

  return (
    <div className="space-y-4 max-w-full overflow-x-hidden break-words">
      {/* Top Bar: Title + Model Count + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5 flex-wrap">
            <h2 className="font-serif font-black text-xl sm:text-2xl text-[var(--text)] tracking-tight">
              {effectiveCat === 'All' ? 'Fan Rods Catalog' : effectiveCat}
            </h2>
            <span className="text-xs font-mono tabular-nums text-[var(--text-dim)]">
              {filteredProducts.length} of {products.length} models
            </span>
          </div>
          <p className="text-[11px] font-mono text-[var(--text-dim)] mt-0.5">
            {isUr
              ? 'فین راڈ ماڈلز، خام مال فارمولا (BOM) اور فوری سیلز ریٹ لسٹ'
              : 'Click any rod model to add to order · Configure raw pipe & fitting BOM formulas'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCatalogCsv}
            disabled={filteredProducts.length === 0}
            className="px-3 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-mono font-semibold text-[var(--text)] transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40"
            title="Export filtered catalog & BOM rate sheet to CSV"
          >
            <Download size={13} />
            <span className="hidden sm:inline">Rate Sheet CSV</span>
            <span className="sm:hidden">CSV</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAdd}
            className="px-3.5 py-2 rounded-lg bg-[var(--yellow)] text-black font-mono font-bold text-xs uppercase tracking-wider hover:opacity-90 active:scale-[0.98] transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
          >
            <Plus size={14} />
            <span>Add Rod Model</span>
          </button>
        </div>
      </div>

      {/* Flat Single-Elevation Catalog KPI Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
            Catalog Coverage
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-mono font-bold tabular-nums text-[var(--text)]">
              {catalogKpis.count} Models
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">
              {catalogKpis.linkedBomCount} BOM · {catalogKpis.missingBomCount} Unlinked
            </span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
            Rate Range & Average
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-mono font-bold tabular-nums text-[var(--yellow)]">
              {fmt(catalogKpis.avgPrice)}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-[var(--text-dim)]">
              {fmt(catalogKpis.minPrice)} – {fmt(catalogKpis.maxPrice)}
            </span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
            Est. Avg Gross Margin
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span
              className={`text-lg font-mono font-bold tabular-nums ${
                catalogKpis.avgMargin >= 18
                  ? 'text-[var(--green)]'
                  : catalogKpis.avgMargin >= 8
                  ? 'text-[var(--yellow)]'
                  : 'text-[var(--red)]'
              }`}
            >
              {catalogKpis.avgMargin.toFixed(1)}%
            </span>
            <span className="text-[11px] font-mono text-[var(--text-dim)]">
              After BOM & labour
            </span>
          </div>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3">
          <div className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
            Max Raw Build Capacity
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-lg font-mono font-bold tabular-nums text-[var(--text)]">
              ~{catalogKpis.totalBuildableCap.toLocaleString()} pcs
            </span>
            <span className="text-[11px] font-mono text-[var(--text-dim)]">
              From live raw stock
            </span>
          </div>
        </div>
      </div>

      {/* Category Tabs & Filter / Sort / View Controls */}
      <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-3 space-y-2.5">
        {/* Category Segmented Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {categoryTabs.map(tab => {
              const active = effectiveCat === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => handleCategoryChange(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`tabular-nums text-[10px] ${active ? 'opacity-80 font-bold' : 'opacity-70'}`}>
                    ({tab.count})
                  </span>
                </button>
              );
            })}
          </div>

          {/* Tap-Add Pack Multiplier + Grid vs Price Table Toggle */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              className="flex items-center rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] p-0.5 shrink-0"
              title="Units added per click on any product card or table row"
            >
              <span className="px-2 text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)] hidden sm:inline">
                Tap Add:
              </span>
              {[1, 5, 10, 20].map(q => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setTapAddQty(q)}
                  className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold tabular-nums cursor-pointer transition ${
                    tapAddQty === q
                      ? 'bg-[var(--yellow)] text-black'
                      : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                  }`}
                >
                  +{q}
                </button>
              ))}
            </div>

            <div className="flex items-center rounded-lg border border-[var(--steel-line)] bg-[var(--panel-raised)] p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer transition ${
                  viewMode === 'grid' ? 'bg-[var(--yellow)] text-black font-bold' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <LayoutGrid size={12} />
                <span>Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer transition ${
                  viewMode === 'table' ? 'bg-[var(--yellow)] text-black font-bold' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                }`}
              >
                <Table2 size={12} />
                <span>Rate Table</span>
              </button>
            </div>
          </div>
        </div>

        {/* Size Filter Chips */}
        {sizeFilterOptions.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            <span className="text-[11px] font-mono text-[var(--text-dim)] flex items-center gap-1 mr-1 whitespace-nowrap shrink-0">
              <Ruler size={12} />
              <span>Size:</span>
            </span>
            <button
              type="button"
              onClick={() => setSizeFilter('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                sizeFilter === 'all'
                  ? 'bg-[var(--yellow)] text-black font-bold'
                  : 'bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)]'
              }`}
            >
              All Sizes
            </button>
            {sizeFilterOptions.map(opt => {
              const isActive = sizeFilter === opt.label;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setSizeFilter(prev => (prev === opt.label ? 'all' : opt.label))}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`tabular-nums text-[10px] ${isActive ? 'opacity-80 font-bold' : 'opacity-65'}`}>
                    ({opt.count})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Weight Filter Chips */}
        {weightFilterOptions.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-mono text-[var(--text-dim)] flex items-center gap-1 mr-1 whitespace-nowrap shrink-0">
              <Scale size={12} />
              <span>Weight:</span>
            </span>
            <button
              type="button"
              onClick={() => setWeightFilter('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition whitespace-nowrap shrink-0 cursor-pointer ${
                weightFilter === 'all'
                  ? 'bg-[var(--yellow)] text-black font-bold'
                  : 'bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)]'
              }`}
            >
              All Weights
            </button>
            {weightFilterOptions.map(opt => {
              const isActive = weightFilter === opt.label;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setWeightFilter(prev => (prev === opt.label ? 'all' : opt.label))}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    isActive
                      ? 'bg-[var(--yellow)] text-black font-bold'
                      : 'bg-[var(--panel-raised)] text-[var(--text-dim)] hover:text-[var(--text)] border border-[var(--steel-line)]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className={`tabular-nums text-[10px] ${isActive ? 'opacity-80 font-bold' : 'opacity-65'}`}>
                    ({opt.count})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Search + Category + Size + Weight + Finish + BOM + Sort Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2 items-center">
          <div className="relative sm:col-span-2 lg:col-span-4">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-dim)]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape' && searchTerm) {
                  setSearchTerm('');
                }
              }}
              placeholder="Search name, size (18&quot;), weight, colour... (/)"
              className="w-full pl-9 pr-12 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] placeholder:text-[var(--text-dim)] focus:border-[var(--yellow)] focus:outline-none"
            />
            {searchTerm ? (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                title="Clear search (Esc)"
              >
                <X size={13} />
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center justify-center absolute right-2.5 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-dim)] bg-[var(--panel)] border border-[var(--steel-line)] rounded">
                /
              </kbd>
            )}
          </div>

          <div className="lg:col-span-2">
            <select
              aria-label="Filter by category"
              value={effectiveCat}
              onChange={e => handleCategoryChange(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
            >
              {categoryTabs.map(tab => (
                <option key={tab.key} value={tab.key}>
                  {tab.key === 'All' ? `All Categories (${tab.count})` : `${tab.label} (${tab.count})`}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              aria-label="Filter by size"
              value={sizeFilter}
              onChange={e => setSizeFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
            >
              <option value="all">All Sizes</option>
              {sizeFilterOptions.map(opt => (
                <option key={opt.label} value={opt.label}>
                  Size: {opt.label} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              aria-label="Filter by weight"
              value={weightFilter}
              onChange={e => setWeightFilter(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
            >
              <option value="all">All Weights</option>
              {weightFilterOptions.map(opt => (
                <option key={opt.label} value={opt.label}>
                  Weight: {opt.label} ({opt.count})
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2 lg:col-span-2">
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={e => setSortBy(e.target.value as CatalogSortKey)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
            >
              <option value="name">Sort: Name (A–Z)</option>
              <option value="category">Sort: Category (A–Z)</option>
              <option value="size_asc">Sort: Size (Small → Large)</option>
              <option value="size_desc">Sort: Size (Large → Small)</option>
              <option value="weight_asc">Sort: Weight (Light → Heavy)</option>
              <option value="weight_desc">Sort: Weight (Heavy → Light)</option>
              <option value="price_asc">Sort: Price (Low → High)</option>
              <option value="price_desc">Sort: Price (High → Low)</option>
              <option value="margin_desc">Sort: Best Margin (%)</option>
              <option value="capacity_desc">Sort: Highest Capacity</option>
            </select>
          </div>

          <div className="lg:col-span-6">
            <select
              aria-label="Filter by finish"
              value={finishFilter}
              onChange={e => setFinishFilter(e.target.value as FinishFilter)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
            >
              <option value="all">Finish: All Finishes</option>
              <option value="painted">Finish: Painted / Coated</option>
              <option value="raw">Finish: Raw / Unpainted</option>
            </select>
          </div>

          <div className="lg:col-span-6">
            <select
              aria-label="Filter by BOM status"
              value={bomFilter}
              onChange={e => setBomFilter(e.target.value as BomFilter)}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
            >
              <option value="all">BOM: All Status</option>
              <option value="linked">BOM: Linked Only</option>
              <option value="missing">BOM: Missing Only</option>
            </select>
          </div>
        </div>

        {/* Active POS Cart & Quick Filter Strip */}
        {(cartSummary.qty > 0 || hasActiveFilters) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--steel-line)]/50 text-[11px] font-mono">
            <div className="flex items-center gap-2 flex-wrap">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="px-2 py-1 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] flex items-center gap-1 cursor-pointer transition"
                >
                  <X size={11} />
                  <span>Reset Filters ({filteredProducts.length} shown)</span>
                </button>
              )}
              {tapAddQty > 1 && (
                <span className="px-2 py-1 rounded-md bg-amber-500/12 border border-amber-500/30 text-amber-800 dark:text-amber-300 font-semibold tabular-nums">
                  Bulk Tap Mode: +{tapAddQty} pcs per click
                </span>
              )}
            </div>

            {cartSummary.qty > 0 && onScrollToCart && (
              <button
                type="button"
                onClick={onScrollToCart}
                className="lg:hidden px-2.5 py-1 rounded-md bg-[var(--yellow)] text-black font-bold tabular-nums flex items-center gap-1.5 cursor-pointer"
              >
                <ShoppingCart size={12} />
                <span>
                  {nextTxnId ? `#${nextTxnId} · ` : ''}
                  {cartSummary.qty} pcs · {fmt(cartSummary.total)}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Empty Search / Filter State */}
      {filteredProducts.length === 0 ? (
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl p-8 text-center space-y-3">
          <div className="w-11 h-11 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] flex items-center justify-center mx-auto text-[var(--text-dim)]">
            <Layers size={20} />
          </div>
          <div>
            <h3 className="font-serif font-bold text-base text-[var(--text)]">
              No rod models match the current filter
            </h3>
            <p className="text-xs font-mono text-[var(--text-dim)] mt-1">
              Clear active search or category/size/weight filters, or create a new fan rod model with raw BOM deductions.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="px-3.5 py-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-xs font-mono font-semibold text-[var(--text)] hover:border-[var(--yellow)] cursor-pointer"
              >
                Reset Filters
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenAdd}
              className="px-3.5 py-2 rounded-lg bg-[var(--yellow)] text-black text-xs font-mono font-bold uppercase cursor-pointer"
            >
              + Add Rod Model
            </button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        /* Grid of Product Cards */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filteredProducts.map(p => {
            const stats = computeAnalytics.get(p.id);
            const inCartQty = cartQtyById.get(p.id) || 0;
            const buildCap = stats?.buildableUnits;
            const marginPct = stats?.marginPercent ?? 0;
            const exceedsCap = buildCap !== null && buildCap !== undefined && inCartQty > buildCap;

            return (
              <div
                key={p.id}
                onClick={() => onAddToCart(p, undefined, undefined, tapAddQty)}
                className={`group relative bg-[var(--panel)] border rounded-xl p-3.5 flex flex-col justify-between cursor-pointer transition-all duration-150 hover:-translate-y-0.5 active:scale-[0.99] ${
                  inCartQty > 0
                    ? 'border-[var(--green)]/70 hover:border-[var(--yellow)]'
                    : 'border-[var(--steel-line)] hover:border-[var(--yellow)]'
                }`}
              >
                {/* Top Action Bar */}
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--steel-line)]/50">
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setBomInspectProduct(p);
                    }}
                    className={`text-[11px] font-mono font-semibold flex items-center gap-1 cursor-pointer transition ${
                      stats?.hasRecipe ? 'text-[var(--yellow)] hover:underline' : 'text-[var(--text-dim)] hover:text-[var(--text)]'
                    }`}
                    title="Inspect BOM breakdown & unit profit"
                  >
                    <Layers size={12} />
                    <span>{stats?.hasRecipe ? `${p.recipe?.length} BOM` : 'No BOM'}</span>
                    <Eye size={11} className="opacity-70" />
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={e => handleOpenQuickOrder(p, e)}
                      className="p-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] hover:border-[var(--yellow)] transition cursor-pointer"
                      title="Pick quantity, finish & size"
                    >
                      <SlidersHorizontal size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={e => handleOpenClone(p, e)}
                      className="p-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)] transition cursor-pointer"
                      title="Clone variant"
                    >
                      <Copy size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={e => handleOpenEditWithCamera(p, e)}
                      className="p-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] hover:border-[var(--yellow)] transition cursor-pointer"
                      title="Capture product photo with device camera"
                    >
                      <Camera size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={e => handleOpenEdit(p, e)}
                      className="p-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] hover:border-[var(--yellow)] transition cursor-pointer"
                      title="Edit Model & Recipe"
                    >
                      <Edit2 size={12} />
                    </button>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setConfirmDeleteProduct(p);
                      }}
                      className="p-1.5 rounded-md bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--red)] hover:border-[var(--red)] transition cursor-pointer"
                      title="Delete model"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {/* Main Thumbnail, Spec & Title */}
                <div className="my-2.5 flex items-start gap-3 flex-1 min-w-0">
                  <ProductThumbnail
                    imageUrl={p.imageUrl}
                    name={p.name}
                    sizeClass="w-16 h-16"
                    roundedClass="rounded-lg"
                    iconSize={20}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-wider text-[var(--text-dim)]">
                      <span className="truncate">{p.cat || 'Rod (Ceiling)'}</span>
                      {exceedsCap && (
                        <span className="text-[var(--red)] font-bold whitespace-nowrap shrink-0">
                          Exceeds Raw Cap
                        </span>
                      )}
                    </div>
                    <h4 className="font-semibold text-sm text-[var(--text)] leading-snug line-clamp-2">
                      {p.name}
                    </h4>

                    {/* Clean Unboxed Technical Metadata */}
                    <div className="text-[11px] font-mono text-[var(--text-dim)] tabular-nums leading-relaxed">
                      <span>{stats?.isRawColor ? 'Raw / Unpainted' : p.color}</span>
                      {p.size && <span> · {p.size}</span>}
                      {p.weight && <span> · {p.weight}</span>}
                      {p.gauge && <span> · {p.gauge}</span>}
                    </div>
                  </div>
                </div>

                {/* Footer: Price, Est Margin, Capacity & Cart Stepper */}
                <div className="pt-2.5 border-t border-[var(--steel-line)]/60 space-y-1.5 font-mono">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-base font-bold tabular-nums text-[var(--yellow)]">
                      {fmt(p.price)}
                    </span>
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        marginPct >= 15
                          ? 'text-[var(--green)]'
                          : marginPct >= 5
                          ? 'text-[var(--text-dim)]'
                          : 'text-[var(--red)]'
                      }`}
                      title={`Est. material + labour cost: ${fmt(stats?.totalUnitCost ?? 0)}`}
                    >
                      {marginPct >= 0 ? '+' : ''}
                      {marginPct.toFixed(0)}% margin
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span className="text-[var(--text-dim)] truncate">
                      {buildCap !== null && buildCap !== undefined ? (
                        <span className={buildCap < 25 || exceedsCap ? 'text-[var(--red)] font-semibold' : ''}>
                          Can build ~{buildCap} pcs
                        </span>
                      ) : (
                        <span>Cost ~{fmt(stats?.totalUnitCost ?? 0)}</span>
                      )}
                    </span>

                    {inCartQty > 0 ? (
                      <div
                        className="inline-flex items-center gap-1 bg-[var(--panel-raised)] border border-[var(--green)]/50 rounded-lg p-0.5 shrink-0"
                        onClick={e => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateCartQty
                              ? onUpdateCartQty(p.id, -tapAddQty, p.color || null, p.size || null)
                              : onAddToCart(p, undefined, undefined, 1)
                          }
                          className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel)] cursor-pointer"
                          title={`Decrease by ${tapAddQty}`}
                        >
                          <Minus size={11} />
                        </button>
                        <span className="px-1.5 text-[11px] font-bold text-[var(--green)] tabular-nums">
                          {inCartQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => onAddToCart(p, undefined, undefined, tapAddQty)}
                          className="w-5 h-5 rounded flex items-center justify-center text-[var(--text-dim)] hover:text-[var(--yellow)] hover:bg-[var(--panel)] cursor-pointer"
                          title={`Add +${tapAddQty}`}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                    ) : (
                      <span className="text-[var(--text-dim)] group-hover:text-[var(--yellow)] transition font-semibold whitespace-nowrap shrink-0">
                        + Add {tapAddQty > 1 ? `${tapAddQty} pcs` : 'to Order'}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Add Product Card */}
          <button
            type="button"
            onClick={handleOpenAdd}
            className="border-2 border-dashed border-[var(--steel-line)] hover:border-[var(--yellow)] rounded-xl p-4 flex flex-col items-center justify-center gap-2 text-[var(--text-dim)] hover:text-[var(--yellow)] min-h-[175px] transition cursor-pointer"
          >
            <div className="w-9 h-9 rounded-full bg-[var(--panel-raised)] flex items-center justify-center border border-[var(--steel-line)]">
              <Plus size={18} />
            </div>
            <span className="font-mono text-xs font-bold uppercase tracking-wider">Add Rod Product</span>
            <span className="text-[11px] font-mono text-[var(--text-dim)] text-center">
              Define size, gauge, colour & raw BOM
            </span>
          </button>
        </div>
      ) : (
        /* High-Density Specification & Rate Table */
        <div className="bg-[var(--panel)] border border-[var(--steel-line)] rounded-xl overflow-hidden ledger-card-shell p-2 sm:p-0">
          <div className="overflow-x-auto max-w-full">
            <table className="w-full text-left border-collapse font-mono text-xs sm:min-w-[740px] ledger-responsive-table">
              <thead>
                <tr className="bg-[var(--panel-raised)] border-b border-[var(--steel-line)] text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                  <th className="py-2.5 px-3">Model / Category</th>
                  <th className="py-2.5 px-3">Specs & Finish</th>
                  <th className="py-2.5 px-3 text-right">Sale Rate</th>
                  <th className="py-2.5 px-3 text-right">Est. Cost</th>
                  <th className="py-2.5 px-3 text-right">Unit Profit</th>
                  <th className="py-2.5 px-3 text-right">Raw Cap</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--steel-line)]/60">
                {filteredProducts.map(p => {
                  const stats = computeAnalytics.get(p.id);
                  const inCartQty = cartQtyById.get(p.id) || 0;
                  const marginPct = stats?.marginPercent ?? 0;

                  return (
                    <tr
                      key={p.id}
                      onClick={() => onAddToCart(p, undefined, undefined, tapAddQty)}
                      className={`hover:bg-[var(--panel-raised)]/50 cursor-pointer transition-colors ${
                        inCartQty > 0 ? 'bg-[var(--green)]/5' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3" data-label="Model / Category" data-card-role="primary">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ProductThumbnail
                            imageUrl={p.imageUrl}
                            name={p.name}
                            sizeClass="w-10 h-10"
                            roundedClass="rounded-lg"
                            iconSize={16}
                          />
                          <div className="min-w-0">
                            <div className="font-sans font-semibold text-xs text-[var(--text)] truncate">
                              {p.name}
                            </div>
                            <div className="text-[10px] text-[var(--text-dim)] flex items-center gap-2 flex-wrap mt-0.5">
                              <span>{p.cat || 'Rod (Ceiling)'}</span>
                              {inCartQty > 0 && (
                                <span
                                  className="inline-flex items-center gap-1 bg-[var(--panel-raised)] border border-[var(--green)]/40 rounded px-1 py-0.5 tabular-nums"
                                  onClick={e => e.stopPropagation()}
                                >
                                  {onUpdateCartQty && (
                                    <button
                                      type="button"
                                      onClick={() => onUpdateCartQty(p.id, -tapAddQty, p.color || null, p.size || null)}
                                      className="hover:text-[var(--text)] cursor-pointer"
                                      title={`-${tapAddQty}`}
                                    >
                                      <Minus size={10} />
                                    </button>
                                  )}
                                  <span className="text-[var(--green)] font-bold">
                                    In Cart: {inCartQty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => onAddToCart(p, undefined, undefined, tapAddQty)}
                                    className="hover:text-[var(--yellow)] cursor-pointer"
                                    title={`+${tapAddQty}`}
                                  >
                                    <Plus size={10} />
                                  </button>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-[11px] text-[var(--text-dim)] tabular-nums" data-label="Specs & Finish" data-card-role="detail">
                        <div>
                          {p.size || '—'} · {p.weight || '—'}
                          {p.gauge ? ` · ${p.gauge}` : ''}
                        </div>
                        <div className="text-[10px]">
                          {stats?.isRawColor ? 'Raw / Unpainted' : p.color}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-bold tabular-nums text-[var(--yellow)] whitespace-nowrap" data-label="Sale Rate" data-card-role="metric">
                        <span>{fmt(p.price)}</span>
                      </td>

                      <td className="py-2.5 px-3 text-right tabular-nums text-[var(--text-dim)] whitespace-nowrap" data-label="Est. Cost" data-card-role="metric">
                        <span>{fmt(stats?.totalUnitCost ?? 0)}</span>
                      </td>

                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap" data-label="Unit Profit" data-card-role="metric">
                        <span className="inline-flex items-center gap-1">
                          <span
                            className={`font-semibold ${
                              (stats?.unitProfit ?? 0) >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
                            }`}
                          >
                            {fmt(stats?.unitProfit ?? 0)}
                          </span>
                          <span className="text-[10px] text-[var(--text-dim)]">
                            ({marginPct.toFixed(0)}%)
                          </span>
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap" data-label="Raw Cap" data-card-role="metric">
                        {stats?.buildableUnits !== null && stats?.buildableUnits !== undefined ? (
                          <span
                            className={
                              stats.buildableUnits < 25 ? 'text-[var(--red)] font-bold' : 'text-[var(--text)]'
                            }
                          >
                            ~{stats.buildableUnits} pcs
                          </span>
                        ) : (
                          <span className="text-[var(--text-dim)]">No BOM</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right whitespace-nowrap" data-label="Actions" data-card-role="actions">
                        <div className="inline-flex items-center gap-1" onClick={e => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => setBomInspectProduct(p)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                            title="Inspect BOM & Margin"
                          >
                            <Eye size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={e => handleOpenQuickOrder(p, e)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                            title="Quick order with quantity & finish"
                          >
                            <ShoppingCart size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={e => handleOpenClone(p, e)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                            title="Clone variant"
                          >
                            <Copy size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={e => handleOpenEditWithCamera(p, e)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                            title="Capture product photo with device camera"
                          >
                            <Camera size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={e => handleOpenEdit(p, e)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--yellow)] cursor-pointer"
                            title="Edit model"
                          >
                            <Edit2 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteProduct(p)}
                            className="p-1.5 rounded bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--red)] cursor-pointer"
                            title="Delete model"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-xl bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl my-auto overflow-hidden flex flex-col max-h-[92dvh]">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-[var(--steel-line)] flex items-center justify-between bg-[var(--panel-raised)]/50 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)]">
                  <Layers size={16} />
                </div>
                <div>
                  <h3 className="font-serif font-black text-base sm:text-lg text-[var(--text)]">
                    {editingId ? 'Edit Rod Product & Recipe' : 'Add New Rod Product'}
                  </h3>
                  <p className="text-[11px] font-mono text-[var(--text-dim)]">
                    Configure specifications, category & raw material BOM deduction
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={closeProductModal}
                className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] hover:bg-[var(--panel-raised)] transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4 font-mono text-xs overflow-y-auto overscroll-y-contain flex-1 min-h-0">
              {/* Product Photo & Camera Capture */}
              <div className="rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] p-3 space-y-3">
                <div className="flex items-start gap-3">
                  <ProductThumbnail
                    imageUrl={imageUrl}
                    name={name || 'Product preview'}
                    sizeClass="w-20 h-20"
                    roundedClass="rounded-xl"
                    iconSize={24}
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text)]">
                        Product Photo
                      </span>
                      {imageUrl ? (
                        <span className="text-[10px] text-[var(--text-dim)] tabular-nums">
                          ~{estimateDataUrlKb(imageUrl)} KB JPEG
                        </span>
                      ) : (
                        <span className="text-[10px] text-[var(--text-dim)]">
                          Optional catalog thumbnail
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => (isCameraActive ? stopCamera() : handleStartLiveCamera())}
                        disabled={isProcessingImage}
                        className="px-2.5 py-2 rounded-lg bg-[var(--yellow)] text-black font-bold text-[11px] hover:opacity-90 transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Camera size={13} />
                        <span>{isCameraActive ? 'Close Camera' : 'Live Camera'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => cameraFileInputRef.current?.click()}
                        disabled={isProcessingImage}
                        className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] text-[11px] font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Camera size={13} />
                        <span>Take Photo</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => galleryFileInputRef.current?.click()}
                        disabled={isProcessingImage}
                        className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--text)] hover:border-[var(--yellow)] text-[11px] font-semibold transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Upload size={13} />
                        <span>{isProcessingImage ? 'Processing…' : 'Upload'}</span>
                      </button>

                      {imageUrl && (
                        <button
                          type="button"
                          onClick={() => {
                            setImageUrl(undefined);
                            setImageError(null);
                          }}
                          className="px-2.5 py-2 rounded-lg bg-[var(--panel)] border border-[var(--steel-line)] text-[var(--red)] hover:border-[var(--red)] text-[11px] font-semibold transition flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 size={12} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>

                    <input
                      ref={cameraFileInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleProductImageFileChange}
                      className="hidden"
                    />
                    <input
                      ref={galleryFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleProductImageFileChange}
                      className="hidden"
                    />
                  </div>
                </div>

                {isCameraActive && (
                  <div className="space-y-2 pt-2 border-t border-[var(--steel-line)]">
                    <div className="relative w-full aspect-video max-h-56 rounded-xl overflow-hidden bg-black border border-[var(--steel-line)]">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-3 py-1.5 rounded-lg border border-[var(--steel-line)] text-[11px] text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleCaptureCameraFrame}
                        className="px-3.5 py-1.5 rounded-lg bg-[var(--yellow)] text-black font-bold text-[11px] uppercase flex items-center gap-1.5 cursor-pointer"
                      >
                        <Camera size={13} />
                        <span>Capture Photo</span>
                      </button>
                    </div>
                  </div>
                )}

                {imageError && (
                  <div className="text-[11px] text-[var(--red)] flex items-center gap-1.5 pt-1">
                    <AlertTriangle size={12} className="shrink-0" />
                    <span>{imageError}</span>
                  </div>
                )}
              </div>

              {/* Product Name & Auto-Suggest */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[var(--text-dim)] uppercase tracking-wider text-[11px] font-bold">
                    Product Name
                  </label>
                  <button
                    type="button"
                    onClick={handleAutoSuggestName}
                    className="text-[10px] text-[var(--yellow)] hover:underline flex items-center gap-1 cursor-pointer transition"
                    title="Auto-generate name based on category, size, and finish"
                  >
                    <Sparkles size={11} />
                    <span>Auto-Suggest Name</span>
                  </button>
                </div>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="e.g. Ceiling-Fan-Rod-18-Deluxe"
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3.5 py-2.5 text-sm text-[var(--text)] focus:outline-none transition"
                />
              </div>

              {/* Category & Price Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-dim)] uppercase tracking-wider text-[11px] font-bold mb-1">
                    Rod Category
                  </label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value)}
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2.5 text-xs text-[var(--text)] focus:outline-none transition"
                  >
                    {STANDARD_CATEGORIES.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                    {!STANDARD_CATEGORIES.includes(category) && category && (
                      <option value={category}>{category}</option>
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-[var(--text-dim)] uppercase tracking-wider text-[11px] font-bold mb-1">
                    Sale Price (PKR / Rs)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--yellow)] font-bold text-xs">
                      Rs.
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={price}
                      onChange={e => setPrice(e.target.value)}
                      placeholder="380"
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl pl-12 pr-3.5 py-2.5 text-sm font-bold tabular-nums text-[var(--text)] focus:outline-none transition"
                    />
                  </div>
                </div>
              </div>

              {/* Color Selection */}
              <div>
                <div className="flex items-center justify-between mb-1 gap-2">
                  <label className="block text-[var(--text-dim)] uppercase tracking-wider text-[11px] font-bold">
                    Colour / Surface Finish
                  </label>
                  <span className="text-[10px] text-[var(--text-dim)] font-sans">
                    Raw unpainted or powder-coated finish
                  </span>
                </div>

                <select
                  value={color}
                  onChange={e => setColor(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2.5 text-xs text-[var(--text)] focus:outline-none transition"
                >
                  {colorOptions.map(c => (
                    <option key={c} value={c}>
                      {c === DEFAULT_NONE_COLOR ? 'None (Without Colour / Raw Steel Rod)' : c}
                    </option>
                  ))}
                  <option value="Other">Other Custom Colour…</option>
                </select>

                {color === DEFAULT_NONE_COLOR && (
                  <div className="mt-1.5 p-2 rounded-lg bg-[var(--panel-raised)] border border-[var(--steel-line)] text-[10px] text-[var(--text-dim)] flex items-center gap-1.5">
                    <CheckCircle2 size={12} className="text-[var(--green)] shrink-0" />
                    <span>Raw Unpainted Finish: Can be supplied directly or logged into Paint Ledger for coating.</span>
                  </div>
                )}

                {color === 'Other' && (
                  <div className="mt-2">
                    <input
                      type="text"
                      required
                      value={customColor}
                      onChange={e => setCustomColor(e.target.value)}
                      placeholder="Type custom colour or finish name (e.g. Copper Bronze)..."
                      className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Ready Product Size & Standard Presets */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[var(--text-dim)] uppercase tracking-wider text-[11px] font-bold">
                    Ready Product Size (Rod Length)
                  </label>
                  <span className="text-[10px] text-[var(--text-dim)]">Standard Fan Rod Specs</span>
                </div>

                <input
                  type="text"
                  required
                  value={size}
                  onChange={e => setSize(e.target.value)}
                  placeholder='e.g. R/12", R/18", 24 inch'
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] focus:outline-none font-bold"
                />

                <div className="flex items-center gap-1.5 flex-wrap mt-2">
                  <span className="text-[10px] text-[var(--text-dim)] mr-1">Presets:</span>
                  {sizePresets.map(preset => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSize(preset)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-mono border transition cursor-pointer ${
                        size === preset
                          ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                          : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)] hover:border-[var(--yellow)]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Weight & Pipe Gauge Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[var(--text-dim)] uppercase tracking-wider text-[11px] font-bold mb-1">
                    Ready Product Weight
                  </label>
                  <input
                    type="text"
                    value={weight}
                    onChange={e => setWeight(e.target.value)}
                    placeholder="0.85 kg"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] focus:outline-none"
                  />
                  <div className="flex items-center gap-1 flex-wrap mt-1.5">
                    {weightPresets.slice(0, 6).map(wPreset => (
                      <button
                        key={wPreset}
                        type="button"
                        onClick={() => setWeight(wPreset)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition cursor-pointer ${
                          weight === wPreset
                            ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                            : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        {wPreset}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[var(--text-dim)] uppercase tracking-wider text-[11px] font-bold mb-1">
                    Pipe Gauge (Wall Thickness)
                  </label>
                  <input
                    type="text"
                    value={gauge}
                    onChange={e => setGauge(e.target.value)}
                    placeholder="16 Gauge"
                    className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] focus:border-[var(--yellow)] rounded-xl px-3 py-2 text-xs text-[var(--text)] focus:outline-none"
                  />
                  <div className="flex items-center gap-1 flex-wrap mt-1.5">
                    {STANDARD_GAUGES.map(gPreset => (
                      <button
                        key={gPreset}
                        type="button"
                        onClick={() => setGauge(gPreset)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono border transition cursor-pointer ${
                          gauge === gPreset
                            ? 'bg-[var(--yellow)] text-black border-[var(--yellow)] font-bold'
                            : 'bg-[var(--panel-raised)] border-[var(--steel-line)] text-[var(--text-dim)] hover:text-[var(--text)]'
                        }`}
                      >
                        {gPreset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Live Unit Economics Strip */}
              <div className="rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">BOM Material</div>
                  <div className="font-bold text-[var(--text)]">{fmt(modalEconomics.materialCost)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">Machining & Coat</div>
                  <div className="font-bold text-[var(--text)]">{fmt(modalEconomics.overhead)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">Est. Net Profit</div>
                  <div
                    className={`font-bold ${
                      modalEconomics.estProfit >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
                    }`}
                  >
                    {fmt(modalEconomics.estProfit)} ({modalEconomics.marginPct.toFixed(0)}%)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">Raw Stock Cap</div>
                  <div className="font-bold text-[var(--yellow)]">
                    {modalEconomics.maxBuildable !== null ? `~${modalEconomics.maxBuildable} pcs` : '—'}
                  </div>
                </div>
              </div>

              {/* RAW MATERIAL RECIPE (BOM) SECTION */}
              <div className="pt-3 border-t border-[var(--steel-line)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold uppercase tracking-wider text-[var(--yellow)] text-xs flex items-center gap-1.5">
                      <Layers size={13} />
                      Raw Material Recipe (Per Unit)
                    </span>
                    <p className="text-[10px] text-[var(--text-dim)]">
                      Deducted automatically from inventory when orders are confirmed.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddRecipeRow}
                    className="px-2.5 py-1 rounded-lg bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 text-[var(--yellow)] hover:bg-[var(--yellow)]/25 text-xs font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus size={12} />
                    <span>Add Material</span>
                  </button>
                </div>

                {recipe.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-[var(--steel-line)] text-center text-[var(--text-dim)] text-xs">
                    No raw materials linked yet. Click "+ Add Material" to link stock items from inventory.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                    {recipe.map((r, i) => {
                      const matchedStockItem = availableRawMaterials.find(m => m.name === r.material);
                      const isWeightBased =
                        r.weightPerUnit !== undefined || (matchedStockItem?.unit === 'kg' && r.itemsPerUnit === undefined);

                      const availableStockLabel = matchedStockItem
                        ? matchedStockItem.unit === 'kg'
                          ? `${matchedStockItem.availableWeight ?? 0} kg in stock`
                          : `${matchedStockItem.availableQty ?? 0} pcs in stock`
                        : 'Custom material';

                      const capacityCount = matchedStockItem
                        ? isWeightBased && (r.weightPerUnit || 0) > 0
                          ? Math.floor((matchedStockItem.availableWeight ?? 0) / (r.weightPerUnit || 1))
                          : !isWeightBased && (r.itemsPerUnit || 0) > 0
                          ? Math.floor((matchedStockItem.availableQty ?? 0) / (r.itemsPerUnit || 1))
                          : 0
                        : null;

                      return (
                        <div
                          key={i}
                          className="p-3 rounded-xl bg-[var(--panel-raised)] border border-[var(--steel-line)] space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <div className="flex-1 min-w-0">
                              <select
                                value={r.material}
                                onChange={e => handleRecipeMaterialChange(i, e.target.value)}
                                className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none truncate"
                              >
                                {availableRawMaterials.map(mat => (
                                  <option key={mat.name} value={mat.name}>
                                    {mat.name} — (
                                    {mat.unit === 'pcs'
                                      ? `${mat.availableQty ?? 0} pcs`
                                      : `${mat.availableWeight ?? 0} kg`}{' '}
                                    in stock)
                                  </option>
                                ))}
                                {!availableRawMaterials.some(m => m.name === r.material) && (
                                  <option value={r.material}>{r.material} (Custom)</option>
                                )}
                              </select>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleToggleUnitMode(i)}
                              className="px-2 py-1 rounded bg-[var(--panel)] border border-[var(--steel-line)] text-[10px] font-bold text-[var(--yellow)] hover:border-[var(--yellow)] transition cursor-pointer shrink-0"
                              title="Switch between Weight (kg) and Piece (pcs) deduction"
                            >
                              {isWeightBased ? 'KG' : 'PCS'}
                            </button>

                            <div className="w-28 shrink-0">
                              {isWeightBased ? (
                                <div className="relative">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0.01"
                                    value={r.weightPerUnit ?? ''}
                                    onChange={e =>
                                      handleRecipeValueChange(i, 'weightPerUnit', parseFloat(e.target.value) || 0)
                                    }
                                    placeholder="0.85"
                                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg pl-2 pr-6 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none font-bold tabular-nums"
                                  />
                                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-[var(--text-dim)]">
                                    kg
                                  </span>
                                </div>
                              ) : (
                                <div className="relative">
                                  <input
                                    type="number"
                                    step="1"
                                    min="1"
                                    value={r.itemsPerUnit ?? ''}
                                    onChange={e =>
                                      handleRecipeValueChange(i, 'itemsPerUnit', parseInt(e.target.value, 10) || 0)
                                    }
                                    placeholder="1"
                                    className="w-full bg-[var(--panel)] border border-[var(--steel-line)] rounded-lg pl-2 pr-7 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none font-bold tabular-nums"
                                  />
                                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-[var(--text-dim)]">
                                    pcs
                                  </span>
                                </div>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveRecipeRow(i)}
                              className="p-1.5 text-[var(--text-dim)] hover:text-[var(--red)] hover:bg-[var(--red)]/10 rounded-lg transition cursor-pointer shrink-0"
                              title="Remove raw material from BOM"
                            >
                              <X size={13} />
                            </button>
                          </div>

                          <div className="flex items-center justify-between text-[10px] text-[var(--text-dim)] px-1 tabular-nums">
                            <span>
                              True Stock: <strong className="text-[var(--text)]">{availableStockLabel}</strong>
                            </span>
                            {capacityCount !== null && (
                              <span className="text-[var(--yellow)] font-semibold">
                                Capacity: ~{capacityCount} rods
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex gap-3 pt-3 border-t border-[var(--steel-line)] shrink-0">
                <button
                  type="button"
                  onClick={closeProductModal}
                  className="flex-1 py-2.5 rounded-xl border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  className="flex-2 py-2.5 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs uppercase shadow-lg hover:opacity-90 active:scale-[0.98] transition flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <CheckCircle2 size={15} />
                  <span>{editingId ? 'Update Rod Product' : 'Save Rod Product'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BOM & Unit Margin Inspector Modal */}
      {bomInspectProduct && inspectStats && (
        <div
          onClick={() => setBomInspectProduct(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 font-mono overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl shadow-2xl"
          >
            <div className="p-4 border-b border-[var(--steel-line)] flex items-start justify-between gap-3 bg-[var(--panel-raised)]/50">
              <div className="flex items-start gap-3 min-w-0">
                {bomInspectProduct.imageUrl && (
                  <ProductThumbnail
                    imageUrl={bomInspectProduct.imageUrl}
                    name={bomInspectProduct.name}
                    sizeClass="w-12 h-12"
                    roundedClass="rounded-xl"
                    iconSize={18}
                  />
                )}
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
                    BOM Breakdown & Unit Economics
                  </div>
                  <h3 className="font-serif font-black text-lg text-[var(--text)] mt-0.5 truncate">
                    {bomInspectProduct.name}
                  </h3>
                  <div className="text-[11px] text-[var(--text-dim)] mt-0.5 tabular-nums">
                    {bomInspectProduct.cat} · {bomInspectProduct.size || '—'} ·{' '}
                    {bomInspectProduct.weight || '—'} · {bomInspectProduct.gauge || 'Standard Gauge'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBomInspectProduct(null)}
                className="p-1.5 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-xl p-3 tabular-nums">
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">Sale Rate</div>
                  <div className="font-bold text-[var(--yellow)]">{fmt(bomInspectProduct.price)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">Materials</div>
                  <div className="font-bold text-[var(--text)]">{fmt(inspectStats.materialCost)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">Overhead</div>
                  <div className="font-bold text-[var(--text)]">{fmt(inspectStats.overheadCost)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-[var(--text-dim)]">Net Profit</div>
                  <div
                    className={`font-bold ${
                      inspectStats.unitProfit >= 0 ? 'text-[var(--green)]' : 'text-[var(--red)]'
                    }`}
                  >
                    {fmt(inspectStats.unitProfit)} ({inspectStats.marginPercent.toFixed(1)}%)
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[var(--text-dim)] font-bold">
                  <span>Bill of Materials (Per Rod)</span>
                  {inspectStats.buildableUnits !== null && (
                    <span className="text-[var(--yellow)] normal-case">
                      Buildable Capacity: ~{inspectStats.buildableUnits} pcs
                      {inspectStats.bottleneckMaterial ? ` (limit: ${inspectStats.bottleneckMaterial})` : ''}
                    </span>
                  )}
                </div>

                {inspectStats.recipeDetails.length === 0 ? (
                  <div className="p-3 rounded-xl border border-dashed border-[var(--steel-line)] text-[var(--text-dim)] text-center">
                    No explicit BOM linked — cost estimated from product weight specification.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--steel-line)]/60 border border-[var(--steel-line)] rounded-xl overflow-hidden">
                    {inspectStats.recipeDetails.map((row, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-[var(--panel-raised)]/40 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--text)] truncate">{row.material}</div>
                          <div className="text-[10px] text-[var(--text-dim)]">
                            Stock: {row.availableLabel}
                            {row.capacity !== null ? ` · Supports ~${row.capacity} rods` : ''}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-bold text-[var(--text)]">{row.usageLabel}</div>
                          <div className="text-[10px] text-[var(--text-dim)]">~{fmt(row.unitCost)}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-[var(--steel-line)]">
                <button
                  type="button"
                  onClick={e => {
                    const target = bomInspectProduct;
                    setBomInspectProduct(null);
                    handleOpenEdit(target, e);
                  }}
                  className="flex-1 py-2 rounded-xl border border-[var(--steel-line)] hover:border-[var(--yellow)] text-xs font-semibold text-[var(--text)] transition cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Edit2 size={13} />
                  <span>Edit Model & BOM</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onAddToCart(bomInspectProduct);
                    setBomInspectProduct(null);
                  }}
                  className="flex-1 py-2 rounded-xl bg-[var(--yellow)] text-black font-bold text-xs uppercase cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <ShoppingCart size={13} />
                  <span>Add 1 to Order</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Touch-Friendly Quick Quantity, Variant & Weight POS Modal */}
      {quantityModalProduct && (
        <div
          onClick={() => setQuantityModalProduct(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 font-mono overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-md max-w-full max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto overflow-x-hidden break-words bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 sm:p-6 shadow-2xl space-y-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between border-b border-[var(--steel-line)] pb-3">
              <div className="flex items-center gap-3 min-w-0">
                {quantityModalProduct.imageUrl ? (
                  <ProductThumbnail
                    imageUrl={quantityModalProduct.imageUrl}
                    name={quantityModalProduct.name}
                    sizeClass="w-11 h-11"
                    roundedClass="rounded-xl"
                    iconSize={18}
                  />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-[var(--yellow)]/15 border border-[var(--yellow)]/30 flex items-center justify-center text-[var(--yellow)] shrink-0">
                    <ShoppingCart size={20} />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="font-serif font-black text-base text-[var(--text)] line-clamp-1">
                    {quantityModalProduct.name}
                  </h3>
                  <div className="text-xs text-[var(--text-dim)] flex items-center gap-2 flex-wrap tabular-nums">
                    <span>{fmt(quantityModalProduct.price)} / unit</span>
                    {quantityModalProduct.weight && (
                      <span className="text-[var(--yellow)] flex items-center gap-0.5">
                        <Scale size={11} />
                        {quantityModalProduct.weight}
                      </span>
                    )}
                    {quantityModalProduct.gauge && (
                      <span className="flex items-center gap-0.5">
                        <Gauge size={11} />
                        {quantityModalProduct.gauge}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setQuantityModalProduct(null)}
                className="p-1 rounded-lg text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {/* Finish & Size Variant Selectors */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold mb-1">
                  Finish / Colour
                </label>
                <select
                  value={quickOrderColor}
                  onChange={e => setQuickOrderColor(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                >
                  {colorOptions.map(c => (
                    <option key={c} value={c}>
                      {c === DEFAULT_NONE_COLOR ? 'Raw / Unpainted' : c}
                    </option>
                  ))}
                  {!colorOptions.includes(quickOrderColor) && quickOrderColor && (
                    <option value={quickOrderColor}>{quickOrderColor}</option>
                  )}
                </select>
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-[var(--text-dim)] font-bold mb-1">
                  Length / Size
                </label>
                <select
                  value={quickOrderSize}
                  onChange={e => setQuickOrderSize(e.target.value)}
                  className="w-full bg-[var(--panel-raised)] border border-[var(--steel-line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--yellow)] focus:outline-none"
                >
                  {sizePresets.map(s => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                  {!sizePresets.includes(quickOrderSize) && quickOrderSize && (
                    <option value={quickOrderSize}>{quickOrderSize}</option>
                  )}
                </select>
              </div>
            </div>

            {/* Touch Range Slider */}
            <TouchRangeSlider
              value={selectedQtyForProduct}
              min={1}
              max={150}
              step={1}
              unit="pcs"
              label="Select Rod Order Quantity"
              onChange={val => setSelectedQtyForProduct(val)}
              presets={[1, 5, 10, 15, 20, 25, 50, 100]}
              secondaryInfo={(() => {
                const numWeight = quantityModalProduct.weight
                  ? parseFloat(quantityModalProduct.weight.replace(/[^\d.]/g, '')) || 0
                  : 0;
                return numWeight > 0
                  ? `Estimated Weight: ${(selectedQtyForProduct * numWeight).toFixed(1)} kg · Order Subtotal: ${fmt(
                      quantityModalProduct.price * selectedQtyForProduct
                    )}`
                  : `Order Subtotal: ${fmt(quantityModalProduct.price * selectedQtyForProduct)}`;
              })()}
              colorScheme="amber"
            />

            {/* Total Summary & Add Button */}
            <div className="pt-2 border-t border-[var(--steel-line)] space-y-2.5">
              <div className="flex justify-between items-center text-xs tabular-nums">
                <span className="text-[var(--text-dim)]">Cart Add Total:</span>
                <span className="font-bold text-base text-[var(--yellow)]">
                  {fmt(quantityModalProduct.price * selectedQtyForProduct)}
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setQuantityModalProduct(null)}
                  className="flex-1 py-2.5 rounded-xl border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onAddToCart(
                      quantityModalProduct,
                      quickOrderColor || undefined,
                      quickOrderSize || undefined,
                      selectedQtyForProduct
                    );
                    setQuantityModalProduct(null);
                  }}
                  className="flex-2 py-2.5 rounded-xl bg-[var(--yellow)] text-black font-bold uppercase text-xs shadow-lg hover:opacity-90 active:scale-[0.98] transition flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation"
                >
                  <Plus size={14} />
                  <span>Add {selectedQtyForProduct} pcs to Cart</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* In-App Delete Product Confirmation Modal (Replaces native confirm()) */}
      {confirmDeleteProduct && (
        <div
          onClick={() => setConfirmDeleteProduct(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4 font-mono overflow-y-auto"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="w-full max-w-sm max-h-[92dvh] overflow-y-auto overscroll-y-contain my-auto bg-[var(--panel)] border border-[var(--steel-line)] rounded-2xl p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--red)]/15 border border-[var(--red)]/30 flex items-center justify-center text-[var(--red)] shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-serif font-black text-base text-[var(--text)]">
                  Delete Rod Model?
                </h3>
                <p className="text-xs text-[var(--text-dim)] mt-1 leading-relaxed">
                  Move <strong className="text-[var(--text)]">{confirmDeleteProduct.name}</strong> (
                  {fmt(confirmDeleteProduct.price)}) to the Recycle Bin? You can restore it later if needed.
                </p>
              </div>
            </div>

            <div className="flex gap-2 pt-2 border-t border-[var(--steel-line)]">
              <button
                type="button"
                onClick={() => setConfirmDeleteProduct(null)}
                className="flex-1 py-2 rounded-xl border border-[var(--steel-line)] text-xs text-[var(--text-dim)] hover:text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteProduct(confirmDeleteProduct.id);
                  setConfirmDeleteProduct(null);
                }}
                className="flex-1 py-2 rounded-xl bg-[var(--red)] text-white font-bold text-xs uppercase hover:opacity-90 cursor-pointer"
              >
                Move to Bin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
