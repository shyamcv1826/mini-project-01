import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  LayoutDashboard,
  Pill,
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
  RefreshCw,
  ShieldAlert,
  Upload,
  Eye,
  Ban,
  Check,
  ChevronDown,
  ClipboardList,
  Lock,
  EyeOff,
  AlertCircle,
  UserCircle2,
  Mail,
} from 'lucide-react';
import type { AppUser, Medicine, OrderStatus } from '../types.ts';
import { apiFetch, getSessionToken } from '../lib/api.ts';
import { reauthenticateAndUpdateFirebasePassword, sendFirebaseAdminPasswordReset } from '../lib/firebase.ts';
import { formatPasswordViolationsError, validatePasswordPolicy } from '../lib/validation.ts';
import { useLanguage } from '../lib/i18n.ts';
import { compressImageForScan } from '../lib/imageCompression.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { MedicineImage } from './MedicineImage.tsx';

type AdminTab = 'overview' | 'medicines' | 'orders' | 'prescriptions' | 'customers' | 'analytics' | 'profile';

interface AdminDashboardProps {
  user: AppUser;
  onUserUpdated?: (user: AppUser) => void;
  onSignOut: () => void;
}

interface CustomerPoint {
  label: string;
  date?: string;
  customers: number;
  activeOrders: number;
}

interface AdminDoseLogPreview {
  id: number;
  medicineName: string;
  scheduledDate: string;
  scheduledTime: string;
  status: string;
  loggedAt: string;
  patientName: string;
}

