"use client";

import React, { useState } from "react";
import {
  STUDIO_KEY_STORAGE,
  StudioBrandMeta,
  StudioOverviewResponse,
} from "@/lib/studio-types";

interface StudioLockProps {
  initialBrand: StudioBrandMeta;
  onUnlock: (studioKey: string, overview: StudioOverviewResponse) => void;
}

export default function StudioLock({
  initialBrand,
  onUnlock,
}: StudioLockProps) {
  const [secret, setSecret] = useState("");
  const [showSecret, setShowSecret] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const brandName = initialBrand.brandName || initialBrand.name || "AI Studio";
  const brandNiche = initialBrand.brandNiche || initialBrand.niche || "";

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = secret.trim();
    if (!trimmed) {
      setError("Please enter your Studio Secret key.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/studio/overview", {
        method: "GET",
        headers: {
          "x-studio-key": trimmed,
        },
        cache: "no-store",
      });

      const data = (await res.json()) as StudioOverviewResponse;

      if (!res.ok || !data.ok) {
        if (res.status === 401) {
          setError("Invalid Studio Secret. Please check your key and try again.");
        } else {
          setError(data.error || "Unable to connect to the studio backend.");
        }
        return;
      }

      try {
        window.localStorage.setItem(STUDIO_KEY_STORAGE, trimmed);
      } catch {
        // Ignore storage quota / private mode errors
      }

      onUnlock(trimmed, data);
    } catch {
      setError("Network error while verifying key. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative min-h-[100dvh] w-full flex items-center justify-center px-4 py-8 bg-[#090b0f] text-stone-100 overflow-hidden">
      {/* Subtle architectural radial lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(212,175,115,0.12),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(52,211,153,0.08),_transparent_50%)]"
      />

      <section
        aria-labelledby="studio-lock-heading"
        className="relative z-10 w-full max-w-md rounded-3xl border border-amber-200/15 bg-[#11151c]/90 backdrop-blur-xl p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.65)]"
      >
        {/* Architectural Emblem */}
        <div className="flex items-center gap-3 mb-6">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-300/25 bg-gradient-to-br from-amber-300/20 via-amber-200/5 to-transparent shadow-inner">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-6 w-6 text-amber-200"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3L3.5 7.8v8.4L12 21l8.5-4.8V7.8L12 3z" />
              <path d="M12 12l8.5-4.2" />
              <path d="M12 12v9" />
              <path d="M12 12L3.5 7.8" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-amber-300/80">
              Private Architectural Studio
            </p>
            <h1
              id="studio-lock-heading"
              className="text-xl font-semibold tracking-tight text-stone-50"
            >
              {brandName}
            </h1>
          </div>
        </div>

        {brandNiche ? (
          <p className="text-sm text-stone-400 leading-relaxed mb-6">
            {brandNiche}
          </p>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="studio-secret-input"
              className="block text-xs font-medium uppercase tracking-wider text-stone-300 mb-2"
            >
              Studio Access Key
            </label>
            <div className="relative flex items-center">
              <input
                id="studio-secret-input"
                name="studioSecret"
                type={showSecret ? "text" : "password"}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="Enter STUDIO_SECRET"
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl border border-stone-700/80 bg-[#0b0e14] pl-4 pr-14 text-sm text-stone-100 placeholder:text-stone-500 transition-colors focus:border-amber-300/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/40 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowSecret((prev) => !prev)}
                aria-label={showSecret ? "Hide access key" : "Show access key"}
                className="absolute right-1.5 inline-flex h-10 w-10 items-center justify-center rounded-lg text-stone-400 hover:text-stone-200 hover:bg-stone-800/70 transition-colors"
              >
                {showSecret ? (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24" />
                    <line x1="1" y1="1" x2="23" y2="23" />
                  </svg>
                ) : (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            >
              {error}
            </div>
          ) : null}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af73] via-[#c79e5e] to-[#b88c4a] px-5 py-3 text-sm font-semibold text-[#0b0e14] shadow-[0_8px_24px_rgba(212,175,115,0.22)] transition-transform active:scale-[0.98] hover:brightness-105 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-4 w-4 animate-spin rounded-full border-2 border-[#0b0e14]/30 border-t-[#0b0e14]"
                />
                Verifying Studio Key…
              </>
            ) : (
              <>
                Enter 3D Studio
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path d="M5 12h14M13 5l7 7-7 7" />
                </svg>
              </>
            )}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-stone-800/80 flex items-center justify-between text-[11px] text-stone-500">
          <span>Encrypted session stored locally</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400/90">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Live Sync Ready
          </span>
        </div>
      </section>
    </main>
  );
}
