import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  LayoutDashboard,
  Pill,
  Boxes,
  ShoppingBag,
  FileCheck2,
  Users,
  BarChart3,
  Bell,
  Search,
  LogOut,
  Menu,
  X,
  Plus,
  Pencil,
  Trash2,
  Download,
  Printer,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Package,
  IndianRupee,
  RefreshCw,
  ShieldAlert,
  Upload,
  Eye,
  Clock,
  Ban,
  Check,
  ChevronDown,
  ClipboardList,
} from 'lucide-react';
import type { AppUser, Medicine, OrderStatus } from '../types.ts';
import { apiFetch, getSessionToken } from '../lib/api.ts';
import { useLanguage } from '../lib/i18n.ts';
import { compressImageForScan } from '../lib/imageCompression.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { MedicineImage } from './MedicineImage.tsx';

type AdminTab = 'overview' | 'medicines' | 'inventory' | 'orders' | 'prescriptions' | 'customers' | 'analytics';

interface AdminDashboardProps {
  user: AppUser;
  onSignOut: () => void;
}

interface SalesPoint {
  label: string;
  sales: number;
  orders: number;
}

interface AdminNotification {
  id: string;
  type: 'ORDER' | 'PRESCRIPTION' | 'LOW_STOCK' | 'EXPIRY';
  title: string;
  detail: string;
  createdAt: string;
  severity: 'info' | 'warning' | 'danger';
}

interface OverviewPayload {
  kpis: {
    totalMedicines: number;
    totalOrders: number;
    registeredCustomers: number;
    pendingPrescriptions: number;
    lowStockMedicines: number;
    expiringMedicines: number;
    totalSales: number;
  };
  charts: {
    dailySales: SalesPoint[];
    weeklySales: SalesPoint[];
    monthlySales: SalesPoint[];
    stockByCategory: Array<{ category: string; count: number }>;
  };
  topMedicines: Array<{ medicineName: string; orders: number; quantity: number; revenue: number }>;
  lowStockPreview: Medicine[];
  expiringPreview: Medicine[];
  notifications: AdminNotification[];
}

interface InventoryItem extends Medicine {
  daysToExpiry: number | null;
  inventoryStatus: 'IN_STOCK' | 'LOW_STOCK' | 'EXPIRING_SOON' | 'EXPIRED' | 'OUT_OF_STOCK';
}

interface AdminOrderRow {
  id: number;
  orderCode: string;
  patientId: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  medicineId: number | null;
  prescriptionId: number | null;
  medicineName: string;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  status: OrderStatus;
  pharmacyPartner: string;
  notes: string | null;
  createdAt: string;
}

