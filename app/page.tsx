import { getBrandConfig } from "@/config/brand";

export default function HomePage() {
  const brand = getBrandConfig();

  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-neutral-950 text-neutral-100">
      <div className="max-w-lg w-full rounded-2xl border border-neutral-800 bg-neutral-900/70 p-8 text-center shadow-xl">
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 mb-4">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Phase 1 Serverless Backend Active
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          {brand.brandName} AI Studio — Engine Ready
        </h1>
        <p className="mt-3 text-sm text-neutral-400">
          {brand.nicheDescription}
        </p>
        <p className="mt-6 text-xs text-neutral-500">
          Telegram Bot, Async Apify Webhooks, Gemini Multimodal Gate, and Sunday
          Auto-Pilot APIs are ready for deployment.
        </p>
      </div>
    </main>
  );
}
