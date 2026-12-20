import { useState, type FormEvent } from 'react';
import type { AppUser } from '../types.ts';
import { apiFetch } from '../lib/api.ts';
import { detectDefaultCountryCode, isValidTenDigitPhone } from '../lib/phone.ts';
import { useLanguage } from '../lib/i18n.ts';
import { PhoneInput } from './PhoneInput.tsx';
import { BrandLogo } from './BrandLogo.tsx';

interface OnboardingModalProps {
  firebaseUser: { uid: string; email: string; name: string };
  onComplete: (user: AppUser) => void;
  onCancel: () => void;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export function OnboardingModal({
  firebaseUser,
  onComplete,
  onCancel,
}: OnboardingModalProps) {
  const { language, t } = useLanguage();
  const [name, setName] = useState(firebaseUser.name || '');
  const [countryCode, setCountryCode] = useState(() => detectDefaultCountryCode());
  const [phoneDigits, setPhoneDigits] = useState('');
  const [age, setAge] = useState('');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [emergencyCode, setEmergencyCode] = useState(() => detectDefaultCountryCode());
  const [emergencyDigits, setEmergencyDigits] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const phoneValid = phoneDigits.length === 0 || isValidTenDigitPhone(phoneDigits);
  const emergencyValid = emergencyDigits.length === 0 || isValidTenDigitPhone(emergencyDigits);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!phoneValid) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!emergencyValid) {
      setError('Please enter a valid 10-digit emergency contact number.');
      return;
    }
    setSubmitting(true);
    setError(null);
    const fullPhone = phoneDigits ? `${countryCode}${phoneDigits}` : '';
    const fullEmergency = emergencyDigits ? `${emergencyCode}${emergencyDigits}` : '';
    try {
      const res = await apiFetch<{ user: AppUser }>('/api/auth/onboard', {
        method: 'POST',
        body: JSON.stringify({
          name,
          phone: fullPhone,
          age,
          bloodGroup,
          emergencyContact: fullEmergency,
          preferredLanguage: language,
        }),
      });
      onComplete(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F4F8F8] flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <div className="mb-4">
          <BrandLogo sizeClass="h-9 w-9" showWordmark wordmarkClassName="text-base" />
        </div>
        <p className="text-xs font-semibold text-teal-700">{t.patientPortal}</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">{t.createAccount}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {firebaseUser.email}
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t.fullName}</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <PhoneInput
              id="onboard-phone"
              label={t.mobileNumber}
              countryCode={countryCode}
              onCountryCodeChange={setCountryCode}
              digits={phoneDigits}
              onDigitsChange={setPhoneDigits}
            />
          </div>

          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.age}</label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.bloodGroup}</label>
                <select
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
                >
                  {BLOOD_GROUPS.map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <PhoneInput
              id="onboard-emergency"
              label={t.emergencyContact}
              countryCode={emergencyCode}
              onCountryCodeChange={setEmergencyCode}
              digits={emergencyDigits}
              onDigitsChange={setEmergencyDigits}
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t.signOut}
            </button>
            <button
              type="submit"
              disabled={submitting || !phoneValid || !emergencyValid}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving…' : 'Enter MediBridge'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
