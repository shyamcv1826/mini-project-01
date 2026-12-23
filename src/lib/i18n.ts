import { createContext, useContext } from 'react';
import type { AppLanguage } from '../types.ts';

export const LANGUAGE_STORAGE_KEY = 'medibridge_lang';

export const LANGUAGE_OPTIONS: Array<{ code: AppLanguage; label: string; native: string }> = [
  { code: 'en', label: 'English', native: 'English' },
  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
  { code: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ' },
];

export interface TranslationStrings {
  brandTagline: string;
  patientPortal: string;
  navSchedule: string;
  navSearch: string;
  navStock: string;
  navPrescriptions: string;
  navOrders: string;
  signOut: string;
  addMedicine: string;
  testAlarm: string;
  enableAlerts: string;
  alertsEnabled: string;
  alertsBlocked: string;
  settings: string;
  language: string;
  dashboardTemplate: string;
  templateClinical: string;
  templateCompact: string;
  templateFocus: string;
  loginHeroTitle: string;
  loginHeroSubtitle: string;
  loginOverlayTag: string;
  loginOverlayTitle: string;
  loginOverlayNote: string;
  emailTab: string;
  phoneOtpTab: string;
  signIn: string;
  signUp: string;
  createAccount: string;
  newHereSignUp: string;
  alreadyHaveAccount: string;
  fullName: string;
  emailAddress: string;
  emailMustStartWithLetter: string;
  password: string;
  mobileNumber: string;
  age: string;
  bloodGroup: string;
  emergencyContact: string;
  sendOtp: string;
  resendOtp: string;
  verificationCode: string;
  verifyContinue: string;
  orContinueWith: string;
  continueWithGoogle: string;
  greetingMorning: string;
  greetingAfternoon: string;
  greetingEvening: string;
  nextDose: string;
  noDosesScheduledYet: string;
  kpiAdherence: string;
  kpiDosesTaken: string;
  kpiLowStock: string;
  kpiExpiryAlerts: string;
  kpiActiveRx: string;
  todayTimeline: string;
  take: string;
  taken: string;
  snooze10m: string;
  skip: string;
  edit: string;
  deleteReminder: string;
  saveChanges: string;
  saveReminder: string;
  cancel: string;
  upcoming: string;
  missed: string;
  snoozed: string;
  skipped: string;
  lowStockAlertTitle: string;
  orderRefillNow: string;
  lowStockWidgetTitle: string;
  stockHealthy: string;
  quickSymptomSearch: string;
  searchPlaceholder: string;
  allFilter: string;
  otcOnly: string;
  rxRequired: string;
  expiryAll: string;
  expiryExpired: string;
  expirySoon: string;
  expiryValid: string;
  expiryAlertBannerTitle: string;
  expiredBadge: string;
  expiringSoonBadge: string;
  validBadge: string;
  expiredAgo: string;
  expiresInDays: string;
  dailyLimitLabel: string;
  approachingLimitWarning: string;
  exceededLimitWarning: string;
  confirmOverLimitTitle: string;
  confirmOverLimitBody: string;
  proceedAnyway: string;
  medicineNotFoundTitle: string;
  medicineNotFoundDesc: string;
  saveSearchBtn: string;
  savedToWatchlist: string;
  savedSearchesTitle: string;
  addAsDraftBtn: string;
  notClearlyVisible: string;
  reuploadPhoto: string;
  uploadPhoto: string;
  photoVerified: string;
  noRemindersTitle: string;
  noRemindersDesc: string;
  addFirstMedicine: string;
  browseCatalog: string;
  alarmDueNow: string;
  alarmTestPreview: string;
  alarmMarkTaken: string;
  alarmSnooze: string;
  alarmDismiss: string;
  expiryDateLabel: string;
  maxDailyDosageLabel: string;
  maxDailyDosesLabel: string;
  orderOnline: string;
  addToSchedule: string;
  uploadRxAndAdd: string;
  rxAttached: string;
  noPrescriptionsTitle: string;
  noOrdersTitle: string;
  noStockTitle: string;
  activeInventoryTitle: string;
  stockActivityTitle: string;
  refill: string;
  adminSettingsTab: string;
  adminSecurityTitle: string;
  adminChangePasswordSubtitle: string;
  currentPasswordLabel: string;
  newPasswordLabel: string;
  confirmNewPasswordLabel: string;
  updatePasswordBtn: string;
  updatingPasswordBtn: string;
  showPasswordLabel: string;
  hidePasswordLabel: string;
  adminForgotPasswordLink: string;
  adminForgotPasswordTitle: string;
  adminForgotPasswordSubtitle: string;
  adminForgotPasswordNeutral: string;
  adminResetReturnedNotice: string;
  adminWrongCurrentPassword: string;
  adminPasswordUpdatedRelogin: string;
  adminPasswordSameAsCurrent: string;
  adminPasswordMismatch: string;
  adminEnvOverrideNote: string;
  adminReloginNowBtn: string;
  adminRequiresReloginNotice: string;
  adminSendResetLinkBtn: string;
}

const en: TranslationStrings = {
  brandTagline: 'Personal Medication Care',
  patientPortal: 'Patient Portal',
  navSchedule: "Today's Schedule",
  navSearch: 'Symptom Search',
  navStock: 'Stock & Refills',
  navPrescriptions: 'Prescriptions',
  navOrders: 'Order History',
  signOut: 'Sign out',
  addMedicine: 'Add Medicine',
  testAlarm: 'Test Alarm',
  enableAlerts: 'Enable Alerts',
  alertsEnabled: 'Alerts Enabled',
  alertsBlocked: 'Alerts Blocked',
  settings: 'Settings',
  language: 'Language',
  dashboardTemplate: 'Dashboard Layout',
  templateClinical: 'Clinical Cards',
  templateCompact: 'Compact Timeline',
  templateFocus: 'Focus & Refill',
  loginHeroTitle: 'Stay safely on schedule with every dose, refill, and expiry check.',
  loginHeroSubtitle: 'Your dedicated patient companion for smart medication alarms, red dosage-limit warnings, expiry tracking, and trusted pharmacy refills.',
  loginOverlayTag: 'Patient Safety First',
  loginOverlayTitle: 'Smart reminders, dosage-limit protection, and expiry alerts in one calm workspace.',
  loginOverlayNote: 'English · हिन्दी · ಕನ್ನಡ · Encrypted patient login',
  emailTab: 'Email & Password',
  phoneOtpTab: 'Phone OTP',
  signIn: 'Sign in',
  signUp: 'Sign up',
  createAccount: 'Create Account',
  newHereSignUp: 'New here? Sign up',
  alreadyHaveAccount: 'Already have an account?',
  fullName: 'Full name',
  emailAddress: 'Email address',
  emailMustStartWithLetter: 'Email must start with a letter (a–z) and cannot begin with a number.',
  password: 'Password',
  mobileNumber: 'Mobile number (10 digits)',
  age: 'Age',
  bloodGroup: 'Blood group',
  emergencyContact: 'Emergency contact (optional, 10 digits)',
  sendOtp: 'Send OTP',
  resendOtp: 'Resend OTP',
  verificationCode: '6-digit verification code',
  verifyContinue: 'Verify & Continue',
  orContinueWith: 'or continue with',
  continueWithGoogle: 'Continue with Google',
  greetingMorning: 'Good morning',
  greetingAfternoon: 'Good afternoon',
  greetingEvening: 'Good evening',
  nextDose: 'Next dose',
  noDosesScheduledYet: 'Add your daily medications to start live countdowns, dosage safety limits, and expiry alerts.',
  kpiAdherence: 'Adherence Score',
  kpiDosesTaken: 'Doses Taken Today',
  kpiLowStock: 'Low Stock Alerts',
  kpiExpiryAlerts: 'Expiry Alerts',
  kpiActiveRx: 'Active Prescriptions',
  todayTimeline: "Today's Timeline",
  take: 'Take',
  taken: 'Taken',
  snooze10m: '15m',
  skip: 'Skip',
  edit: 'Edit',
  deleteReminder: 'Delete Reminder',
  saveChanges: 'Save Changes',
  saveReminder: 'Save Reminder',
  cancel: 'Cancel',
  upcoming: 'Upcoming',
  missed: 'Missed',
  snoozed: 'Snoozed',
  skipped: 'Skipped',
  lowStockAlertTitle: 'Low Stock Alert',
  orderRefillNow: 'Order Refill Now',
  lowStockWidgetTitle: 'Low Stock & Refills',
  stockHealthy: 'Stock levels look healthy',
  quickSymptomSearch: 'Quick Symptom Search',
  searchPlaceholder: 'Search by symptom (fever, migraine, allergy) or medicine name…',
  allFilter: 'All',
  otcOnly: 'OTC Only',
  rxRequired: 'Rx Required',
  expiryAll: 'All Status',
  expiryExpired: 'Expired',
  expirySoon: 'Expiring Soon',
  expiryValid: 'Valid',
  expiryAlertBannerTitle: 'Expiry Safety Alert',
  expiredBadge: 'Expired',
  expiringSoonBadge: 'Expiring Soon',
  validBadge: 'Valid',
  expiredAgo: 'expired {days}d ago',
  expiresInDays: 'expires in {days}d',
  dailyLimitLabel: 'Daily limit',
  approachingLimitWarning: 'Approaching daily limit ({used}/{max} units)',
  exceededLimitWarning: 'DAILY LIMIT EXCEEDED ({used}/{max} units)',
  confirmOverLimitTitle: 'Exceeds Daily Consumption Limit',
  confirmOverLimitBody: 'Logging this dose brings today’s total to {next} units, which exceeds your limit of {max} units for {name}. Are you sure you want to continue?',
  proceedAnyway: 'Confirm & Log Anyway',
  medicineNotFoundTitle: 'Medicine Not Found',
  medicineNotFoundDesc: 'We could not find a catalog match for “{query}”. Save it to your watchlist so you can track it or add it manually later.',
  saveSearchBtn: 'Save to Watchlist',
  savedToWatchlist: 'Saved!',
  savedSearchesTitle: 'Saved Medicine Searches',
  addAsDraftBtn: 'Add as Reminder',
  notClearlyVisible: 'Not clearly visible',
  reuploadPhoto: 'Re-upload Photo',
  uploadPhoto: 'Upload Photo',
  photoVerified: 'Photo clear',
  noRemindersTitle: 'No medications scheduled yet',
  noRemindersDesc: 'Add your daily prescriptions or search the symptom catalog to build your timeline and activate smart alarms.',
  addFirstMedicine: 'Add First Medicine',
  browseCatalog: 'Browse Catalog',
  alarmDueNow: 'Medication Due Now',
  alarmTestPreview: 'Test Alarm Preview',
  alarmMarkTaken: 'Mark as Taken',
  alarmSnooze: 'Snooze (15 min)',
  alarmDismiss: 'Dismiss',
  expiryDateLabel: 'Expiry date',
  maxDailyDosageLabel: 'Max daily dosage (red safety label)',
  maxDailyDosesLabel: 'Max units / day',
  orderOnline: 'Order Online',
  addToSchedule: 'Add to Schedule',
  uploadRxAndAdd: 'Upload Rx & Add',
  rxAttached: 'Rx attached',
  noPrescriptionsTitle: 'No prescriptions uploaded yet',
  noOrdersTitle: 'No pharmacy redirects yet',
  noStockTitle: 'Add a medication reminder to start tracking remaining pill stock.',
  activeInventoryTitle: 'Active Medicine Inventory',
  stockActivityTitle: 'Stock Activity Log',
  refill: 'Refill',
  adminSettingsTab: 'Settings',
  adminSecurityTitle: 'Account Security & Password',
  adminChangePasswordSubtitle: 'Update your administrator password. All active sessions will be signed out after the change.',
  currentPasswordLabel: 'Current Password',
  newPasswordLabel: 'New Password',
  confirmNewPasswordLabel: 'Confirm New Password',
  updatePasswordBtn: 'Update Password',
  updatingPasswordBtn: 'Updating…',
  showPasswordLabel: 'Show password',
  hidePasswordLabel: 'Hide password',
  adminForgotPasswordLink: 'Forgot Password?',
  adminForgotPasswordTitle: 'Admin Password Reset',
  adminForgotPasswordSubtitle: 'Enter your registered administrator Gmail or email address to receive a reset link.',
  adminForgotPasswordNeutral: 'If an admin account exists for that email, a password reset link has been sent.',
  adminResetReturnedNotice: 'If you completed your password reset via email, sign in below with your new administrator password.',
  adminWrongCurrentPassword: 'Your current password is incorrect. Please try again.',
  adminPasswordUpdatedRelogin: 'Administrator password updated successfully. Please sign in again with your new password.',
  adminPasswordSameAsCurrent: 'New password must be different from your current password.',
  adminPasswordMismatch: 'New password and confirm password do not match.',
  adminEnvOverrideNote: 'Note: A server-side ADMIN_PASSWORD secret is currently active. Updating your password here saves a new database password and signs out active sessions, but please also update ADMIN_PASSWORD in Settings → Secrets if you want the server override to match.',
  adminReloginNowBtn: 'Sign Out & Sign In Again',
  adminRequiresReloginNotice: 'Your previous sessions have been revoked for security.',
  adminSendResetLinkBtn: 'Send Reset Link',
};

const hi: TranslationStrings = {
  brandTagline: 'व्यक्तिगत दवा देखभाल',
  patientPortal: 'रोगी पोर्टल',
  navSchedule: 'आज का समय-सारणी',
  navSearch: 'लक्षण खोज',
  navStock: 'स्टॉक और रिफिल',
  navPrescriptions: 'नुस्खे (Rx)',
  navOrders: 'ऑर्डर इतिहास',
  signOut: 'साइन आउट',
  addMedicine: 'दवा जोड़ें',
  testAlarm: 'अलार्म जाँचें',
  enableAlerts: 'अलर्ट चालू करें',
  alertsEnabled: 'अलर्ट चालू है',
  alertsBlocked: 'अलर्ट बंद है',
  settings: 'सेटिंग्स',
  language: 'भाषा',
  dashboardTemplate: 'डैशबोर्ड लेआउट',
  templateClinical: 'क्लिनिकल कार्ड',
  templateCompact: 'संक्षिप्त टाइमलाइन',
  templateFocus: 'फोकस और रिफिल',
  loginHeroTitle: 'हर खुराक, रिफिल और एक्सपायरी जांच के साथ सुरक्षित रूप से समय पर रहें।',
  loginHeroSubtitle: 'स्मार्ट दवा अलार्म, लाल खुराक-सीमा चेतावनी, एक्सपायरी ट्रैकिंग और भरोसेमंद फ़ार्मेसी रिफिल के लिए आपका समर्पित रोगी साथी।',
  loginOverlayTag: 'रोगी सुरक्षा पहले',
  loginOverlayTitle: 'स्मार्ट रिमाइंडर, खुराक सीमा सुरक्षा और एक्सपायरी अलर्ट एक ही शांत पोर्टल में।',
  loginOverlayNote: 'English · हिन्दी · ಕನ್ನಡ · सुरक्षित रोगी लॉगिन',
  emailTab: 'ईमेल और पासवर्ड',
  phoneOtpTab: 'फ़ोन OTP',
  signIn: 'साइन इन',
  signUp: 'साइन अप',
  createAccount: 'खाता बनाएं',
  newHereSignUp: 'नए हैं? साइन अप करें',
  alreadyHaveAccount: 'पहले से खाता है?',
  fullName: 'पूरा नाम',
  emailAddress: 'ईमेल पता',
  emailMustStartWithLetter: 'ईमेल एक अक्षर (a–z) से शुरू होना चाहिए और किसी संख्या या विशेष चिह्न से शुरू नहीं हो सकता।',
  password: 'पासवर्ड',
  mobileNumber: 'मोबाइल नंबर (10 अंक)',
  age: 'आयु',
  bloodGroup: 'रक्त समूह',
  emergencyContact: 'आपातकालीन संपर्क (वैकल्पिक, 10 अंक)',
  sendOtp: 'OTP भेजें',
  resendOtp: 'OTP फिर से भेजें',
  verificationCode: '6-अंकों का सत्यापन कोड',
  verifyContinue: 'सत्यापित करें और आगे बढ़ें',
  orContinueWith: 'या इसके साथ जारी रखें',
  continueWithGoogle: 'Google के साथ जारी रखें',
  greetingMorning: 'सुप्रभात',
  greetingAfternoon: 'नमस्कार',
  greetingEvening: 'शुभ संध्या',
  nextDose: 'अगली खुराक',
  noDosesScheduledYet: 'लाइव काउंटडाउन, खुराक सीमा चेतावनी और एक्सपायरी अलर्ट पाने के लिए अपनी दैनिक दवाएं जोड़ें।',
  kpiAdherence: 'पालन स्कोर',
  kpiDosesTaken: 'आज ली गई खुराकें',
  kpiLowStock: 'कम स्टॉक अलर्ट',
  kpiExpiryAlerts: 'एक्सपायरी अलर्ट',
  kpiActiveRx: 'सक्रिय नुस्खे',
  todayTimeline: 'आज की टाइमलाइन',
  take: 'लें',
  taken: 'ली गई',
  snooze10m: '15मि',
  skip: 'छोड़ें',
  edit: 'संपादित करें',
  deleteReminder: 'रिमाइंडर हटाएं',
  saveChanges: 'बदलाव सहेजें',
  saveReminder: 'रिमाइंडर सहेजें',
  cancel: 'रद्द करें',
  upcoming: 'आगामी',
  missed: 'छूटी हुई',
  snoozed: 'स्नूज़',
  skipped: 'छोड़ी गई',
  lowStockAlertTitle: 'कम स्टॉक चेतावनी',
  orderRefillNow: 'अभी रिफिल ऑर्डर करें',
  lowStockWidgetTitle: 'कम स्टॉक और रिफिल',
  stockHealthy: 'स्टॉक पर्याप्त है',
  quickSymptomSearch: 'त्वरित लक्षण खोज',
  searchPlaceholder: 'लक्षण (बुखार, माइग्रेन, एलर्जी) या दवा के नाम से खोजें…',
  allFilter: 'सभी',
  otcOnly: 'केवल OTC',
  rxRequired: 'Rx आवश्यक',
  expiryAll: 'सभी स्थिति',
  expiryExpired: 'समाप्त (Expired)',
  expirySoon: 'जल्द समाप्त',
  expiryValid: 'वैध',
  expiryAlertBannerTitle: 'एक्सपायरी सुरक्षा चेतावनी',
  expiredBadge: 'समाप्त',
  expiringSoonBadge: 'जल्द समाप्त',
  validBadge: 'वैध',
  expiredAgo: '{days} दिन पहले समाप्त',
  expiresInDays: '{days} दिन में समाप्त',
  dailyLimitLabel: 'दैनिक सीमा',
  approachingLimitWarning: 'दैनिक सीमा के करीब ({used}/{max} यूनिट)',
  exceededLimitWarning: 'दैनिक सीमा पार ({used}/{max} यूनिट)',
  confirmOverLimitTitle: 'दैनिक सेवन सीमा से अधिक',
  confirmOverLimitBody: 'यह खुराक जोड़ने से {name} की आज की कुल मात्रा {next} यूनिट हो जाएगी, जो आपकी सीमा {max} से अधिक है। क्या आप जारी रखना चाहते हैं?',
  proceedAnyway: 'पुष्टि करें और दर्ज करें',
  medicineNotFoundTitle: 'दवा नहीं मिली',
  medicineNotFoundDesc: '“{query}” के लिए कोई मेल नहीं मिला। इसे अपनी सूची में सहेजें ताकि बाद में देख सकें या मैन्युअल रूप से जोड़ सकें।',
  saveSearchBtn: 'सूची में सहेजें',
  savedToWatchlist: 'सहेजा गया!',
  savedSearchesTitle: 'सहेजी गई दवा खोजें',
  addAsDraftBtn: 'रिमाइंडर के रूप में जोड़ें',
  notClearlyVisible: 'स्पष्ट दिखाई नहीं दे रहा',
  reuploadPhoto: 'फ़ोटो दोबारा अपलोड करें',
  uploadPhoto: 'फ़ोटो अपलोड करें',
  photoVerified: 'फ़ोटो स्पष्ट है',
  noRemindersTitle: 'अभी कोई दवा निर्धारित नहीं है',
  noRemindersDesc: 'अपनी टाइमलाइन बनाने और स्मार्ट अलार्म चालू करने के लिए दवा जोड़ें या लक्षण सूची खोजें।',
  addFirstMedicine: 'पहली दवा जोड़ें',
  browseCatalog: 'सूची देखें',
  alarmDueNow: 'दवा लेने का समय',
  alarmTestPreview: 'टेस्ट अलार्म प्रीव्यू',
  alarmMarkTaken: 'ली गई चिह्नित करें',
  alarmSnooze: 'स्नूज़ (15 मिनट)',
  alarmDismiss: 'बंद करें',
  expiryDateLabel: 'समाप्ति तिथि (Expiry)',
  maxDailyDosageLabel: 'अधिकतम दैनिक खुराक (लाल सुरक्षा लेबल)',
  maxDailyDosesLabel: 'अधिकतम यूनिट / दिन',
  orderOnline: 'ऑनलाइन ऑर्डर',
  addToSchedule: 'समय-सारणी में जोड़ें',
  uploadRxAndAdd: 'Rx अपलोड करें और जोड़ें',
  rxAttached: 'Rx संलग्न',
  noPrescriptionsTitle: 'अभी कोई नुस्खा अपलोड नहीं है',
  noOrdersTitle: 'अभी कोई फ़ार्मेसी ऑर्डर लिंक नहीं खुला',
  noStockTitle: 'दवा का स्टॉक ट्रैक करने के लिए रिमाइंडर जोड़ें।',
  activeInventoryTitle: 'सक्रिय दवा सूची',
  stockActivityTitle: 'स्टॉक गतिविधि लॉग',
  refill: 'रिफिल',
  adminSettingsTab: 'सेटिंग्स',
  adminSecurityTitle: 'खाता सुरक्षा और पासवर्ड',
  adminChangePasswordSubtitle: 'अपना एडमिनिस्ट्रेटर पासवर्ड बदलें। बदलाव के बाद सभी सक्रिय सत्र साइन आउट कर दिए जाएंगे।',
  currentPasswordLabel: 'वर्तमान पासवर्ड',
  newPasswordLabel: 'नया पासवर्ड',
  confirmNewPasswordLabel: 'नए पासवर्ड की पुष्टि करें',
  updatePasswordBtn: 'पासवर्ड अपडेट करें',
  updatingPasswordBtn: 'अपडेट हो रहा है…',
  showPasswordLabel: 'पासवर्ड दिखाएं',
  hidePasswordLabel: 'पासवर्ड छिपाएं',
  adminForgotPasswordLink: 'पासवर्ड भूल गए?',
  adminForgotPasswordTitle: 'एडमिन पासवर्ड रीसेट',
  adminForgotPasswordSubtitle: 'रीसेट लिंक प्राप्त करने के लिए अपना पंजीकृत एडमिन Gmail या ईमेल पता दर्ज करें।',
  adminForgotPasswordNeutral: 'यदि इस ईमेल के लिए कोई एडमिन खाता मौजूद है, तो पासवर्ड रीसेट लिंक भेज दिया गया है।',
  adminResetReturnedNotice: 'यदि आपने ईमेल द्वारा पासवर्ड रीसेट पूरा कर लिया है, तो अपने नए एडमिन पासवर्ड से साइन इन करें।',
  adminWrongCurrentPassword: 'आपका वर्तमान पासवर्ड गलत है। कृपया पुनः प्रयास करें।',
  adminPasswordUpdatedRelogin: 'एडमिनिस्ट्रेटर पासवर्ड सफलतापूर्वक अपडेट हो गया। कृपया नए पासवर्ड से दोबारा साइन इन करें।',
  adminPasswordSameAsCurrent: 'नया पासवर्ड आपके वर्तमान पासवर्ड से अलग होना चाहिए।',
  adminPasswordMismatch: 'नया पासवर्ड और पुष्टि पासवर्ड मेल नहीं खाते।',
  adminEnvOverrideNote: 'नोट: सर्वर-साइड ADMIN_PASSWORD सीक्रेट अभी सक्रिय है। यहां पासवर्ड बदलने से नया डेटाबेस पासवर्ड सेव होता है और सत्र समाप्त होते हैं, लेकिन सर्वर ओवरराइड मिलाने के लिए Settings → Secrets में ADMIN_PASSWORD भी अपडेट करें।',
  adminReloginNowBtn: 'साइन आउट करें और फिर साइन इन करें',
  adminRequiresReloginNotice: 'सुरक्षा के लिए आपके पुराने सभी सत्र रद्द कर दिए गए हैं।',
  adminSendResetLinkBtn: 'रीसेट लिंक भेजें',
};

const kn: TranslationStrings = {
  brandTagline: 'ವೈಯಕ್ತಿಕ ಔಷಧ ಆರೈಕೆ',
  patientPortal: 'ರೋಗಿ ಪೋರ್ಟಲ್',
  navSchedule: 'ಇಂದಿನ ವೇಳಾಪಟ್ಟಿ',
  navSearch: 'ಲಕ್ಷಣ ಹುಡುಕಾಟ',
  navStock: 'ಸ್ಟಾಕ್ ಮತ್ತು ರೀಫಿಲ್',
  navPrescriptions: 'ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್‌ಗಳು',
  navOrders: 'ಆರ್ಡರ್ ಇತಿಹಾಸ',
  signOut: 'ಸೈನ್ ಔಟ್',
  addMedicine: 'ಔಷಧ ಸೇರಿಸಿ',
  testAlarm: 'ಅಲಾರಾಂ ಪರೀಕ್ಷಿಸಿ',
  enableAlerts: 'ಎಚ್ಚರಿಕೆ ಆನ್ ಮಾಡಿ',
  alertsEnabled: 'ಎಚ್ಚರಿಕೆ ಆನ್ ಇದೆ',
  alertsBlocked: 'ಎಚ್ಚರಿಕೆ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ',
  settings: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
  language: 'ಭಾಷೆ',
  dashboardTemplate: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ವಿನ್ಯಾಸ',
  templateClinical: 'ಕ್ಲಿನಿಕಲ್ ಕಾರ್ಡ್‌ಗಳು',
  templateCompact: 'ಸಂಕ್ಷಿಪ್ತ ಟೈಮ್‌ಲೈನ್',
  templateFocus: 'ಫೋಕಸ್ ಮತ್ತು ರೀಫಿಲ್',
  loginHeroTitle: 'ಪ್ರತಿ ಡೋಸ್, ರೀಫಿಲ್ ಮತ್ತು ಅವಧಿ ಮುಗಿಯುವ ಪರಿಶೀಲನೆಯೊಂದಿಗೆ ಸುರಕ್ಷಿತವಾಗಿರಿ.',
  loginHeroSubtitle: 'ಸ್ಮಾರ್ಟ್ ಔಷಧ ಅಲಾರಾಂ, ಕೆಂಪು ಡೋಸೇಜ್ ಮಿತಿ ಎಚ್ಚರಿಕೆಗಳು, ಎಕ್ಸ್‌ಪೈರಿ ಟ್ರ್ಯಾಕಿಂಗ್ ಮತ್ತು ಫಾರ್ಮಸಿ ರೀಫಿಲ್‌ಗಾಗಿ ನಿಮ್ಮ ರೋಗಿ ಸಹಾಯಕ.',
  loginOverlayTag: 'ರೋಗಿಯ ಸುರಕ್ಷತೆ ಮೊದಲು',
  loginOverlayTitle: 'ಸ್ಮಾರ್ಟ್ ಜ್ಞಾಪನೆಗಳು, ಡೋಸೇಜ್ ಮಿತಿ ರಕ್ಷಣೆ ಮತ್ತು ಎಕ್ಸ್‌ಪೈರಿ ಎಚ್ಚರಿಕೆಗಳು ಒಂದೇ ಸ್ಥಳದಲ್ಲಿ.',
  loginOverlayNote: 'English · हिन्दी · ಕನ್ನಡ · ಸುರಕ್ಷಿತ ರೋಗಿ ಲಾಗಿನ್',
  emailTab: 'ಇಮೇಲ್ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್',
  phoneOtpTab: 'ಫೋನ್ OTP',
  signIn: 'ಸೈನ್ ಇನ್',
  signUp: 'ಸೈನ್ ಅಪ್',
  createAccount: 'ಖಾತೆ ತೆರೆಯಿರಿ',
  newHereSignUp: 'ಹೊಸಬರೇ? ಸೈನ್ ಅಪ್ ಮಾಡಿ',
  alreadyHaveAccount: 'ಈಗಾಗಲೇ ಖಾತೆ ಇದೆಯೇ?',
  fullName: 'ಪೂರ್ಣ ಹೆಸರು',
  emailAddress: 'ಇಮೇಲ್ ವಿಳಾಸ',
  emailMustStartWithLetter: 'ಇಮೇಲ್ ಅಕ್ಷರದಿಂದ (a–z) ಪ್ರಾರಂಭವಾಗಬೇಕು ಮತ್ತು ಸಂಖ್ಯೆ ಅಥವಾ ವಿಶೇಷ ಚಿಹ್ನೆಯಿಂದ ಪ್ರಾರಂಭವಾಗಬಾರದು.',
  password: 'ಪಾಸ್‌ವರ್ಡ್',
  mobileNumber: 'ಮೊಬೈಲ್ ಸಂಖ್ಯೆ (10 ಅಂಕಿಗಳು)',
  age: 'ವಯಸ್ಸು',
  bloodGroup: 'ರಕ್ತದ ಗುಂಪು',
  emergencyContact: 'ತುರ್ತು ಸಂಪರ್ಕ (ಐಚ್ಛಿಕ, 10 ಅಂಕಿಗಳು)',
  sendOtp: 'OTP ಕಳುಹಿಸಿ',
  resendOtp: 'OTP ಮರುಕಳುಹಿಸಿ',
  verificationCode: '6-ಅಂಕಿಯ ಪರಿಶೀಲನಾ ಕೋಡ್',
  verifyContinue: 'ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಮುಂದುವರಿಯಿರಿ',
  orContinueWith: 'ಅಥವಾ ಇದರೊಂದಿಗೆ ಮುಂದುವರಿಯಿರಿ',
  continueWithGoogle: 'Google ಜೊತೆ ಮುಂದುವರಿಯಿರಿ',
  greetingMorning: 'ಶುಭೋದಯ',
  greetingAfternoon: 'ನಮಸ್ಕಾರ',
  greetingEvening: 'ಶುಭ ಸಂಜೆ',
  nextDose: 'ಮುಂದಿನ ಡೋಸ್',
  noDosesScheduledYet: 'ಲೈವ್ ಕೌಂಟ್‌ಡೌನ್, ಡೋಸೇಜ್ ಮಿತಿ ಮತ್ತು ಎಕ್ಸ್‌ಪೈರಿ ಎಚ್ಚರಿಕೆಗಳಿಗಾಗಿ ನಿಮ್ಮ ಔಷಧಗಳನ್ನು ಸೇರಿಸಿ.',
  kpiAdherence: 'ಪಾಲನೆ ಸ್ಕೋರ್',
  kpiDosesTaken: 'ಇಂದು ತೆಗೆದುಕೊಂಡ ಡೋಸ್',
  kpiLowStock: 'ಕಡಿಮೆ ಸ್ಟಾಕ್ ಎಚ್ಚರಿಕೆ',
  kpiExpiryAlerts: 'ಎಕ್ಸ್‌ಪೈರಿ ಎಚ್ಚರಿಕೆ',
  kpiActiveRx: 'ಸಕ್ರಿಯ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್',
  todayTimeline: 'ಇಂದಿನ ಟೈಮ್‌ಲೈನ್',
  take: 'ತೆಗೆದುಕೊಳ್ಳಿ',
  taken: 'ತೆಗೆದುಕೊಳ್ಳಲಾಗಿದೆ',
  snooze10m: '15ನಿ',
  skip: 'ಬಿಡಿ',
  edit: 'ತಿದ್ದುಪಡಿ',
  deleteReminder: 'ಜ್ಞಾಪನೆ ಅಳಿಸಿ',
  saveChanges: 'ಬದಲಾವಣೆ ಉಳಿಸಿ',
  saveReminder: 'ಜ್ಞಾಪನೆ ಉಳಿಸಿ',
  cancel: 'ರದ್ದು',
  upcoming: 'ಮುಂಬರುವ',
  missed: 'ತಪ್ಪಿದ',
  snoozed: 'ಸ್ನೂಜ್',
  skipped: 'ಬಿಡಲಾಗಿದೆ',
  lowStockAlertTitle: 'ಕಡಿಮೆ ಸ್ಟಾಕ್ ಎಚ್ಚರಿಕೆ',
  orderRefillNow: 'ಈಗಲೇ ರೀಫಿಲ್ ಆರ್ಡರ್ ಮಾಡಿ',
  lowStockWidgetTitle: 'ಕಡಿಮೆ ಸ್ಟಾಕ್ ಮತ್ತು ರೀಫಿಲ್',
  stockHealthy: 'ಸ್ಟಾಕ್ ಸಾಕಷ್ಟಿದೆ',
  quickSymptomSearch: 'ತ್ವರಿತ ಲಕ್ಷಣ ಹುಡುಕಾಟ',
  searchPlaceholder: 'ಲಕ್ಷಣ (ಜ್ವರ, ಮೈಗ್ರೇನ್, ಅಲರ್ಜಿ) ಅಥವಾ ಔಷಧ ಹೆಸರಿನಿಂದ ಹುಡುಕಿ…',
  allFilter: 'ಎಲ್ಲಾ',
  otcOnly: 'OTC ಮಾತ್ರ',
  rxRequired: 'Rx ಅಗತ್ಯವಿದೆ',
  expiryAll: 'ಎಲ್ಲಾ ಸ್ಥಿತಿ',
  expiryExpired: 'ಅವಧಿ ಮುಗಿದಿದೆ',
  expirySoon: 'ಶೀಘ್ರ ಮುಕ್ತಾಯ',
  expiryValid: 'ಮಾನ್ಯ',
  expiryAlertBannerTitle: 'ಎಕ್ಸ್‌ಪೈರಿ ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ',
  expiredBadge: 'ಅವಧಿ ಮುಗಿದಿದೆ',
  expiringSoonBadge: 'ಶೀಘ್ರ ಮುಕ್ತಾಯ',
  validBadge: 'ಮಾನ್ಯ',
  expiredAgo: '{days} ದಿನದ ಹಿಂದೆ ಮುಗಿದಿದೆ',
  expiresInDays: '{days} ದಿನದಲ್ಲಿ ಮುಗಿಯುತ್ತದೆ',
  dailyLimitLabel: 'ದೈನಂದಿನ ಮಿತಿ',
  approachingLimitWarning: 'ದೈನಂದಿನ ಮಿತಿ ಹತ್ತಿರದಲ್ಲಿದೆ ({used}/{max})',
  exceededLimitWarning: 'ದೈನಂದಿನ ಮಿತಿ ಮೀರಿದೆ ({used}/{max})',
  confirmOverLimitTitle: 'ದೈನಂದಿನ ಸೇವನೆ ಮಿತಿ ಮೀರಿದೆ',
  confirmOverLimitBody: 'ಈ ಡೋಸ್ ದಾಖಲಿಸಿದರೆ {name} ನ ಇಂದಿನ ಒಟ್ಟು {next} ಯೂನಿಟ್ ಆಗುತ್ತದೆ, ಇದು ನಿಮ್ಮ {max} ಮಿತಿಯನ್ನು ಮೀರುತ್ತದೆ. ಮುಂದುವರಿಯಬೇಕೇ?',
  proceedAnyway: 'ಖಚಿತಪಡಿಸಿ ಮತ್ತು ದಾಖಲಿಸಿ',
  medicineNotFoundTitle: 'ಔಷಧ ಕಂಡುಬಂದಿಲ್ಲ',
  medicineNotFoundDesc: '“{query}” ಗೆ ಯಾವುದೇ ಹೊಂದಾಣಿಕೆ ಸಿಗಲಿಲ್ಲ. ನಂತರ ಪರಿಶೀಲಿಸಲು ಅಥವಾ ಕೈಯಾರೆ ಸೇರಿಸಲು ಇದನ್ನು ಉಳಿಸಿ.',
  saveSearchBtn: 'ಪಟ್ಟಿಯಲ್ಲಿ ಉಳಿಸಿ',
  savedToWatchlist: 'ಉಳಿಸಲಾಗಿದೆ!',
  savedSearchesTitle: 'ಉಳಿಸಿದ ಔಷಧ ಹುಡುಕಾಟಗಳು',
  addAsDraftBtn: 'ಜ್ಞಾಪನೆಯಾಗಿ ಸೇರಿಸಿ',
  notClearlyVisible: 'ಸ್ಪಷ್ಟವಾಗಿ ಕಾಣುತ್ತಿಲ್ಲ',
  reuploadPhoto: 'ಫೋಟೋ ಮತ್ತೆ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
  uploadPhoto: 'ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
  photoVerified: 'ಫೋಟೋ ಸ್ಪಷ್ಟವಾಗಿದೆ',
  noRemindersTitle: 'ಇನ್ನೂ ಯಾವುದೇ ಔಷಧ ನಿಗದಿಯಾಗಿಲ್ಲ',
  noRemindersDesc: 'ಟೈಮ್‌ಲೈನ್ ನಿರ್ಮಿಸಲು ಮತ್ತು ಅಲಾರಾಂ ಆನ್ ಮಾಡಲು ನಿಮ್ಮ ಔಷಧಗಳನ್ನು ಸೇರಿಸಿ.',
  addFirstMedicine: 'ಮೊದಲ ಔಷಧ ಸೇರಿಸಿ',
  browseCatalog: 'ಪಟ್ಟಿ ನೋಡಿ',
  alarmDueNow: 'ಔಷಧ ತೆಗೆದುಕೊಳ್ಳುವ ಸಮಯ',
  alarmTestPreview: 'ಟೆಸ್ಟ್ ಅಲಾರಾಂ ಪೂರ್ವವೀಕ್ಷಣೆ',
  alarmMarkTaken: 'ತೆಗೆದುಕೊಂಡೆ ಎಂದು ಗುರುತಿಸಿ',
  alarmSnooze: 'ಸ್ನೂಜ್ (15 ನಿಮಿಷ)',
  alarmDismiss: 'ಮುಚ್ಚಿ',
  expiryDateLabel: 'ಅವಧಿ ಮುಗಿಯುವ ದಿನಾಂಕ',
  maxDailyDosageLabel: 'ಗರಿಷ್ಠ ದೈನಂದಿನ ಡೋಸೇಜ್ (ಕೆಂಪು ಎಚ್ಚರಿಕೆ)',
  maxDailyDosesLabel: 'ಗರಿಷ್ಠ ಯೂನಿಟ್ / ದಿನ',
  orderOnline: 'ಆನ್‌ಲೈನ್ ಆರ್ಡರ್',
  addToSchedule: 'ವೇಳಾಪಟ್ಟಿಗೆ ಸೇರಿಸಿ',
  uploadRxAndAdd: 'Rx ಅಪ್‌ಲೋಡ್ ಮಾಡಿ ಸೇರಿಸಿ',
  rxAttached: 'Rx ಲಗತ್ತಿಸಲಾಗಿದೆ',
  noPrescriptionsTitle: 'ಇನ್ನೂ ಯಾವುದೇ ಪ್ರಿಸ್ಕ್ರಿಪ್ಷನ್ ಅಪ್‌ಲೋಡ್ ಆಗಿಲ್ಲ',
  noOrdersTitle: 'ಇನ್ನೂ ಯಾವುದೇ ಫಾರ್ಮಸಿ ಲಿಂಕ್ ತೆರೆದಿಲ್ಲ',
  noStockTitle: 'ಸ್ಟಾಕ್ ಟ್ರ್ಯಾಕ್ ಮಾಡಲು ಜ್ಞಾಪನೆ ಸೇರಿಸಿ.',
  activeInventoryTitle: 'ಸಕ್ರಿಯ ಔಷಧ ದಾಸ್ತಾನು',
  stockActivityTitle: 'ಸ್ಟಾಕ್ ಚಟುವಟಿಕೆ ಲಾಗ್',
  refill: 'ರೀಫಿಲ್',
  adminSettingsTab: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
  adminSecurityTitle: 'ಖಾತೆ ಭದ್ರತೆ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್',
  adminChangePasswordSubtitle: 'ನಿಮ್ಮ ನಿರ್ವಾಹಕ ಪಾಸ್‌ವರ್ಡ್ ಅನ್ನು ನವೀಕರಿಸಿ. ಬದಲಾವಣೆಯ ನಂತರ ಎಲ್ಲಾ ಸಕ್ರಿಯ ಸೆಷನ್‌ಗಳು ಸೈನ್ ಔಟ್ ಆಗುತ್ತವೆ.',
  currentPasswordLabel: 'ಪ್ರಸ್ತುತ ಪಾಸ್‌ವರ್ಡ್',
  newPasswordLabel: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್',
  confirmNewPasswordLabel: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ದೃಢೀಕರಿಸಿ',
  updatePasswordBtn: 'ಪಾಸ್‌ವರ್ಡ್ ನವೀಕರಿಸಿ',
  updatingPasswordBtn: 'ನವೀಕರಿಸಲಾಗುತ್ತಿದೆ…',
  showPasswordLabel: 'ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ',
  hidePasswordLabel: 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ',
  adminForgotPasswordLink: 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿರಾ?',
  adminForgotPasswordTitle: 'ಅಡ್ಮಿನ್ ಪಾಸ್‌ವರ್ಡ್ ರೀಸೆಟ್',
  adminForgotPasswordSubtitle: 'ರೀಸೆಟ್ ಲಿಂಕ್ ಪಡೆಯಲು ನಿಮ್ಮ ನೋಂದಾಯಿತ ಅಡ್ಮಿನ್ Gmail ಅಥವಾ ಇಮೇಲ್ ವಿಳಾಸವನ್ನು ನಮೂದಿಸಿ.',
  adminForgotPasswordNeutral: 'ಈ ಇಮೇಲ್‌ಗೆ ಅಡ್ಮಿನ್ ಖಾತೆ ಇದ್ದರೆ, ಪಾಸ್‌ವರ್ಡ್ ರೀಸೆಟ್ ಲಿಂಕ್ ಕಳುಹಿಸಲಾಗಿದೆ.',
  adminResetReturnedNotice: 'ನೀವು ಇಮೇಲ್ ಮೂಲಕ ಪಾಸ್‌ವರ್ಡ್ ರೀಸೆಟ್ ಪೂರ್ಣಗೊಳಿಸಿದ್ದರೆ, ನಿಮ್ಮ ಹೊಸ ಅಡ್ಮಿನ್ ಪಾಸ್‌ವರ್ಡ್‌ನೊಂದಿಗೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
  adminWrongCurrentPassword: 'ನಿಮ್ಮ ಪ್ರಸ್ತುತ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
  adminPasswordUpdatedRelogin: 'ನಿರ್ವಾಹಕ ಪಾಸ್‌ವರ್ಡ್ ಯಶಸ್ವಿಯಾಗಿ ನವೀಕರಿಸಲಾಗಿದೆ. ದಯವಿಟ್ಟು ಹೊಸ ಪಾಸ್‌ವರ್ಡ್‌ನೊಂದಿಗೆ ಮತ್ತೆ ಸೈನ್ ಇನ್ ಮಾಡಿ.',
  adminPasswordSameAsCurrent: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಪ್ರಸ್ತುತ ಪಾಸ್‌ವರ್ಡ್‌ಗಿಂತ ಭಿನ್ನವಾಗಿರಬೇಕು.',
  adminPasswordMismatch: 'ಹೊಸ ಪಾಸ್‌ವರ್ಡ್ ಮತ್ತು ದೃಢೀಕರಣ ಪಾಸ್‌ವರ್ಡ್ ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.',
  adminEnvOverrideNote: 'ಗಮನಿಸಿ: ಸರ್ವರ್-ಸೈಡ್ ADMIN_PASSWORD ಸೀಕ್ರೆಟ್ ಪ್ರಸ್ತುತ ಸಕ್ರಿಯವಾಗಿದೆ. ಇಲ್ಲಿ ಬದಲಾಯಿಸಿದರೆ ಹೊಸ ಡೇಟಾಬೇಸ್ ಪಾಸ್‌ವರ್ಡ್ ಉಳಿಸಲಾಗುತ್ತದೆ ಮತ್ತು ಸೆಷನ್‌ಗಳು ರದ್ದಾಗುತ್ತವೆ; ಸರ್ವರ್ ಓವರ್‌ರೈಡ್ ಹೊಂದಿಸಲು Settings → Secrets ನಲ್ಲಿ ADMIN_PASSWORD ಅನ್ನೂ ನವೀಕರಿಸಿ.',
  adminReloginNowBtn: 'ಸೈನ್ ಔಟ್ ಮಾಡಿ ಮತ್ತೆ ಸೈನ್ ಇನ್ ಮಾಡಿ',
  adminRequiresReloginNotice: 'ಭದ್ರತೆಗಾಗಿ ನಿಮ್ಮ ಹಳೆಯ ಸೆಷನ್‌ಗಳನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ.',
  adminSendResetLinkBtn: 'ರೀಸೆಟ್ ಲಿಂಕ್ ಕಳುಹಿಸಿ',
};

const DICT: Record<AppLanguage, TranslationStrings> = { en, hi, kn };

export function getTranslations(lang: AppLanguage): TranslationStrings {
  return DICT[lang] ?? en;
}

export function formatTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? ''));
}

export function loadSavedLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (raw === 'hi' || raw === 'kn' || raw === 'en') return raw;
  } catch {
    // Ignore storage error
  }
  return 'en';
}

export function saveLanguageLocal(lang: AppLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage error
  }
}

export interface LanguageContextValue {
  language: AppLanguage;
  t: TranslationStrings;
  setLanguage: (lang: AppLanguage) => void;
}

export const LanguageContext = createContext<LanguageContextValue>({
  language: 'en',
  t: en,
  setLanguage: () => {},
});

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
