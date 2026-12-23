export type UserRole = 'PATIENT' | 'ADMIN';
export type AppLanguage = 'en' | 'hi' | 'kn';
export type DashboardTemplate = 'clinical' | 'compact' | 'focus';
export type OrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Dispatched'
  | 'Delivered'
  | 'Cancelled';

export interface PatientProfile {
  age: number | null;
  bloodGroup: string | null;
  emergencyContact: string | null;
  allergies: string | null;
  preferredLanguage?: AppLanguage;
  dashboardTemplate?: DashboardTemplate;
}

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  username?: string | null;
  phone: string | null;
  name: string;
  age?: number | null;
  role: UserRole;
  status?: 'ACTIVE' | 'SUSPENDED';
  emailVerified?: boolean;
  hasPassword?: boolean;
  avatarUrl: string | null;
  patientProfile?: PatientProfile | null;
}

export interface Medicine {
  id: number;
  name: string;
  genericName: string;
  activeIngredient: string;
  strength: string;
  dosageForm: string;
  category: string;
  isRxRequired: boolean;
  symptoms: string[];
  usedFor: string;
  manufacturer: string;
  imageUrl: string | null;
  typicalUnitCount: number;
  maxDailyDosage: string | null;
  maxDailyDoses: number | null;
  notes: string | null;
  price?: number;
  stockQuantity?: number | null;
  lowStockThreshold?: number | null;
  expiryDate?: string | null;
}

export interface Prescription {
  id: number;
  patientId: number;
  medicineId: number | null;
  medicineNameSnapshot: string | null;
  fileName: string;
  fileMimeType: string;
  fileSize: number;
  fileDataUrl: string;
  fileUrl?: string | null;
  ocrText?: string | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  doctorNotes: string | null;
  issuedSummary: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface DoseLog {
  id: number;
  reminderId: number;
  medicineName?: string;
  scheduledDate: string;
  scheduledTime: string;
  status: 'TAKEN' | 'SKIPPED' | 'SNOOZED';
  snoozedUntil: string | null;
  loggedAt: string;
}

export interface HealthRecord {
  id: number;
  userId: number;
  title: string;
  category: string;
  recordDate: string;
  doctorOrLab: string | null;
  notes: string | null;
  fileName: string;
  fileMimeType: string;
  fileSize: number;
  fileDataUrl: string;
  storageRef: string | null;
  source: 'camera' | 'upload';
  createdAt: string;
}

export interface Reminder {
  id: number;
  patientId: number;
  medicineId: number | null;
  prescriptionId: number | null;
  medicineName: string;
  dosage: string;
  dosageForm: string;
  doseCount: number;
  frequency: 'ONCE' | 'TWICE' | 'THRICE' | 'CUSTOM';
  scheduledTimes: string[];
  mealRelation: 'BEFORE_FOOD' | 'AFTER_FOOD' | 'WITH_FOOD' | 'ANYTIME';
  startDate: string;
  endDate: string | null;
  expiryDate: string | null;
  maxDailyDosage: string | null;
  maxDailyDoses: number | null;
  totalQuantity: number;
  currentStock: number;
  lowStockThreshold: number;
  imageUrl: string | null;
  isRxRequired: boolean;
  active: boolean;
  createdAt: string;
}

export interface StockLog {
  id: number;
  reminderId: number;
  medicineName?: string;
  delta: number;
  previousStock: number;
  newStock: number;
  reason: string;
  createdAt: string;
}

export interface OrderRedirectLog {
  id: number;
  patientId: number;
  medicineId: number | null;
  medicineName: string;
  pharmacyPartner: string;
  redirectUrl: string;
  clickedAt: string;
  orderCode?: string | null;
  orderStatus?: OrderStatus | null;
  orderNotes?: string | null;
  unitPrice?: number | null;
  totalAmount?: number | null;
}

export interface SavedMedicineSearch {
  id: number;
  patientId: number;
  query: string;
  notes: string | null;
  createdAt: string;
}
