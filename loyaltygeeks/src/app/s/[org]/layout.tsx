export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      {children}
      <footer className="py-10 text-center text-xs text-slate-400">
        Powered by <span className="font-semibold text-slate-500">LoyaltyGeeks</span>
      </footer>
    </div>
  );
}
