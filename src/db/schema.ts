import { sql, relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  username: text('username'),
  usernameLower: text('username_lower'),
  phone: text('phone'),
  passwordHash: text('password_hash'),
  name: text('name').notNull(),
  age: integer('age'),
  role: text('role').notNull().default('PATIENT'), // 'PATIENT' | 'DOCTOR' | 'ADMIN'
  status: text('status').notNull().default('ACTIVE'), // 'ACTIVE' | 'SUSPENDED'
  emailVerified: boolean('email_verified').notNull().default(false),
  emailVerificationTokenHash: text('email_verification_token_hash'),
  emailVerificationExpiresAt: timestamp('email_verification_expires_at'),
  avatarUrl: text('avatar_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (table) => ({
  emailLowerIdx: uniqueIndex('users_email_lower_idx').on(sql`lower(${table.email})`),
}));

export const patientProfiles = pgTable('patient_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  age: integer('age'),
  bloodGroup: text('blood_group'),
  emergencyContact: text('emergency_contact'),
  allergies: text('allergies'),
  assignedDoctorId: integer('assigned_doctor_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  preferredLanguage: text('preferred_language').notNull().default('en'),
  dashboardTemplate: text('dashboard_template').notNull().default('clinical'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const doctorProfiles = pgTable('doctor_profiles', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  licenseNumber: text('license_number').notNull(),
  specialization: text('specialization').notNull(),
  clinicName: text('clinic_name').notNull(),
  verificationStatus: text('verification_status').notNull().default('PENDING'), // 'PENDING' | 'VERIFIED'
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const medicines = pgTable('medicines', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  genericName: text('generic_name').notNull(),
  activeIngredient: text('active_ingredient').notNull(),
  strength: text('strength').notNull(),
  dosageForm: text('dosage_form').notNull(), // 'Tablet' | 'Capsule' | 'Syrup' | 'Inhaler' | 'Drops'
  category: text('category').notNull(),
  isRxRequired: boolean('is_rx_required').notNull().default(false),
  symptoms: text('symptoms').array().notNull(),
  usedFor: text('used_for').notNull(),
  manufacturer: text('manufacturer').notNull(),
  imageUrl: text('image_url'),
  typicalUnitCount: integer('typical_unit_count').notNull().default(10),
  maxDailyDosage: text('max_daily_dosage'),
  maxDailyDoses: integer('max_daily_doses'),
  notes: text('notes'),
  price: integer('price').notNull().default(120),
  stockQuantity: integer('stock_quantity'),
  lowStockThreshold: integer('low_stock_threshold'),
  expiryDate: text('expiry_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const prescriptions = pgTable('prescriptions', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  doctorId: integer('doctor_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  medicineId: integer('medicine_id').references(() => medicines.id, {
    onDelete: 'set null',
  }),
  medicineNameSnapshot: text('medicine_name_snapshot'),
  fileName: text('file_name').notNull(),
  fileMimeType: text('file_mime_type').notNull(),
  fileSize: integer('file_size').notNull(),
  fileDataUrl: text('file_data_url').notNull(),
  fileUrl: text('file_url'),
  ocrText: text('ocr_text'),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'APPROVED' | 'REJECTED'
  doctorNotes: text('doctor_notes'),
  issuedSummary: text('issued_summary'),
  reviewedAt: timestamp('reviewed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const reminders = pgTable('reminders', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  medicineId: integer('medicine_id').references(() => medicines.id, {
    onDelete: 'set null',
  }),
  prescriptionId: integer('prescription_id').references(() => prescriptions.id, {
    onDelete: 'set null',
  }),
  medicineName: text('medicine_name').notNull(),
  dosage: text('dosage').notNull(),
  dosageForm: text('dosage_form').notNull().default('Tablet'),
  doseCount: integer('dose_count').notNull().default(1),
  frequency: text('frequency').notNull().default('ONCE'), // 'ONCE' | 'TWICE' | 'THRICE' | 'CUSTOM'
  scheduledTimes: text('scheduled_times').array().notNull(),
  mealRelation: text('meal_relation').notNull().default('AFTER_FOOD'), // 'BEFORE_FOOD' | 'AFTER_FOOD' | 'WITH_FOOD' | 'ANYTIME'
  startDate: text('start_date').notNull(),
  endDate: text('end_date'),
  expiryDate: text('expiry_date'),
  maxDailyDosage: text('max_daily_dosage'),
  maxDailyDoses: integer('max_daily_doses'),
  totalQuantity: integer('total_quantity').notNull().default(30),
  currentStock: integer('current_stock').notNull().default(30),
  lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
  imageUrl: text('image_url'),
  isRxRequired: boolean('is_rx_required').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const doseLogs = pgTable('dose_logs', {
  id: serial('id').primaryKey(),
  reminderId: integer('reminder_id')
    .references(() => reminders.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  scheduledDate: text('scheduled_date').notNull(), // YYYY-MM-DD
  scheduledTime: text('scheduled_time').notNull(), // HH:MM
  status: text('status').notNull(), // 'TAKEN' | 'SKIPPED' | 'SNOOZED'
  snoozedUntil: text('snoozed_until'),
  loggedAt: timestamp('logged_at').defaultNow().notNull(),
});

export const stockLogs = pgTable('stock_logs', {
  id: serial('id').primaryKey(),
  reminderId: integer('reminder_id')
    .references(() => reminders.id, { onDelete: 'cascade' })
    .notNull(),
  patientId: integer('patient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  delta: integer('delta').notNull(),
  previousStock: integer('previous_stock').notNull(),
  newStock: integer('new_stock').notNull(),
  reason: text('reason').notNull(), // 'DOSE_TAKEN' | 'MANUAL_RESTOCK' | 'INITIAL_STOCK' | 'DOCTOR_RX'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orderRedirectLogs = pgTable('order_redirect_logs', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  medicineId: integer('medicine_id').references(() => medicines.id, {
    onDelete: 'set null',
  }),
  medicineName: text('medicine_name').notNull(),
  pharmacyPartner: text('pharmacy_partner').notNull(),
  redirectUrl: text('redirect_url').notNull(),
  clickedAt: timestamp('clicked_at').defaultNow().notNull(),
});

export const otpChallenges = pgTable('otp_challenges', {
  id: serial('id').primaryKey(),
  phone: text('phone').notNull(),
  codeHash: text('code_hash').notNull(),
  role: text('role').notNull().default('PATIENT'),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at').notNull(),
  consumed: boolean('consumed').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const savedMedicineSearches = pgTable('saved_medicine_searches', {
  id: serial('id').primaryKey(),
  patientId: integer('patient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  query: text('query').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  orderCode: text('order_code').notNull().unique(),
  patientId: integer('patient_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  medicineId: integer('medicine_id').references(() => medicines.id, {
    onDelete: 'set null',
  }),
  prescriptionId: integer('prescription_id').references(() => prescriptions.id, {
    onDelete: 'set null',
  }),
  medicineName: text('medicine_name').notNull(),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: integer('unit_price').notNull().default(120),
  totalAmount: integer('total_amount').notNull().default(120),
  status: text('status').notNull().default('Pending'), // 'Pending' | 'Confirmed' | 'Processing' | 'Dispatched' | 'Delivered' | 'Cancelled'
  pharmacyPartner: text('pharmacy_partner').notNull().default('MediBridge Pharmacy'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const passwordHistory = pgTable('password_history', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const adminAuditLogs = pgTable('admin_audit_logs', {
  id: serial('id').primaryKey(),
  adminUserId: integer('admin_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  adminEmail: text('admin_email').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  details: text('details'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const healthRecords = pgTable('health_records', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  category: text('category').notNull().default('Report'), // 'Lab Report' | 'Imaging' | 'Discharge Summary' | 'Vaccination' | 'Prescription' | 'Report'
  recordDate: text('record_date').notNull(), // YYYY-MM-DD
  doctorOrLab: text('doctor_or_lab'),
  notes: text('notes'),
  fileName: text('file_name').notNull(),
  fileMimeType: text('file_mime_type').notNull(),
  fileSize: integer('file_size').notNull(),
  fileDataUrl: text('file_data_url').notNull(),
  storageRef: text('storage_ref'),
  source: text('source').notNull().default('upload'), // 'camera' | 'upload'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ one, many }) => ({
  patientProfile: one(patientProfiles, {
    fields: [users.id],
    references: [patientProfiles.userId],
  }),
  doctorProfile: one(doctorProfiles, {
    fields: [users.id],
    references: [doctorProfiles.userId],
  }),
  reminders: many(reminders),
  prescriptions: many(prescriptions),
  orderRedirectLogs: many(orderRedirectLogs),
}));

export const remindersRelations = relations(reminders, ({ one, many }) => ({
  patient: one(users, {
    fields: [reminders.patientId],
    references: [users.id],
  }),
  medicine: one(medicines, {
    fields: [reminders.medicineId],
    references: [medicines.id],
  }),
  doseLogs: many(doseLogs),
  stockLogs: many(stockLogs),
}));