interface AdminRxRow {
  id: number;
  patientId: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  medicineNameSnapshot: string | null;
  fileName: string;
  fileMimeType: string;
  fileSize: number;
  fileDataUrl: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  doctorNotes: string | null;
  issuedSummary: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

interface AdminCustomerRow {
  id: number;
  name: string;
  email: string;
  username: string | null;
  phone: string | null;
  status: 'ACTIVE' | 'SUSPENDED';
  emailVerified: boolean;
  createdAt: string;
  age: number | null;
  bloodGroup: string | null;
  totalOrders: number;
  totalSpent: number;
  prescriptionCount: number;
  orderHistory: Array<{
    id: number;
    orderCode: string;
    medicineName: string;
    totalAmount: number;
    status: string;
    createdAt: string;
  }>;
}

interface AuditLogRow {
  id: number;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string | null;
  createdAt: string;
}

const ORDER_STATUSES: OrderStatus[] = ['Pending', 'Confirmed', 'Processing', 'Dispatched', 'Delivered', 'Cancelled'];
const DOSAGE_FORMS = ['Tablet', 'Capsule', 'Syrup', 'Inhaler', 'Drops', 'Injection'];

function statusBadgeClasses(status: string): string {
  switch (status) {
    case 'Delivered':
    case 'APPROVED':
    case 'IN_STOCK':
    case 'ACTIVE':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Pending':
    case 'PENDING':
    case 'EXPIRING_SOON':
    case 'LOW_STOCK':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Cancelled':
    case 'REJECTED':
    case 'EXPIRED':
    case 'OUT_OF_STOCK':
    case 'SUSPENDED':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'Confirmed':
    case 'Processing':
    case 'Dispatched':
      return 'bg-teal-50 text-[#0D9488] border-teal-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function SimpleBarChart({ points, valuePrefix = '₹' }: { points: SalesPoint[]; valuePrefix?: string }) {
  const maxVal = Math.max(100, ...points.map((p) => p.sales));
  return (
    <div className="w-full">
      <div className="flex items-end gap-2 sm:gap-3 h-48 pt-6 pb-2 px-1 border-b border-slate-200">
        {points.map((pt) => {
          const pct = Math.max(4, Math.round((pt.sales / maxVal) * 100));
          return (
            <div key={pt.label} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full group">
              <span className="text-[10px] font-semibold text-slate-600 mb-1 truncate max-w-full">
                {pt.sales > 0 ? `${valuePrefix}${pt.sales.toLocaleString('en-IN')}` : '—'}
              </span>
              <div
                className="w-full max-w-[44px] rounded-t-lg bg-gradient-to-t from-[#0D9488] to-teal-400 transition-all group-hover:from-[#0F172A] group-hover:to-[#0D9488]"
                style={{ height: `${pt.sales > 0 ? pct : 6}%` }}
                title={`${pt.label}: ${valuePrefix}${pt.sales} (${pt.orders} orders)`}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-2 sm:gap-3 pt-2 px-1">
        {points.map((pt) => (
          <div key={pt.label} className="flex-1 min-w-0 text-center">
            <p className="text-[10px] sm:text-[11px] font-medium text-slate-500 truncate">{pt.label}</p>
            <p className="text-[10px] text-slate-400">{pt.orders} ord</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminDashboard({ user, onSignOut }: AdminDashboardProps) {
  const { language, setLanguage } = useLanguage();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Live DB states
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [prescriptions, setPrescriptions] = useState<AdminRxRow[]>([]);
  const [customers, setCustomers] = useState<AdminCustomerRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  // Medicine filters & modal
  const [medCategory, setMedCategory] = useState('ALL');
  const [medSort, setMedSort] = useState('name_asc');
  const [medModalOpen, setMedModalOpen] = useState(false);
  const [editingMed, setEditingMed] = useState<Medicine | null>(null);
  const [deleteMedConfirm, setDeleteMedConfirm] = useState<Medicine | null>(null);
  const medImgInputRef = useRef<HTMLInputElement>(null);
  const [medForm, setMedForm] = useState({
    name: '',
    genericName: '',
    activeIngredient: '',
    category: 'Analgesic',
    dosageForm: 'Tablet',
    strength: '500mg',
    manufacturer: '',
    usedFor: '',
    price: '120',
    stockQuantity: '50',
    lowStockThreshold: '10',
    expiryDate: '',
    isRxRequired: false,
    imageUrl: '',
  });

  // Order filter
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');

  // Prescription review modal
  const [rxStatusFilter, setRxStatusFilter] = useState('ALL');
  const [reviewRx, setReviewRx] = useState<AdminRxRow | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');

  // Customer order history drawer/modal
  const [selectedCustomer, setSelectedCustomer] = useState<AdminCustomerRow | null>(null);

  // Inventory inline editing drafts
  const [stockDrafts, setStockDrafts] = useState<Record<number, { stock: string; expiry: string }>>({});

  // Analytics view mode & Print PDF preview modal
  const [salesRange, setSalesRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  const loadAllData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, meds, inv, ord, rx, cust, logs] = await Promise.all([
        apiFetch<OverviewPayload>('/api/admin/overview'),
        apiFetch<{ medicines: Medicine[] }>('/api/admin/medicines'),
        apiFetch<{ items: InventoryItem[] }>('/api/admin/inventory'),
        apiFetch<{ orders: AdminOrderRow[] }>('/api/admin/orders'),
        apiFetch<{ prescriptions: AdminRxRow[] }>('/api/admin/prescriptions'),
        apiFetch<{ customers: AdminCustomerRow[] }>('/api/admin/customers'),
        apiFetch<{ logs: AuditLogRow[] }>('/api/admin/audit-logs'),
      ]);
      setOverview(ov);
      setMedicines(meds.medicines);
      setInventory(inv.items);
      setOrders(ord.orders);
      setPrescriptions(rx.prescriptions);
      setCustomers(cust.customers);
      setAuditLogs(logs.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin workspace.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  const categories = useMemo(
    () => ['ALL', ...Array.from(new Set(medicines.map((m) => m.category))).sort()],
    [medicines],
  );

  const filteredMedicines = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    let list = [...medicines];
    if (medCategory !== 'ALL') list = list.filter((m) => m.category === medCategory);
    if (q) {
      list = list.filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.manufacturer.toLowerCase().includes(q) ||
          m.genericName.toLowerCase().includes(q),
      );
    }
    list.sort((a, b) => {
      if (medSort === 'price_desc') return (b.price ?? 0) - (a.price ?? 0);
      if (medSort === 'price_asc') return (a.price ?? 0) - (b.price ?? 0);
      if (medSort === 'stock_asc') return (a.stockQuantity ?? 0) - (b.stockQuantity ?? 0);
      if (medSort === 'expiry_asc') return (a.expiryDate || '9999').localeCompare(b.expiryDate || '9999');
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [medicines, medCategory, globalSearch, medSort]);

  const filteredOrders = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (orderStatusFilter !== 'ALL' && o.status !== orderStatusFilter) return false;
      if (!q) return true;
      return (
        o.orderCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        o.medicineName.toLowerCase().includes(q)
      );
    });
  }, [orders, orderStatusFilter, globalSearch]);

  const filteredPrescriptions = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return prescriptions.filter((r) => {
      if (rxStatusFilter !== 'ALL' && r.status !== rxStatusFilter) return false;
      if (!q) return true;
      return (
        r.customerName.toLowerCase().includes(q) ||
        r.customerEmail.toLowerCase().includes(q) ||
        (r.medicineNameSnapshot || '').toLowerCase().includes(q) ||
        r.fileName.toLowerCase().includes(q)
      );
    });
  }, [prescriptions, rxStatusFilter, globalSearch]);

  const filteredCustomers = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.username || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q),
    );
  }, [customers, globalSearch]);

  const openAddMedicine = () => {
    setEditingMed(null);
    setMedForm({
      name: '',
      genericName: '',
      activeIngredient: '',
      category: 'Analgesic',
      dosageForm: 'Tablet',
      strength: '500mg',
      manufacturer: '',
      usedFor: '',
      price: '120',
      stockQuantity: '50',
      lowStockThreshold: '10',
      expiryDate: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
      isRxRequired: false,
      imageUrl: '',
    });
    setMedModalOpen(true);
  };

  const openEditMedicine = (m: Medicine) => {
    setEditingMed(m);
    setMedForm({
      name: m.name,
      genericName: m.genericName,
      activeIngredient: m.activeIngredient,
      category: m.category,
      dosageForm: m.dosageForm,
      strength: m.strength,
      manufacturer: m.manufacturer,
      usedFor: m.usedFor,
      price: String(m.price ?? 120),
      stockQuantity: String(m.stockQuantity ?? 50),
      lowStockThreshold: String(m.lowStockThreshold ?? 10),
      expiryDate: m.expiryDate || '',
      isRxRequired: m.isRxRequired,
      imageUrl: m.imageUrl || '',
    });
    setMedModalOpen(true);
  };

  const handleMedImagePicked = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageForScan(file, { maxDimension: 640, maxBytes: 220 * 1024 });
      setMedForm((prev) => ({ ...prev, imageUrl: compressed.dataUrl }));
    } catch {
      showToast('Could not read medicine image file.');
    }
  };

