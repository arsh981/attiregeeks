/** The narrow card the sign-in pages sit in. */
export function AccountShell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-14 md:py-20">
      <div className="shop-panel p-6 md:p-8">
        <h1 className="shop-heading mb-6 text-center text-3xl">{title}</h1>
        {children}
      </div>
    </div>
  );
}

export function Or() {
  return (
    <div className="my-5 flex items-center gap-3 text-xs text-mute">
      <span className="h-px flex-1 bg-line" />
      or
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