interface AdminNotification {
  id: string;
  type: 'ORDER' | 'PRESCRIPTION' | 'LOW_STOCK';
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
  };
  charts: {
    dailyCustomers: CustomerPoint[];
    weeklyCustomers: CustomerPoint[];
    monthlyCustomers: CustomerPoint[];
    stockByCategory: Array<{ category: string; count: number }>;
  };
  topMedicines: Array<{ medicineName: string; orders: number; quantity: number }>;
  lowStockPreview: Medicine[];
  recentDoseLogs?: AdminDoseLogPreview[];
  notifications: AdminNotification[];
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
  prescriptionCount: number;
  orderHistory: Array<{
    id: number;
    orderCode: string;
    medicineName: string;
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

function CustomerActivityChart({ points }: { points: CustomerPoint[] }) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const maxVal = Math.max(2, ...points.flatMap((p) => [p.customers, p.activeOrders]));
  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  return (
    <div className="w-full" onMouseLeave={() => setActiveIdx(null)}>
      <div className="min-h-[30px] mb-2 flex flex-wrap items-center justify-between gap-2">
        {activePoint ? (
          <div
            role="status"
            className="inline-flex flex-wrap items-center gap-x-3 gap-y-0.5 rounded-lg border border-teal-200 bg-teal-50/90 px-3 py-1 text-xs font-medium text-[#0F172A]"
          >
            <span className="font-bold">{activePoint.date || activePoint.label}</span>
            <span className="text-[#0D9488] font-semibold tabular-nums">
              New Customers: {activePoint.customers}
            </span>
            <span className="text-indigo-700 font-semibold tabular-nums">
              Active Orders: {activePoint.activeOrders}
            </span>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">Tap or hover a bar for exact customer &amp; order counts</span>
        )}
        <div className="flex items-center gap-3 text-[11px] text-slate-600 font-medium">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#0D9488]" />
            <span>Customers</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
            <span>Orders</span>
          </span>
        </div>
      </div>

      <div className="flex items-end gap-1.5 sm:gap-3 h-48 pt-4 pb-1 px-1 border-b border-slate-200">
        {points.map((pt, idx) => {
          const custPct = pt.customers > 0 ? Math.max(10, Math.round((pt.customers / maxVal) * 100)) : 5;
          const ordPct = pt.activeOrders > 0 ? Math.max(10, Math.round((pt.activeOrders / maxVal) * 100)) : 5;
          const isSelected = activeIdx === idx;
          return (
            <button
              key={`${pt.label}-${idx}`}
              type="button"
              aria-label={`${pt.label}: ${pt.customers} customers, ${pt.activeOrders} orders`}
              onMouseEnter={() => setActiveIdx(idx)}
              onFocus={() => setActiveIdx(idx)}
              onClick={() => setActiveIdx((prev) => (prev === idx ? null : idx))}
              onTouchStart={() => setActiveIdx(idx)}
              className={`flex-1 min-w-0 flex flex-col items-center justify-end h-full rounded-t-lg px-0.5 transition-all cursor-pointer focus:outline-none ${
                isSelected ? 'bg-teal-50/80 ring-1 ring-teal-300' : 'hover:bg-slate-50'
              } ${activeIdx !== null && !isSelected ? 'opacity-50' : 'opacity-100'}`}
            >
              <div className="flex items-end justify-center gap-1 w-full h-full">
                <div
                  className="w-3 sm:w-4 max-w-[18px] rounded-t-md bg-gradient-to-t from-[#0D9488] to-teal-400 transition-all"
                  style={{ height: `${custPct}%` }}
                />
                <div
                  className="w-3 sm:w-4 max-w-[18px] rounded-t-md bg-gradient-to-t from-indigo-600 to-indigo-400 transition-all"
                  style={{ height: `${ordPct}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
      <div className="flex gap-1.5 sm:gap-3 pt-2 px-1">
        {points.map((pt, idx) => (
          <div key={`${pt.label}-${idx}`} className="flex-1 min-w-0 text-center">
            <p className={`text-[10px] sm:text-[11px] truncate ${activeIdx === idx ? 'font-bold text-[#0F172A]' : 'font-medium text-slate-500'}`}>
              {pt.label}
            </p>
            <p className="text-[10px] text-slate-400 tabular-nums">{pt.customers} cust</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminDashboard({ user, onUserUpdated, onSignOut }: AdminDashboardProps) {
  const { language, t, setLanguage } = useLanguage();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Admin Change Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<{ message: string; envOverrideActive: boolean } | null>(null);
  const [pwTouched, setPwTouched] = useState(false);
  const [sendingResetLink, setSendingResetLink] = useState(false);
  const [resetLinkStatus, setResetLinkStatus] = useState<string | null>(null);

  // Admin Profile (Full Name & Age) state
  const [profileName, setProfileName] = useState(user.name || '');
  const [profileAge, setProfileAge] = useState(user.age != null ? String(user.age) : '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setProfileName(user.name || '');
    setProfileAge(user.age != null ? String(user.age) : '');
  }, [user.name, user.age]);

  // Live DB states
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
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
    category: '',
    dosageForm: 'Tablet',
    strength: '',
    usedFor: '',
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

  // Analytics view mode & Print PDF preview modal
  const [activityRange, setActivityRange] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 3200);
  }, []);

  const loadAllData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [ov, meds, ord, rx, cust, logs] = await Promise.all([
        apiFetch<OverviewPayload>('/api/admin/overview'),
        apiFetch<{ medicines: Medicine[] }>('/api/admin/medicines'),
        apiFetch<{ orders: AdminOrderRow[] }>('/api/admin/orders'),
        apiFetch<{ prescriptions: AdminRxRow[] }>('/api/admin/prescriptions'),
        apiFetch<{ customers: AdminCustomerRow[] }>('/api/admin/customers'),
        apiFetch<{ logs: AuditLogRow[] }>('/api/admin/audit-logs'),
      ]);
      setOverview(ov);
      setMedicines(meds.medicines);
      setOrders(ord.orders);
      setPrescriptions(rx.prescriptions);
      setCustomers(cust.customers);
      setAuditLogs(logs.logs);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load admin workspace.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  useEffect(() => {
    const handleSync = () => {
      void loadAllData(true);
    };
    const handleFocus = () => {
      void loadAllData(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadAllData(true);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    const token = getSessionToken();
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      const sseUrl = token ? `/api/events?token=${encodeURIComponent(token)}` : '/api/events';
      es = new EventSource(sseUrl, { withCredentials: true });
      es.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data) as { type?: string };
          if (
            parsed.type === 'order_updated' ||
            parsed.type === 'prescription_updated' ||
            parsed.type === 'medicine_updated' ||
            parsed.type === 'customer_updated'
          ) {
            handleSync();
          }
        } catch {
          // Ignore keep-alive comments
        }
      };
      es.onerror = () => {
        // Browser auto-reconnects SSE; keep quiet.
      };
    }

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAllData(true);
      }
    }, 15_000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(pollTimer);
      es?.close();
    };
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
          m.genericName.toLowerCase().includes(q),
      );
    }
    list.sort((a, b) => a.name.localeCompare(b.name));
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
      category: '',
      dosageForm: 'Tablet',
      strength: '',
      usedFor: '',
      imageUrl: '',
    });
    setMedModalOpen(true);
  };

  const openEditMedicine = (m: Medicine) => {
    setEditingMed(m);
    setMedForm({
      name: m.name,
      genericName: m.genericName || '',
      activeIngredient: m.activeIngredient || '',
      category: m.category || '',
      dosageForm: m.dosageForm || 'Tablet',
      strength: m.strength || '',
      usedFor: m.usedFor || '',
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
    const trimmedName = medForm.name.trim();
    if (!trimmedName) {
      showToast('Medicine name is required.');
      return;
    }
    try {
      const payload = {
        name: trimmedName,
        genericName: medForm.genericName.trim() || undefined,
        activeIngredient: medForm.activeIngredient.trim() || undefined,
        category: medForm.category.trim() || undefined,
        dosageForm: medForm.dosageForm || undefined,
        strength: medForm.strength.trim() || undefined,
        usedFor: medForm.usedFor.trim() || undefined,
        imageUrl: medForm.imageUrl || undefined,
      };
      if (editingMed) {
        await apiFetch(`/api/admin/medicines/${editingMed.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast(`Updated ${trimmedName}`);
      } else {
        await apiFetch('/api/admin/medicines', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast(`Added ${trimmedName}`);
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

  const handleExportCsv = async (type: 'inventory' | 'orders' | 'customers') => {
    try {
      const token = getSessionToken();
      const res = await fetch(`/api/admin/reports/export?type=${type}&format=csv`, {
        credentials: 'include',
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

  const handleAdminChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword) {
      setPwError(t.currentPasswordLabel + ' is required.');
      return;
    }
    setPwTouched(true);
    const violationErr = formatPasswordViolationsError(newPassword);
    if (violationErr) {
      setPwError(violationErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwError(t.adminPasswordMismatch);
      return;
    }
    if (newPassword === currentPassword) {
      setPwError(t.adminPasswordSameAsCurrent);
      return;
    }

    setPwSubmitting(true);
    try {
      // 1) If the admin is also signed into Firebase with Email/Password, re-authenticate and update Firebase Auth first
      const fbResult = await reauthenticateAndUpdateFirebasePassword(currentPassword, newPassword);
      if (fbResult.attempted && !fbResult.updated) {
        if (
          fbResult.errorCode === 'auth/wrong-password' ||
          fbResult.errorCode === 'auth/invalid-credential'
        ) {
          setPwError(t.adminWrongCurrentPassword);
          return;
        }
        if (fbResult.errorCode === 'auth/too-many-requests') {
          setPwError('Too many failed attempts. Please wait a moment and try again.');
          return;
        }
        if (fbResult.errorCode === 'auth/weak-password') {
          setPwError('Please choose a stronger password that meets all requirements.');
          return;
        }
        setPwError('Could not verify your current password. Please try again.');
        return;
      }

      // 2) Update backend password hash, enforce reuse history, log audit event, and revoke all active sessions
      const res = await apiFetch<{
        changed: boolean;
        requiresRelogin: boolean;
        envOverrideActive: boolean;
        message: string;
      }>('/api/admin/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, confirmNewPassword }),
      });

      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwSuccess({
        message: t.adminPasswordUpdatedRelogin || res.message,
        envOverrideActive: Boolean(res.envOverrideActive),
      });
      showToast(t.adminPasswordUpdatedRelogin);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to update administrator password.';
      if (/current password is incorrect/i.test(msg)) {
        setPwError(t.adminWrongCurrentPassword);
      } else {
        setPwError(msg);
      }
    } finally {
      setPwSubmitting(false);
    }
  };

  const handleSendAdminProfileResetLink = async () => {
    setSendingResetLink(true);
    setResetLinkStatus(null);
    try {
      const targetEmail = user.email.trim().toLowerCase();
      await sendFirebaseAdminPasswordReset(targetEmail).catch(() => undefined);
      const res = await apiFetch<{ message: string }>(
        '/api/admin/forgot-password',
        { method: 'POST', body: JSON.stringify({ email: targetEmail }) },
        { requireAuth: false },
      );
      setResetLinkStatus(res.message || t.adminForgotPasswordNeutral);
    } catch (err) {
      setResetLinkStatus(err instanceof Error ? err.message : 'Unable to send reset link right now.');
    } finally {
      setSendingResetLink(false);
    }
  };

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'medicines', label: 'Medicines', icon: Pill },
    { id: 'orders', label: 'Orders', icon: ShoppingBag, badge: orders.filter((o) => o.status === 'Pending').length },
    { id: 'prescriptions', label: 'Prescriptions', icon: FileCheck2, badge: overview?.kpis.pendingPrescriptions ?? 0 },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
    { id: 'profile', label: 'Admin Profile', icon: UserCircle2 },
  ];

  const activeCustomerPoints =
    activityRange === 'daily'
      ? overview?.charts.dailyCustomers ?? []
      : activityRange === 'weekly'
        ? overview?.charts.weeklyCustomers ?? []
        : overview?.charts.monthlyCustomers ?? [];

  const adminInitials = (user.name || 'A')
    .trim()
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderSidebar = () => (
    <div className="flex h-full flex-col bg-[#0F172A] text-slate-100">
      {/* Top Sidebar Header: Brand Logo + Admin Profile Summary */}
      <div className="px-4 pt-5 pb-4 border-b border-slate-800 space-y-3.5">
        <div className="flex items-center justify-between px-1">
          <BrandLogo sizeClass="h-9 w-9" showWordmark onDark wordmarkClassName="text-base" />
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white cursor-pointer"
            aria-label="Close admin menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="rounded-xl bg-slate-800/80 border border-slate-700/70 p-2.5 space-y-2">
          <button
            type="button"
            onClick={() => {
              setTab('profile');
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="h-9 w-9 shrink-0 rounded-full bg-[#0D9488]/25 border border-teal-400/40 flex items-center justify-center text-teal-200 text-xs font-bold">
              {adminInitials}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-white truncate">{user.name}</p>
              <p className="text-[10px] font-medium text-teal-300 truncate">Administrator</p>
            </div>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900/60 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-700/70 cursor-pointer"
          >
            <LogOut className="h-3 w-3" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
      <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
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
                {(overview?.notifications ?? []).filter((n) => n.type === 'ORDER' || n.type === 'PRESCRIPTION').length > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">
                    {(overview?.notifications ?? []).filter((n) => n.type === 'ORDER' || n.type === 'PRESCRIPTION').length}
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
                    {(overview?.notifications ?? []).filter((n) => n.type === 'ORDER' || n.type === 'PRESCRIPTION').length === 0 ? (
                      <p className="py-4 text-center text-xs text-slate-500">All clear — no active alerts.</p>
                    ) : (
                      (overview?.notifications ?? [])
                        .filter((n) => n.type === 'ORDER' || n.type === 'PRESCRIPTION')
                        .map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              if (n.type === 'ORDER') setTab('orders');
                              else setTab('prescriptions');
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
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                {[
                  {
                    label: 'Total Medicines',
                    value: overview?.kpis.totalMedicines ?? 0,
                    icon: Pill,
                    tone: 'text-[#0D9488] bg-teal-50',
                    onClick: () => {
                      setMedCategory('ALL');
                      setMedSort('name_asc');
                      setTab('medicines');
                    },
                    hint: 'View all details →',
                  },
                  {
                    label: 'Total Orders',
                    value: overview?.kpis.totalOrders ?? 0,
                    icon: ShoppingBag,
                    tone: 'text-blue-700 bg-blue-50',
                    onClick: () => setTab('orders'),
                    hint: 'Manage orders →',
                  },
                  {
                    label: 'Customers',
                    value: overview?.kpis.registeredCustomers ?? 0,
                    icon: Users,
                    tone: 'text-indigo-700 bg-indigo-50',
                    onClick: () => setTab('customers'),
                    hint: 'View directory →',
                  },
                  {
                    label: 'Pending Rx',
                    value: overview?.kpis.pendingPrescriptions ?? 0,
                    icon: FileCheck2,
                    tone: 'text-amber-700 bg-amber-50',
                    onClick: () => setTab('prescriptions'),
                    hint: 'Review queue →',
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <button
                      key={kpi.label}
                      type="button"
                      onClick={kpi.onClick}
                      className="text-left rounded-2xl border border-slate-200 bg-white p-4 shadow-sm hover:border-[#0D9488]/60 hover:-translate-y-0.5 transition-all space-y-2 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-500 truncate">{kpi.label}</span>
                        <span className={`p-1.5 rounded-lg ${kpi.tone}`}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      <p className="font-display text-xl sm:text-2xl font-bold text-[#0F172A] tabular-nums">
                        {kpi.value}
                      </p>
                      <p className="text-[11px] font-medium text-[#0D9488]">{kpi.hint}</p>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#0F172A]">Customer Data Overview (Last 7 Days)</h2>
                      <p className="text-xs text-slate-500">Live patient registrations &amp; active order volume</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('analytics')}
                      className="text-xs font-semibold text-[#0D9488] hover:underline cursor-pointer"
                    >
                      View full reports
                    </button>
                  </div>
                  <CustomerActivityChart points={overview?.charts.dailyCustomers ?? []} />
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

              {/* Recent Patient Dose Logs */}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                <h2 className="font-display text-sm font-bold text-[#0F172A]">Recent Patient Dose Logs</h2>
                {(overview?.recentDoseLogs ?? []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No dose logs recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-xs">
                    {overview!.recentDoseLogs!.slice(0, 8).map((dl) => (
                      <li key={dl.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{dl.medicineName}</p>
                          <p className="text-[11px] text-slate-500 truncate">{dl.patientName} · {dl.scheduledDate} {dl.scheduledTime}</p>
                        </div>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold shrink-0 ${
                          dl.status === 'TAKEN'
                            ? 'bg-emerald-50 text-emerald-700'
                            : dl.status === 'SNOOZED'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}>
                          {dl.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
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
                        <th className="py-3 px-4 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredMedicines.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3 min-w-[200px]">
                              <div className="h-10 w-14 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                                <MedicineImage src={m.imageUrl} alt={m.name} dosageForm={m.dosageForm} className="h-full w-full" />
                              </div>
                              <div className="min-w-0">
                                <p className="font-bold text-slate-900 truncate">{m.name}</p>
                                {m.genericName && <p className="text-[11px] text-slate-500 truncate">{m.genericName}</p>}
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-slate-700">{m.category}</td>
                          <td className="py-3 px-3 text-slate-600">{m.dosageForm} · {m.strength}</td>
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
                        <th className="py-3 px-3 font-semibold">Partner</th>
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
                            <td className="py-3 px-3 text-slate-600">{o.pharmacyPartner}</td>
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
                      <th className="py-3 px-3 font-semibold">Activity</th>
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
                          <p className="text-[11px] text-slate-500">{c.prescriptionCount} Rx</p>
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
                      onClick={() => setActivityRange(r)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                        activityRange === r ? 'bg-white text-[#0D9488] shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('customers')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Customers CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleExportCsv('inventory')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Catalog CSV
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
                    {activityRange} Customers Graph
                  </h2>
                  <CustomerActivityChart points={activeCustomerPoints} />
                </div>
                <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                  <h2 className="font-display text-base font-bold text-[#0F172A]">Top Ordered Medicines</h2>
                  {(overview?.topMedicines ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500 py-8 text-center">No orders recorded yet.</p>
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
                          <span className="font-bold text-slate-900 tabular-nums">{tm.orders} ord</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ================= TAB 7: ADMINISTRATOR PROFILE & SECURITY ================= */}
          {tab === 'profile' && (
            <div className="max-w-2xl space-y-6">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0D9488] text-lg font-bold text-white">
                      {user.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="font-display text-lg font-bold text-[#0F172A]">{user.name}</h2>
                        <span className="rounded-md bg-teal-50 border border-teal-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#0D9488]">
                          Administrator
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {user.email}{user.age != null ? ` · Age ${user.age}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={sendingResetLink}
                    onClick={() => void handleSendAdminProfileResetLink()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-55 cursor-pointer"
                  >
                    <Mail className="h-3.5 w-3.5 text-[#0D9488]" />
                    <span>{sendingResetLink ? 'Sending…' : 'Forgot Password? Send Reset Link'}</span>
                  </button>
                </div>
                {resetLinkStatus && (
                  <div role="status" className="rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900">
                    {resetLinkStatus}
                  </div>
                )}

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setProfileError(null);
                    setProfileSavedMsg(null);
                    const trimmedName = profileName.trim();
                    if (trimmedName.length < 2 || trimmedName.length > 80) {
                      setProfileError('Full name must be between 2 and 80 characters.');
                      return;
                    }
                    let parsedAge: number | null = null;
                    if (profileAge.trim() !== '') {
                      const n = Number(profileAge.trim());
                      if (!Number.isInteger(n) || n < 18 || n > 120) {
                        setProfileError('Age must be a whole number between 18 and 120.');
                        return;
                      }
                      parsedAge = n;
                    }
                    setProfileSaving(true);
                    try {
                      const res = await apiFetch<{ user: AppUser }>('/api/admin/profile', {
                        method: 'PATCH',
                        body: JSON.stringify({ name: trimmedName, age: parsedAge }),
                      });
                      if (res.user) {
                        onUserUpdated?.(res.user);
                      }
                      setProfileSavedMsg('Profile saved.');
                      showToast('Administrator profile updated.');
                    } catch (err) {
                      setProfileError(err instanceof Error ? err.message : 'Unable to save profile.');
                    } finally {
                      setProfileSaving(false);
                    }
                  }}
                  className="pt-3 border-t border-slate-100 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700">Full Name</span>
                      <input
                        type="text"
                        required
                        value={profileName}
                        onChange={(e) => {
                          setProfileName(e.target.value);
                          setProfileError(null);
                          setProfileSavedMsg(null);
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700">Age</span>
                      <input
                        type="number"
                        min={18}
                        max={120}
                        step={1}
                        inputMode="numeric"
                        value={profileAge}
                        onChange={(e) => {
                          setProfileAge(e.target.value);
                          setProfileError(null);
                          setProfileSavedMsg(null);
                        }}
                        placeholder="e.g., 32"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>
                  {profileError && (
                    <p role="alert" className="text-xs font-medium text-red-600">
                      {profileError}
                    </p>
                  )}
                  {profileSavedMsg && (
                    <p role="status" className="text-xs font-medium text-emerald-700">
                      {profileSavedMsg}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-55 cursor-pointer"
                  >
                    <span>{profileSaving ? 'Saving…' : 'Save Profile'}</span>
                  </button>
                </form>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0D9488]/10 text-[#0D9488]">
                    <Lock className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-bold text-[#0F172A]">{t.adminSecurityTitle}</h2>
                    <p className="mt-0.5 text-xs text-slate-500">Update your administrator password after verifying your current password.</p>
                  </div>
                </div>

                {pwError && (
                  <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700" role="alert">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{pwError}</span>
                  </div>
                )}

                {pwSuccess && (
                  <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                    <div className="flex items-start gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-semibold">{pwSuccess.message}</p>
                        <p className="text-emerald-800">{t.adminRequiresReloginNotice}</p>
                      </div>
                    </div>
                    {pwSuccess.envOverrideActive && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                        {t.adminEnvOverrideNote}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>{t.adminReloginNowBtn}</span>
                    </button>
                  </div>
                )}

                {!pwSuccess && (
                  <form onSubmit={handleAdminChangePassword} className="space-y-4">
                    <div>
                      <label htmlFor="admin-current-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {t.currentPasswordLabel}
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          id="admin-current-pw"
                          type={showCurrentPw ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(e) => {
                            setCurrentPassword(e.target.value);
                            setPwError(null);
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-11 py-2.5 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentPw((p) => !p)}
                          aria-label={showCurrentPw ? t.hidePasswordLabel : t.showPasswordLabel}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showCurrentPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="admin-new-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {t.newPasswordLabel}
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          id="admin-new-pw"
                          type={showNewPw ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            setPwError(null);
                          }}
                          onBlur={() => {
                            if (newPassword) setPwTouched(true);
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-11 py-2.5 text-sm text-slate-900 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPw((p) => !p)}
                          aria-label={showNewPw ? t.hidePasswordLabel : t.showPasswordLabel}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {pwTouched && newPassword && !validatePasswordPolicy(newPassword).valid && (
                        <p className="mt-1.5 text-[11px] font-medium text-red-600" role="alert">
                          {formatPasswordViolationsError(newPassword)}
                        </p>
                      )}
                    </div>

                    <div>
                      <label htmlFor="admin-confirm-pw" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        {t.confirmNewPasswordLabel}
                      </label>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                        <input
                          id="admin-confirm-pw"
                          type={showConfirmPw ? 'text' : 'password'}
                          required
                          autoComplete="new-password"
                          value={confirmNewPassword}
                          onChange={(e) => {
                            setConfirmNewPassword(e.target.value);
                            setPwError(null);
                          }}
                          className={`w-full rounded-xl border bg-slate-50 pl-10 pr-11 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none ${
                            confirmNewPassword && confirmNewPassword !== newPassword
                              ? 'border-red-400 focus:border-red-500'
                              : 'border-slate-200 focus:border-[#0D9488]'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPw((p) => !p)}
                          aria-label={showConfirmPw ? t.hidePasswordLabel : t.showPasswordLabel}
                          className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          {showConfirmPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {confirmNewPassword && confirmNewPassword !== newPassword && (
                        <p className="mt-1 text-[11px] font-medium text-red-600">{t.adminPasswordMismatch}</p>
                      )}
                    </div>

                    <div className="pt-1">
                      <button
                        type="submit"
                        disabled={pwSubmitting}
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0D9488] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-55 cursor-pointer"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>{pwSubmitting ? t.updatingPasswordBtn : t.updatePasswordBtn}</span>
                      </button>
                    </div>
                  </form>
                )}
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
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  {editingMed ? 'Edit Medicine' : 'Add New Medicine'}
                </h2>
                <p className="text-xs text-slate-500">
                  Only the medicine name is required. All other fields are optional.
                </p>
              </div>
              <button type="button" onClick={() => setMedModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-slate-700">Medicine Name *</span>
                <input
                  required
                  autoFocus
                  placeholder="e.g., Dolo 650"
                  value={medForm.name}
                  onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Generic Name (optional)</span>
                <input
                  value={medForm.genericName}
                  onChange={(e) => setMedForm({ ...medForm, genericName: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Category (optional)</span>
                <input
                  placeholder="e.g., Analgesic"
                  value={medForm.category}
                  onChange={(e) => setMedForm({ ...medForm, category: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-700">Dosage Form (optional)</span>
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
                <span className="font-semibold text-slate-700">Dosage Strength (optional)</span>
                <input
                  placeholder="e.g., 500mg"
                  value={medForm.strength}
                  onChange={(e) => setMedForm({ ...medForm, strength: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700">Description / Used For (optional)</span>
              <textarea
                rows={2}
                placeholder="Optional notes on usage"
                value={medForm.usedFor}
                onChange={(e) => setMedForm({ ...medForm, usedFor: e.target.value })}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </label>
            <div className="flex flex-wrap items-center justify-end gap-3">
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
                <p className="text-slate-500">Registered Customers</p>
                <p className="text-xl font-bold">{overview?.kpis.registeredCustomers ?? 0}</p>
              </div>
            </div>
            <div className="space-y-2 text-xs">
              <h3 className="font-bold text-slate-900">Top Ordered Medicines</h3>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-300">
                    <th className="py-1.5">Medicine</th>
                    <th className="py-1.5">Orders</th>
                    <th className="py-1.5 text-right">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {(overview?.topMedicines ?? []).map((t) => (
                    <tr key={t.medicineName} className="border-b border-slate-100">
                      <td className="py-1.5">{t.medicineName}</td>
                      <td className="py-1.5">{t.orders}</td>
                      <td className="py-1.5 text-right">{t.quantity}</td>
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
