import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  FileText,
  FolderHeart,
  Trash2,
  Upload,
  X,
  Eye,
  Download,
  AlertCircle,
  Loader2,
  Plus,
} from 'lucide-react';
import type { HealthRecord } from '../types.ts';
import { apiFetch } from '../lib/api.ts';

interface HealthRecordsPanelProps {
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
  blurPreviews?: boolean;
}

const RECORD_CATEGORIES = [
  'Lab Report',
  'Imaging',
  'Discharge Summary',
  'Vaccination',
  'Prescription',
  'Report',
];

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function HealthRecordsPanel({ onToast, blurPreviews = false }: HealthRecordsPanelProps) {
  const [records, setRecords] = useState<HealthRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  // Add form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Lab Report');
  const [recordDate, setRecordDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [doctorOrLab, setDoctorOrLab] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    size: number;
    dataUrl: string;
    source: 'camera' | 'upload';
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Live camera capture state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const fallbackCaptureInputRef = useRef<HTMLInputElement | null>(null);

  // Preview / delete confirm
  const [previewRecord, setPreviewRecord] = useState<HealthRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HealthRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ records: HealthRecord[] }>('/api/health-records');
      setRecords(res.records || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load health records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const openCamera = async () => {
    setCameraError(null);
    setFormError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live camera is unavailable in this browser. Opening device photo capture instead.');
      fallbackCaptureInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      setCameraError('Camera access was denied or unavailable. Use "Select File" or device camera fallback.');
      fallbackCaptureInputRef.current?.click();
    }
  };

  const captureSnapshot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Camera feed is still warming up. Please try again.');
      return;
    }
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const base64Len = dataUrl.split(',')[1]?.length || 0;
    const approxBytes = Math.round((base64Len * 3) / 4);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    setSelectedFile({
      name: `camera-record-${stamp}.jpg`,
      mimeType: 'image/jpeg',
      size: approxBytes,
      dataUrl,
      source: 'camera',
    });
    if (!title.trim()) {
      setTitle(`Captured Record (${new Date().toLocaleDateString()})`);
    }
    stopCamera();
    setShowAddForm(true);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>, source: 'camera' | 'upload') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    const normalizedMime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
    if (!ALLOWED_TYPES.has(normalizedMime)) {
      setFormError('Please select a PDF, JPG, PNG, or WEBP file.');
      return;
    }
    if (file.size > MAX_BYTES) {
      setFormError('Selected file must be under 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedFile({
          name: file.name,
          mimeType: normalizedMime,
          size: file.size,
          dataUrl: reader.result,
          source,
        });
        if (!title.trim()) {
          setTitle(file.name.replace(/\.[^/.]+$/, '').slice(0, 100));
        }
        setShowAddForm(true);
      }
    };
    reader.onerror = () => setFormError('Could not read the selected file.');
    reader.readAsDataURL(file);
  };

  const resetForm = () => {
    setTitle('');
    setCategory('Lab Report');
    setRecordDate(new Date().toISOString().slice(0, 10));
    setDoctorOrLab('');
    setNotes('');
    setSelectedFile(null);
    setFormError(null);
    setCameraError(null);
    stopCamera();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Please enter a title for this health record.');
      return;
    }
    if (!selectedFile) {
      setFormError('Please capture a photo with the camera or select a PDF/image file.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ record: HealthRecord }>('/api/health-records', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          recordDate,
          doctorOrLab: doctorOrLab.trim() || null,
          notes: notes.trim() || null,
          fileName: selectedFile.name,
          fileMimeType: selectedFile.mimeType,
          fileSize: selectedFile.size,
          fileDataUrl: selectedFile.dataUrl,
          source: selectedFile.source,
        }),
      });
      setRecords((prev) => [res.record, ...prev]);
      resetForm();
      setShowAddForm(false);
      onToast('success', 'Health record saved securely.');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save health record.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/health-records/${deleteTarget.id}`, { method: 'DELETE' });
      setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      if (previewRecord?.id === deleteTarget.id) setPreviewRecord(null);
      setDeleteTarget(null);
      onToast('success', 'Health record deleted.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Unable to delete record.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="space-y-5">
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-[#0D9488]">
              <FolderHeart className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">Health Records</h2>
              <p className="text-xs text-slate-500">Save lab reports, scans, and medical documents privately</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void openCamera()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-600 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D9488] hover:bg-teal-50 cursor-pointer"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Take Photo</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Select Files</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setShowAddForm((prev) => !prev);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showAddForm ? 'Close Form' : 'Add Details'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => handleFileChange(e, 'upload')}
            />
            <input
              ref={fallbackCaptureInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFileChange(e, 'camera')}
            />
          </div>
        </div>

        {/* Camera Capture Live Viewfinder */}
        {cameraOpen && (
          <div className="border-b border-slate-200 bg-slate-900 p-4 space-y-3">
            <div className="relative mx-auto max-w-lg overflow-hidden rounded-xl border border-slate-700 bg-black">
              <video ref={videoRef} playsInline muted className="w-full h-auto max-h-[360px] object-contain" />
            </div>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={captureSnapshot}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600 cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                <span>Capture Document</span>
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-600 cursor-pointer"
              >
                <X className="h-4 w-4" />
                <span>Cancel</span>
              </button>
            </div>
          </div>
        )}

        {cameraError && (
          <div className="mx-6 mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{cameraError}</span>
          </div>
        )}

        {/* Add Record Form */}
        {showAddForm && (
          <form onSubmit={handleSubmit} noValidate className="border-b border-slate-200 bg-[#F8FAFC] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900">Save New Health Record</h3>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setShowAddForm(false);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
                aria-label="Close form"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="sm:col-span-2">
                <label htmlFor="hr-title" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Record Title *
                </label>
                <input
                  id="hr-title"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="e.g. Blood Test (CBC), Chest X-Ray"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="hr-category" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Category
                </label>
                <select
                  id="hr-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                >
                  {RECORD_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="hr-date" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Record Date
                </label>
                <input
                  id="hr-date"
                  type="date"
                  value={recordDate}
                  onChange={(e) => setRecordDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="hr-lab" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Doctor / Hospital / Lab (optional)
                </label>
                <input
                  id="hr-lab"
                  type="text"
                  value={doctorOrLab}
                  onChange={(e) => setDoctorOrLab(e.target.value)}
                  placeholder="e.g. Apollo Diagnostics"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="hr-notes" className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Notes (optional)
                </label>
                <input
                  id="hr-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Any key readings or follow-up reminder"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm focus:border-[#0D9488] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {selectedFile ? (
                  <span className="inline-flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-teal-900 font-medium">
                    {selectedFile.source === 'camera' ? <Camera className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}
                    <span className="max-w-[200px] truncate">{selectedFile.name}</span>
                    <span className="text-teal-700">({formatBytes(selectedFile.size)})</span>
                    <button
                      type="button"
                      onClick={() => setSelectedFile(null)}
                      className="text-teal-700 hover:text-red-600 cursor-pointer"
                      aria-label="Remove file"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ) : (
                  <span className="text-slate-500">Attach a photo or PDF using Take Photo or Select Files above.</span>
                )}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D9488] px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{saving ? 'Saving…' : 'Save Record'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Saved Records List */}
        {loading ? (
          <div className="px-6 py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#0D9488]" />
            <span>Loading health records…</span>
          </div>
        ) : error ? (
          <div className="px-6 py-10 text-center text-xs text-red-600">{error}</div>
        ) : records.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <FolderHeart className="h-9 w-9 mx-auto text-slate-300" strokeWidth={1.5} />
            <p className="mt-2 text-sm font-semibold text-slate-900">No health records saved yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Capture a report with your camera or upload a PDF/image to store it securely.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-6 py-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {rec.fileMimeType.startsWith('image/') ? (
                    <img
                      src={rec.fileDataUrl}
                      alt={rec.title}
                      className={`h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover bg-slate-50 ${
                        blurPreviews ? 'blur-sm' : ''
                      }`}
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-teal-50 text-[#0D9488]">
                      <FileText className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 truncate">{rec.title}</p>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        {rec.category}
                      </span>
                      {rec.source === 'camera' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0D9488]">
                          <Camera className="h-2.5 w-2.5" />
                          Camera
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">
                      {rec.recordDate}
                      {rec.doctorOrLab ? ` · ${rec.doctorOrLab}` : ''} · {formatBytes(rec.fileSize)}
                    </p>
                    {rec.notes && (
                      <p className="mt-0.5 text-[11px] text-slate-600 line-clamp-1">{rec.notes}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewRecord(rec)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View</span>
                  </button>
                  <a
                    href={rec.fileDataUrl}
                    download={rec.fileName}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50/70 px-3 py-1.5 text-xs font-medium text-[#0D9488] hover:bg-teal-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Save</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(rec)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/70 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Preview Modal */}
      {previewRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          onClick={() => setPreviewRecord(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900 truncate">{previewRecord.title}</h3>
                <p className="text-[11px] text-slate-500">
                  {previewRecord.category} · {previewRecord.recordDate}
                  {previewRecord.doctorOrLab ? ` · ${previewRecord.doctorOrLab}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="Close preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto bg-slate-50 p-4 flex items-center justify-center">
              {previewRecord.fileMimeType.startsWith('image/') ? (
                <img
                  src={previewRecord.fileDataUrl}
                  alt={previewRecord.title}
                  className="max-w-full max-h-[60vh] rounded-lg border border-slate-200 object-contain"
                />
              ) : (
                <iframe
                  title={previewRecord.title}
                  src={previewRecord.fileDataUrl}
                  className="w-full h-[60vh] rounded-lg border border-slate-200 bg-white"
                />
              )}
            </div>
            {previewRecord.notes && (
              <div className="border-t border-slate-200 px-5 py-3 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Notes: </span>
                {previewRecord.notes}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-bold text-slate-900">Delete Health Record?</h3>
            <p className="text-xs text-slate-600">
              Are you sure you want to permanently remove <span className="font-semibold">{deleteTarget.title}</span>?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
