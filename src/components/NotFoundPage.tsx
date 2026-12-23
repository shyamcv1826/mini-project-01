export function NotFoundPage() {
  return (
    <main className="min-h-screen w-full bg-[#F8FAFC] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <p className="font-display text-6xl font-bold text-[#0F2F2A] leading-none">404</p>
        <h1 className="mt-3 font-display text-xl font-bold text-slate-900">Page Not Found</h1>
        <p className="mt-2 text-sm text-slate-500 leading-relaxed">
          The page you are looking for does not exist or may have been moved.
        </p>
        <a
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-[#0D9488] px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 transition-colors"
        >
          Return Home
        </a>
      </div>
    </main>
  );
}
