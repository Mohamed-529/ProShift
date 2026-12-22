export default function App() {
  return (
    <main className="min-h-screen bg-stone-950 text-stone-100 flex items-center justify-center px-6 py-16">
      <section className="max-w-2xl w-full border border-stone-800 bg-stone-900/60 p-8 sm:p-10">
        <p className="text-xs uppercase tracking-[0.2em] text-amber-400 font-medium">
          ProofShift
        </p>
        <h1 className="mt-3 text-3xl sm:text-4xl font-semibold tracking-tight text-stone-50">
          Procurement Recovery Decision Engine
        </h1>
        <p className="mt-4 text-sm sm:text-base leading-relaxed text-stone-300">
          Workspace initialized for automotive manufacturing recovery analysis. Core specifications,
          deterministic math contracts, and Phase 1 extraction schemas are ready for Phase 2 engine
          implementation.
        </p>
        <div className="mt-8 grid gap-4 sm:grid-cols-3 border-t border-stone-800 pt-6">
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Evidence Value
            </h2>
            <p className="mt-1.5 text-sm text-stone-200">
              Which missing supplier evidence is worth collecting?
            </p>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Safe Wait Window
            </h2>
            <p className="mt-1.5 text-sm text-stone-200">
              How long can the plant safely wait before deciding?
            </p>
          </div>
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-400">
              Reconsideration
            </h2>
            <p className="mt-1.5 text-sm text-stone-200">
              When must an approved supplier decision be reopened?
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