  const handleSaveMedicine = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...medForm,
        price: Number(medForm.price),
        stockQuantity: Number(medForm.stockQuantity),
        lowStockThreshold: Number(medForm.lowStockThreshold),
      };
      if (editingMed) {
        await apiFetch(`/api/admin/medicines/${editingMed.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast(`Updated ${medForm.name}`);
      } else {
        await apiFetch('/api/admin/medicines', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`Added ${medForm.name}`);
      }
      setMedModalOpen(false);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save medicine.');
    }
  };

  const handleDeleteMedicine = async () => {
    if (!deleteMedConfirm) return;
    try {
      await apiFetch(`/api/admin/medicines/${deleteMedConfirm.id}`, { method: 'DELETE' });
      showToast(`Deleted ${deleteMedConfirm.name}`);
      setDeleteMedConfirm(null);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not delete medicine.');
    }
  };

  const handleUpdateInventory = async (item: InventoryItem) => {
    const draft = stockDrafts[item.id];
    const nextStock = draft ? Number(draft.stock) : item.stockQuantity ?? 0;
    const nextExpiry = draft ? draft.expiry : item.expiryDate ?? '';
    try {
      await apiFetch(`/api/admin/inventory/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ stockQuantity: nextStock, expiryDate: nextExpiry || undefined }),
      });
      showToast(`Updated stock for ${item.name}`);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update stock.');
    }
  };

  const handleUpdateOrderStatus = async (orderId: number, status: OrderStatus) => {
    try {
      await apiFetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
      showToast(`Order marked ${status}`);
      void loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update order status.');
    }
  };

  const handleReviewPrescription = async (status: 'APPROVED' | 'REJECTED') => {
    if (!reviewRx) return;
    try {
      await apiFetch(`/api/admin/prescriptions/${reviewRx.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, doctorNotes: reviewNotes }),
      });
      showToast(`Prescription ${status === 'APPROVED' ? 'approved' : 'rejected'}.`);
      setReviewRx(null);
      setReviewNotes('');
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to review prescription.');
    }
  };

  const handleToggleCustomerStatus = async (c: AdminCustomerRow) => {
    const nextStatus = c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    try {
      await apiFetch(`/api/admin/customers/${c.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      showToast(`${c.name} marked ${nextStatus}`);
      await loadAllData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update customer status.');
    }
  };

  const handleExportCsv = async (type: 'inventory' | 'orders' | 'sales') => {
    try {
      const token = getSessionToken();
      const res = await fetch(`/api/admin/reports/export?type=${type}&format=csv`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error('Export failed.');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medibridge-${type}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`Exported ${type} CSV report.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not export CSV.');
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'medicines', label: 'Medicines', icon: Pill },
    {
      id: 'inventory',
      label: 'Inventory',
      icon: Boxes,
      badge: (overview?.kpis.lowStockMedicines ?? 0) + (overview?.kpis.expiringMedicines ?? 0),
    },
    { id: 'orders', label: 'Orders', icon: ShoppingBag, badge: orders.filter((o) => o.status === 'Pending').length },
    { id: 'prescriptions', label: 'Prescriptions', icon: FileCheck2, badge: overview?.kpis.pendingPrescriptions ?? 0 },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
  ];

  const activeSalesPoints =
    salesRange === 'daily'
      ? overview?.charts.dailySales ?? []
      : salesRange === 'weekly'
        ? overview?.charts.weeklySales ?? []
        : overview?.charts.monthlySales ?? [];

  const renderSidebar = () => (
    <div className="flex h-full flex-col bg-[#0F172A] text-slate-100">
      <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800">
        <BrandLogo sizeClass="h-9 w-9" showWordmark onDark wordmarkClassName="text-base" />
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-400 hover:text-white cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-teal-400">
        Admin Console
      </div>
      <nav className="flex-1 px-3 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all cursor-pointer ${
                active
                  ? 'bg-[#0D9488] text-white shadow-sm'
                  : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
      <div className="p-4 border-t border-slate-800">
        <div className="rounded-xl bg-slate-800/70 p-3 mb-3">
          <p className="text-xs font-semibold text-white truncate">{user.name}</p>
          <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full bg-[#F8FAFC] text-[#0F172A] flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 left-0 z-30">
        {renderSidebar()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 max-w-[80vw] h-full shadow-2xl">{renderSidebar()}</div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 lg:pl-64 flex flex-col">
        {/* Admin Header */}
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold text-[#0F172A] truncate">
                {navItems.find((n) => n.id === tab)?.label ?? 'Admin Dashboard'}
              </h1>
              <p className="hidden sm:block text-[11px] text-slate-500">
                MediBridge Pharmacy Operations &amp; Clinical Oversight
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-1 sm:flex-none justify-end min-w-0">
            <div className="relative hidden md:block w-56 lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search medicines, orders…"
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] pl-9 pr-3 py-1.5 text-xs focus:border-[#0D9488] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => void loadAllData()}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
              title="Refresh data"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((p) => !p);
                  setProfileMenuOpen(false);
                }}
                className="relative rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {(overview?.notifications.length ?? 0) > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                    {overview!.notifications.length}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 bg-white shadow-xl p-3 space-y-2 z-40">
                  <div className="flex items-center justify-between px-1 pb-1 border-b border-slate-100">
                    <span className="text-xs font-bold text-slate-900">Alerts &amp; Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto space-y-1.5">
                    {(overview?.notifications ?? []).length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">All clear — no active alerts.</p>
                    ) : (
                      overview!.notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            if (n.type === 'ORDER') setTab('orders');
                            else if (n.type === 'PRESCRIPTION') setTab('prescriptions');
                            else setTab('inventory');
                          }}
                          className="w-full text-left rounded-xl p-2 hover:bg-slate-50 border border-transparent hover:border-slate-200 cursor-pointer"
                        >
                          <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                            <span
                              className={`h-2 w-2 rounded-full shrink-0 ${
                                n.severity === 'danger'
                                  ? 'bg-red-500'
                                  : n.severity === 'warning'
                                    ? 'bg-amber-500'
                                    : 'bg-[#0D9488]'
                              }`}
                            />
                            <span className="truncate">{n.title}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 pl-3.5 truncate">{n.detail}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="hidden sm:block">
              <LanguageSwitcher value={language} onChange={setLanguage} compact />
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((p) => !p);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white pl-2 pr-2.5 py-1.5 hover:bg-slate-50 cursor-pointer"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#0D9488] text-[11px] font-bold text-white">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </button>
              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-2xl border border-slate-200 bg-white shadow-xl p-2 z-40">
                  <div className="px-2.5 py-2 border-b border-slate-100">
                    <p className="text-xs font-bold text-slate-900 truncate">{user.name}</p>
                    <p className="text-[11px] text-slate-500 truncate">Role: Administrator</p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="mt-1 w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Logout</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Body */}
        <main className="flex-1 p-4 sm:p-6 space-y-6 max-w-[1440px] w-full mx-auto">
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Mobile Search */}
          <div className="relative md:hidden">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Search medicines, orders, customers…"
              className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs focus:border-[#0D9488] focus:outline-none"
            />
          </div>

          {/* ================= TAB 1: OVERVIEW ================= */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3 sm:gap-4">
                {[
                  { label: 'Total Medicines', value: overview?.kpis.totalMedicines ?? 0, icon: Pill, tone: 'text-[#0D9488] bg-teal-50' },
                  { label: 'Total Orders', value: overview?.kpis.totalOrders ?? 0, icon: ShoppingBag, tone: 'text-blue-700 bg-blue-50' },
                  { label: 'Customers', value: overview?.kpis.registeredCustomers ?? 0, icon: Users, tone: 'text-indigo-700 bg-indigo-50' },
                  { label: 'Pending Rx', value: overview?.kpis.pendingPrescriptions ?? 0, icon: FileCheck2, tone: 'text-amber-700 bg-amber-50' },
                  { label: 'Low Stock', value: overview?.kpis.lowStockMedicines ?? 0, icon: AlertTriangle, tone: 'text-red-700 bg-red-50' },
                  { label: 'Expiring ≤30d', value: overview?.kpis.expiringMedicines ?? 0, icon: Clock, tone: 'text-orange-700 bg-orange-50' },
                  { label: 'Total Sales', value: `₹${(overview?.kpis.totalSales ?? 0).toLocaleString('en-IN')}`, icon: IndianRupee, tone: 'text-emerald-700 bg-emerald-50' },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <div key={kpi.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-500 truncate">{kpi.label}</span>
                        <span className={`p-1.5 rounded-lg ${kpi.tone}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      <p className="font-display text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums">
                        {kpi.value}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0F172A]">Sales Overview (Last 7 Days)</h2>
                      <p className="text-xs text-slate-500">Live PostgreSQL orders excluding cancelled</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('analytics')}
                      className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                    >
                      View full reports
                    </button>
                  </div>
                  <SimpleBarChart points={overview?.charts.dailySales ?? []} />
                </div>

                <div className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
                  <h2 className="font-display text-base font-bold text-[#0F172A]">Catalog by Category</h2>
                  <div className="space-y-3">
                    {(overview?.charts.stockByCategory ?? []).map((cat) => {
                      const pct = overview?.kpis.totalMedicines
                        ? Math.round((cat.count / overview.kpis.totalMedicines) * 100)
                        : 0;
                      return (
                        <div key={cat.category} className="space-y-1">
                          <div className="flex justify-between text-xs font-medium">
                            <span className="text-slate-700 truncate">{cat.category}</span>
                            <span className="text-slate-500 tabular-nums">{cat.count} ({pct}%)</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#0D9488]"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#0F172A]">Low Stock &amp; Expiring Soon</h2>
                  <button
                    type="button"
                    onClick={() => setTab('inventory')}
                    className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                  >
                    Manage inventory
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2 pr-3 font-semibold">Medicine</th>
                        <th className="py-2 pr-3 font-semibold">Category</th>
                        <th className="py-2 pr-3 font-semibold">Stock</th>
                        <th className="py-2 pr-3 font-semibold">Expiry Date</th>
                        <th className="py-2 font-semibold">Alert</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[...(overview?.lowStockPreview ?? []), ...(overview?.expiringPreview ?? [])]
                        .filter((m, idx, arr) => arr.findIndex((x) => x.id === m.id) === idx)
                        .slice(0, 8)
                        .map((m) => {
                          const isLow = (m.stockQuantity ?? 0) <= (m.lowStockThreshold ?? 10);
                          return (
                            <tr key={m.id}>
                              <td className="py-2.5 pr-3 font-semibold text-slate-900">{m.name}</td>
                              <td className="py-2.5 pr-3 text-slate-600">{m.category}</td>
                              <td className="py-2.5 pr-3 tabular-nums font-semibold">{m.stockQuantity ?? 0}</td>
                              <td className="py-2.5 pr-3 tabular-nums text-slate-600">{m.expiryDate || '—'}</td>
                              <td className="py-2.5">
                                <span
                                  className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                    isLow ? statusBadgeClasses('LOW_STOCK') : statusBadgeClasses('EXPIRING_SOON')
                                  }`}
                                >
                                  {isLow ? 'Low Stock' : 'Expiring Soon'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 2: MEDICINES CRUD ================= */}
          {tab === 'medicines' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={medCategory}
                    onChange={(e) => setMedCategory(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c === 'ALL' ? 'All Categories' : c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={medSort}
                    onChange={(e) => setMedSort(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium focus:border-[#0D9488] focus:outline-none"
                  >
                    <option value="name_asc">Sort: Name (A–Z)</option>
                    <option value="price_asc">Sort: Price (Low–High)</option>
                    <option value="price_desc">Sort: Price (High–Low)</option>
                    <option value="stock_asc">Sort: Stock (Lowest)</option>
                    <option value="expiry_asc">Sort: Expiry (Soonest)</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={openAddMedicine}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add Medicine</span>
                </button>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Medicine</th>
                        <th className="py-3 px-3 font-semibold">Category</th>
                        <th className="py-3 px-3 font-semibold">Form / Strength</th>
                        <th className="py-3 px-3 font-semibold">Price</th>
                        <th className="py-3 px-3 font-semibold">Stock</th>
                        <th className="py-3 px-3 font-semibold">Expiry</th>
                        <th className="py-3 px-3 font-semibold">Rx</th>
                        <th className="py-3 px-4 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredMedicines.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3 min-w-[200px]">
                              <div className="h-10 w-10 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                                <MedicineImage src={m.imageUrl} alt={m.name} dosageForm={m.dosageForm} className="h-full w-full" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 truncate">{m.name}</p>
                                <p className="text-[11px] text-slate-500 truncate">{m.manufacturer}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-700">{m.category}</td>
                          <td className="py-3 px-3 text-slate-600">{m.dosageForm} · {m.strength}</td>
                          <td className="py-3 px-3 font-semibold tabular-nums">₹{m.price ?? 120}</td>
                          <td className="py-3 px-3 tabular-nums font-semibold">{m.stockQuantity ?? 50}</td>
                          <td className="py-3 px-3 tabular-nums text-slate-600">{m.expiryDate || '—'}</td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                m.isRxRequired ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {m.isRxRequired ? 'Rx' : 'OTC'}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditMedicine(m)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 mr-1.5 cursor-pointer"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteMedConfirm(m)}
                              className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 3: INVENTORY ================= */}
          {tab === 'inventory' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <Package className="h-4 w-4 text-[#0D9488]" />
                  <span>Live stock tracking, expiry monitoring, and inline quantity updates.</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleExportCsv('inventory')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0D9488] px-3.5 py-2 text-xs font-semibold text-[#0D9488] hover:bg-teal-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Inventory CSV</span>
                </button>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Medicine</th>
                        <th className="py-3 px-3 font-semibold">Status</th>
                        <th className="py-3 px-3 font-semibold">Quantity</th>
                        <th className="py-3 px-3 font-semibold">Expiry Date</th>
                        <th className="py-3 px-3 font-semibold">Days Left</th>
                        <th className="py-3 px-4 text-right font-semibold">Save</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {inventory.map((item) => {
                        const draft = stockDrafts[item.id] ?? {
                          stock: String(item.stockQuantity ?? 0),
                          expiry: item.expiryDate || '',
                        };
                        return (
                          <tr key={item.id}>
                            <td className="py-2.5 px-4">
                              <p className="font-bold text-slate-900">{item.name}</p>
                              <p className="text-[11px] text-slate-500">{item.category} · Min {item.lowStockThreshold ?? 10}</p>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClasses(item.inventoryStatus)}`}>
                                {item.inventoryStatus.replace(/_/g, ' ')}
                              </span>
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="number"
                                min={0}
                                value={draft.stock}
                                onChange={(e) =>
                                  setStockDrafts((prev) => ({
                                    ...prev,
                                    [item.id]: { ...draft, stock: e.target.value },
                                  }))
                                }
                                className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs tabular-nums"
                              />
                            </td>
                            <td className="py-2.5 px-3">
                              <input
                                type="date"
                                value={draft.expiry}
                                onChange={(e) =>
                                  setStockDrafts((prev) => ({
                                    ...prev,
                                    [item.id]: { ...draft, expiry: e.target.value },
                                  }))
                                }
                                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                              />
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-slate-600">
                              {item.daysToExpiry === null
                                ? '—'
                                : item.daysToExpiry < 0
                                  ? `${Math.abs(item.daysToExpiry)}d ago`
                                  : `${item.daysToExpiry}d`}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => void handleUpdateInventory(item)}
                                className="rounded-lg bg-[#0D9488] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-700 cursor-pointer"
                              >
                                Update
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 4: ORDERS ================= */}
          {tab === 'orders' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <select
                  value={orderStatusFilter}
                  onChange={(e) => setOrderStatusFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
                >
                  <option value="ALL">All Order Statuses</option>
                  {ORDER_STATUSES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleExportCsv('orders')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#0D9488] px-3.5 py-2 text-xs font-semibold text-[#0D9488] hover:bg-teal-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Orders CSV</span>
                </button>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Order ID</th>
                        <th className="py-3 px-3 font-semibold">Customer</th>
                        <th className="py-3 px-3 font-semibold">Medicine</th>
                        <th className="py-3 px-3 font-semibold">Total</th>
                        <th className="py-3 px-3 font-semibold">Date</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredOrders.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-slate-500">
                            No orders recorded yet. Orders placed by patients automatically appear here.
                          </td>
                        </tr>
                      ) : (
                        filteredOrders.map((o) => (
                          <tr key={o.id}>
                            <td className="py-3 px-4 font-mono font-semibold text-slate-900">{o.orderCode}</td>
                            <td className="py-3 px-3">
                              <p className="font-semibold text-slate-900">{o.customerName}</p>
                              <p className="text-[11px] text-slate-500">{o.customerEmail}</p>
                            </td>
                            <td className="py-3 px-3 text-slate-700">{o.medicineName} × {o.quantity}</td>
                            <td className="py-3 px-3 font-semibold tabular-nums">₹{o.totalAmount}</td>
                            <td className="py-3 px-3 text-slate-500 tabular-nums">
                              {new Date(o.createdAt).toLocaleDateString('en-IN')}
                            </td>
                            <td className="py-3 px-4">
                              <select
                                value={o.status}
                                onChange={(e) => void handleUpdateOrderStatus(o.id, e.target.value as OrderStatus)}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${statusBadgeClasses(o.status)}`}
                              >
                                {ORDER_STATUSES.map((s) => (
                                  <option key={s} value={s}>{s}</option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 5: PRESCRIPTIONS ================= */}
          {tab === 'prescriptions' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              <div className="xl:col-span-8 space-y-4">
                <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setRxStatusFilter(s)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                        rxStatusFilter === s ? 'bg-[#0D9488] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Patient</th>
                          <th className="py-3 px-3 font-semibold">Medicine / File</th>
                          <th className="py-3 px-3 font-semibold">Status</th>
                          <th className="py-3 px-4 text-right font-semibold">Review</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredPrescriptions.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-10 text-center text-slate-500">
                              No prescriptions match this filter.
                            </td>
                          </tr>
                        ) : (
                          filteredPrescriptions.map((r) => (
                            <tr key={r.id}>
                              <td className="py-3 px-4">
                                <p className="font-semibold text-slate-900">{r.customerName}</p>
                                <p className="text-[11px] text-slate-500">{r.customerEmail}</p>
                              </td>
                              <td className="py-3 px-3">
                                <p className="font-semibold text-slate-800">{r.medicineNameSnapshot || 'General Rx'}</p>
                                <p className="text-[11px] text-slate-500 truncate max-w-[200px]">{r.fileName}</p>
                              </td>
                              <td className="py-3 px-3">
                                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClasses(r.status)}`}>
                                  {r.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewRx(r);
                                    setReviewNotes(r.doctorNotes || '');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-[#0F172A] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0D9488] cursor-pointer"
                                >
                                  <Eye className="h-3 w-3" />
                                  Inspect
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Audit History */}
              <div className="xl:col-span-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3 h-fit">
                <div className="flex items-center gap-2">
                  <ClipboardList className="h-4 w-4 text-[#0D9488]" />
                  <h3 className="font-display text-sm font-bold text-[#0F172A]">Admin Audit History</h3>
                </div>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {auditLogs.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">No audit events recorded yet.</p>
                  ) : (
                    auditLogs.slice(0, 20).map((log) => (
                      <div key={log.id} className="rounded-xl border border-slate-100 bg-[#F8FAFC] p-2.5 text-[11px]">
                        <div className="flex justify-between gap-2 font-semibold text-slate-800">
                          <span>{log.action.replace(/_/g, ' ')}</span>
                          <span className="text-slate-400 font-normal">
                            {new Date(log.createdAt).toLocaleDateString('en-IN')}
                          </span>
                        </div>
                        {log.details && <p className="text-slate-600 mt-0.5">{log.details}</p>}
                        <p className="text-slate-400 mt-0.5">{log.adminEmail}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 6: CUSTOMERS ================= */}
          {tab === 'customers' && (
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Customer</th>
                      <th className="py-3 px-3 font-semibold">Username / Phone</th>
                      <th className="py-3 px-3 font-semibold">Orders / Spent</th>
                      <th className="py-3 px-3 font-semibold">Status</th>
                      <th className="py-3 px-4 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredCustomers.map((c) => (
                      <tr key={c.id}>
                        <td className="py-3 px-4">
                          <p className="font-bold text-slate-900">{c.name}</p>
                          <p className="text-[11px] text-slate-500">{c.email}</p>
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          <p>{c.username ? `@${c.username}` : '—'}</p>
                          <p className="text-[11px] font-mono">{c.phone || 'No phone'}</p>
                        </td>
                        <td className="py-3 px-3 tabular-nums">
                          <p className="font-semibold text-slate-900">{c.totalOrders} orders</p>
                          <p className="text-[11px] text-slate-500">₹{c.totalSpent.toLocaleString('en-IN')}</p>
                        </td>
                        <td className="py-3 px-3">
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClasses(c.status)}`}>
                            {c.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedCustomer(c)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 mr-1.5 cursor-pointer"
                          >
                            <Eye className="h-3 w-3" />
                            History
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleCustomerStatus(c)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer ${
                              c.status === 'ACTIVE'
                                ? 'border border-red-200 text-red-600 hover:bg-red-50'
                                : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                          >
                            {c.status === 'ACTIVE' ? <Ban className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                            {c.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================= TAB 7: ANALYTICS & REPORTS ================= */}
          {tab === 'analytics' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-1.5 bg-slate-100 rounded-xl p-1">
                  {(['daily', 'weekly', 'monthly'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setSalesRange(r)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                        salesRange === r ? 'bg-white text-[#0D9488] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('sales')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Sales CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('inventory')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Inventory CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintPreviewOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Export PDF Report
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <h2 className="font-display text-base font-bold text-[#0F172A] mb-3 capitalize">
                    {salesRange} Sales Performance
                  </h2>
                  <SimpleBarChart points={activeSalesPoints} />
                </div>
                <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                  <h2 className="font-display text-base font-bold text-[#0F172A]">Top Ordered Medicines</h2>
                  {(overview?.topMedicines ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">No sales recorded yet.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {overview!.topMedicines.map((tm, i) => (
                        <div key={tm.medicineName} className="flex items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2.5 text-xs">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#0D9488]/10 text-[#0D9488] font-bold">
                              {i + 1}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">{tm.medicineName}</p>
                              <p className="text-[11px] text-slate-500">{tm.orders} orders · {tm.quantity} units</p>
                            </div>
                          </div>
                          <span className="font-bold text-slate-900 tabular-nums">₹{tm.revenue.toLocaleString('en-IN')}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Add / Edit Medicine Modal */}
      {medModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveMedicine}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                {editingMed ? 'Edit Medicine' : 'Add New Medicine'}
              </h2>
              <button type="button" onClick={() => setMedModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Medicine Name *</span>
                <input
                  required
                  value={medForm.name}
                  onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Generic Name</span>
                <input
                  value={medForm.genericName}
                  onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Category</span>
                <input
                  value={medForm.category}
                  onChange={(e) => setMedForm({ ...medForm, category: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Manufacturer</span>
                <input
                  value={medForm.manufacturer}
                  onChange={(e) => setMedForm({ ...medForm, manufacturer: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Dosage Form</span>
                <select
                  value={medForm.dosageForm}
                  onChange={(e) => setMedForm({ ...medForm, dosageForm: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {DOSAGE_FORMS.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Dosage Strength</span>
                <input
                  value={medForm.strength}
                  onChange={(e) => setMedForm({ ...medForm, strength: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Price (₹)</span>
                <input
                  type="number"
                  min={1}
                  required
                  value={medForm.price}
                  onChange={(e) => setMedForm({ ...medForm, price: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Stock Quantity</span>
                <input
                  type="number"
                  min={0}
                  required
                  value={medForm.stockQuantity}
                  onChange={(e) => setMedForm({ ...medForm, stockQuantity: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Low Stock Alert Threshold</span>
                <input
                  type="number"
                  min={0}
                  value={medForm.lowStockThreshold}
                  onChange={(e) => setMedForm({ ...medForm, lowStockThreshold: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Expiry Date</span>
                <input
                  type="date"
                  value={medForm.expiryDate}
                  onChange={(e) => setMedForm({ ...medForm, expiryDate: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Description / Used For *</span>
              <textarea
                rows={2}
                required
                value={medForm.usedFor}
                onChange={(e) => setMedForm({ ...medForm, usedFor: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={medForm.isRxRequired}
                  onChange={(e) => setMedForm({ ...medForm, isRxRequired: e.target.checked })}
                />
                <span>Prescription Required (Rx)</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => medImgInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Image</span>
                </button>
                <input
                  ref={medImgInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => void handleMedImagePicked(e.target.files?.[0])}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMedModalOpen(false)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#0D9488] px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
              >
                {editingMed ? 'Save Changes' : 'Create Medicine'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Medicine Confirmation Dialog */}
      {deleteMedConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Delete Medicine?</h3>
            <p className="text-xs text-slate-600">
              Are you sure you want to permanently remove <strong>{deleteMedConfirm.name}</strong> from the catalogue?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteMedConfirm(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteMedicine()}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Prescription Review Modal */}
      {reviewRx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0F172A]">Prescription Review</h3>
                <p className="text-xs text-slate-500">
                  {reviewRx.customerName} ({reviewRx.customerEmail}) · {reviewRx.medicineNameSnapshot || reviewRx.fileName}
                </p>
              </div>
              <button type="button" onClick={() => setReviewRx(null)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center max-h-80">
              {reviewRx.fileMimeType.startsWith('image/') ? (
                <img src={reviewRx.fileDataUrl} alt={reviewRx.fileName} className="max-h-80 object-contain" />
              ) : (
                <div className="p-8 text-center text-xs text-slate-600">
                  PDF Document: <strong>{reviewRx.fileName}</strong>
                </div>
              )}
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Pharmacist Verification Notes</span>
              <textarea
                rows={2}
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
                placeholder="Add clinical verification notes or rejection reason…"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleReviewPrescription('REJECTED')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 cursor-pointer"
              >
                <XCircle className="h-3.5 w-3.5" />
                Reject
              </button>
              <button
                type="button"
                onClick={() => void handleReviewPrescription('APPROVED')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Approve Rx
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Order History Modal */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#0F172A]">{selectedCustomer.name}</h3>
                <p className="text-xs text-slate-500">
                  {selectedCustomer.email} · {selectedCustomer.phone || 'No phone'}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedCustomer(null)} className="p-1 text-slate-400 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-2">
              {selectedCustomer.orderHistory.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No orders yet for this customer.</p>
              ) : (
                selectedCustomer.orderHistory.map((ord) => (
                  <div key={ord.id} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">{ord.medicineName}</p>
                      <p className="text-[11px] text-slate-500 font-mono">{ord.orderCode}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold">₹{ord.totalAmount}</p>
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClasses(ord.status)}`}>
                        {ord.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Print-Friendly PDF Report Modal (no window.open) */}
      {printPreviewOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 print:static print:bg-white print:p-0">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-4 print:max-h-none print:shadow-none">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3 print:border-black">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">MediBridge Executive Report</h2>
                <p className="text-xs text-slate-500">Generated {new Date().toLocaleString('en-IN')}</p>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / Save as PDF
                </button>
                <button type="button" onClick={() => setPrintPreviewOpen(false)} className="p-1.5 text-slate-500 cursor-pointer">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-slate-500">Total Medicines</p>
                <p className="text-xl font-bold">{overview?.kpis.totalMedicines ?? 0}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-slate-500">Total Orders</p>
                <p className="text-xl font-bold">{overview?.kpis.totalOrders ?? 0}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <p className="text-slate-500">Total Sales</p>
                <p className="text-xl font-bold">₹{(overview?.kpis.totalSales ?? 0).toLocaleString('en-IN')}</p>
              </div>
            </div>
            <div className="space-y-2 text-xs">
              <h3 className="font-bold text-slate-900">Top Medicines by Revenue</h3>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-300">
                    <th className="py-1.5">Medicine</th>
                    <th className="py-1.5">Orders</th>
                    <th className="py-1.5">Qty</th>
                    <th className="py-1.5 text-right">Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.topMedicines ?? []).map((t) => (
                    <tr key={t.medicineName} className="border-b border-slate-100">
                      <td className="py-1.5">{t.medicineName}</td>
                      <td className="py-1.5">{t.orders}</td>
                      <td className="py-1.5">{t.quantity}</td>
                      <td className="py-1.5 text-right">₹{t.revenue.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-[#0F172A] px-4 py-2.5 text-xs font-semibold text-white shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
