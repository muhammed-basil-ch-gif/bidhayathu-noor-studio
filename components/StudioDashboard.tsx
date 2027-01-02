"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import StudioLock from "@/components/StudioLock";
import {
  ActiveRoomId,
  ContentFilterMode,
  RoomId,
  STUDIO_KEY_STORAGE,
  StudioBrandMeta,
  StudioConfigRow,
  StudioOverviewResponse,
  TriggerContentMode,
} from "@/lib/studio-types";

const Studio3DScene = dynamic(() => import("@/components/Studio3DScene"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-[#090c11] text-stone-400">
      <div className="flex flex-col items-center gap-3">
        <span className="h-7 w-7 animate-spin rounded-full border-2 border-amber-300/20 border-t-amber-300" />
        <span className="text-xs uppercase tracking-[0.18em] text-stone-400">
          Loading 3D Studio…
        </span>
      </div>
    </div>
  ),
});

interface StudioDashboardProps {
  initialBrand: StudioBrandMeta;
}

interface ToastState {
  id: number;
  tone: "success" | "error" | "info";
  message: string;
}

interface ActiveScanState {
  room: ActiveRoomId;
  label: string;
  startedAt: number;
  baselineCount: number;
  baselineSignature: string;
}

function buildRoomBaselineSignature(
  data: StudioOverviewResponse | null,
  room: ActiveRoomId
): { count: number; signature: string } {
  const stratCount = data?.counts.strategy ?? 0;
  const firstStrat = data?.latestStrategies?.[0];
  const stratSig = `${stratCount}:${firstStrat?.Date || ""}|${firstStrat?.Query || ""}`;

  if (room === "ads") {
    const list = data?.latestAds || [];
    const first = list[0];
    const last = list[list.length - 1];
    return {
      count: data?.counts.ads ?? 0,
      signature: `ads:${data?.counts.ads ?? 0}|${list.length}|${first?.Ad_ID || ""}|${first?.Date || ""}|${first?.Page_Name || ""}|${last?.Ad_ID || ""}|${stratSig}`,
    };
  }
  if (room === "viral") {
    const list = data?.latestContent || [];
    const first = list[0];
    const last = list[list.length - 1];
    return {
      count: data?.counts.content ?? 0,
      signature: `viral:${data?.counts.content ?? 0}|${list.length}|${first?.Instagram_URL || ""}|${first?.Date || ""}|${first?.Creator_Handle || ""}|${last?.Instagram_URL || ""}|${stratSig}`,
    };
  }
  const list = data?.latestStrategies || [];
  const last = list[list.length - 1];
  return {
    count: stratCount,
    signature: `control:${stratSig}|${list.length}|${last?.Date || ""}|${last?.Query || ""}`,
  };
}

function normalizeInstagramHandleInput(raw: string): {
  valid: boolean;
  handle?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, handle: undefined };
  const cleaned = trimmed
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .trim();
  if (!cleaned || !/^[a-zA-Z0-9._]{1,30}$/.test(cleaned)) {
    return { valid: false };
  }
  return { valid: true, handle: `@${cleaned}` };
}

const ROOM_META: Record<
  ActiveRoomId,
  { label: string; shortLabel: string; accent: string; dot: string }
> = {
  ads: {
    label: "Ads Spy War Room",
    shortLabel: "Ads Room",
    accent: "text-amber-300",
    dot: "bg-amber-400",
  },
  viral: {
    label: "Viral Content Studio",
    shortLabel: "Viral Room",
    accent: "text-emerald-300",
    dot: "bg-emerald-400",
  },
  control: {
    label: "Strategy & Auto-Pilot Control",
    shortLabel: "Control Room",
    accent: "text-[#e5c589]",
    dot: "bg-[#d4af73]",
  },
};

function sanitizeExternalUrl(url?: string): string | null {
  const raw = (url || "").trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  return null;
}

function formatCompactNumber(val?: string): string {
  const raw = (val || "").trim();
  if (!raw) return "—";
  const num = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(num)) return raw;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

export default function StudioDashboard({
  initialBrand,
}: StudioDashboardProps) {
  const [studioKey, setStudioKey] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [overview, setOverview] = useState<StudioOverviewResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // View & Navigation state
  const [viewMode, setViewMode] = useState<"3d" | "2d">("3d");
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [activeRoom, setActiveRoom] = useState<RoomId>("overview");
  const [tab2D, setTab2D] = useState<ActiveRoomId>("ads");

  // Toast feedback
  const [toast, setToast] = useState<ToastState | null>(null);

  // Live Scan & Auto-Polling state
  const [activeScan, setActiveScan] = useState<ActiveScanState | null>(null);
  const [justCompletedRoom, setJustCompletedRoom] =
    useState<ActiveRoomId | null>(null);
  const [scanElapsedSec, setScanElapsedSec] = useState<number>(0);

  // Room 1 — Ads Spy trigger form state
  const [adsLocation, setAdsLocation] = useState(initialBrand.defaultAdsCity);
  const [adsKeyword, setAdsKeyword] = useState(initialBrand.defaultAdsKeyword);
  const [adsMaxItems, setAdsMaxItems] = useState<number>(15);
  const [adsSubmitting, setAdsSubmitting] = useState(false);

  // Room 2 — Viral Content form & filter state
  const [viralMode, setViralMode] = useState<TriggerContentMode>("REEL");
  const [viralKeyword, setViralKeyword] = useState("");
  const [viralHandle, setViralHandle] = useState("");
  const [viralSubmitting, setViralSubmitting] = useState(false);
  const [contentFilter, setContentFilter] = useState<ContentFilterMode>("ALL");

  // Room 3 — Config Manager state
  const [configRows, setConfigRows] = useState<StudioConfigRow[]>([]);
  const [configLoading, setConfigLoading] = useState(false);
  const [savingRowIdx, setSavingRowIdx] = useState<number | "new" | null>(null);
  const [newRow, setNewRow] = useState<StudioConfigRow>({
    Active: "YES",
    Type: "ADS",
    Locations: initialBrand.defaultAdsCity || "AUTO",
    Keywords: initialBrand.defaultAdsKeyword || "",
    Max_Items: 5,
  });

  const showToast = useCallback(
    (message: string, tone: ToastState["tone"] = "success") => {
      const id = Date.now();
      setToast({ id, message, tone });
      window.setTimeout(() => {
        setToast((prev) => (prev && prev.id === id ? null : prev));
      }, 4600);
    },
    []
  );

  const brand = useMemo<StudioBrandMeta>(() => {
    const b = overview?.brand;
    return {
      brandName:
        b?.brandName || b?.name || initialBrand.brandName || "AI Studio",
      brandNiche: b?.brandNiche || b?.niche || initialBrand.brandNiche || "",
      defaultAdsCity: b?.defaultAdsCity || initialBrand.defaultAdsCity || "",
      defaultAdsKeyword:
        b?.defaultAdsKeyword || initialBrand.defaultAdsKeyword || "",
    };
  }, [overview?.brand, initialBrand]);

  const counts = overview?.counts ?? {
    ads: 0,
    content: 0,
    strategy: 0,
    config: 0,
    activeConfig: 0,
  };

  const fetchConfigRows = useCallback(async (key: string) => {
    setConfigLoading(true);
    try {
      const res = await fetch("/api/studio/config", {
        method: "GET",
        headers: { "x-studio-key": key },
        cache: "no-store",
      });
      const data = (await res.json()) as {
        ok: boolean;
        rows?: StudioConfigRow[];
      };
      if (res.ok && data.ok && Array.isArray(data.rows)) {
        setConfigRows(data.rows);
      }
    } catch {
      // Non-fatal
    } finally {
      setConfigLoading(false);
    }
  }, []);

  const fetchOverview = useCallback(
    async (key: string, silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const res = await fetch("/api/studio/overview", {
          method: "GET",
          headers: { "x-studio-key": key },
          cache: "no-store",
        });
        const data = (await res.json()) as StudioOverviewResponse;

        if (res.status === 401) {
          try {
            window.localStorage.removeItem(STUDIO_KEY_STORAGE);
          } catch {
            // ignore
          }
          setStudioKey(null);
          setOverview(null);
          return false;
        }

        if (!res.ok || !data.ok) {
          showToast(data.error || "Failed to refresh studio data.", "error");
          return false;
        }

        setOverview(data);
        setAdsLocation((prev) => prev || data.brand?.defaultAdsCity || "");
        setAdsKeyword((prev) => prev || data.brand?.defaultAdsKeyword || "");
        return true;
      } catch {
        showToast("Network error while refreshing studio.", "error");
        return false;
      } finally {
        if (!silent) setRefreshing(false);
      }
    },
    [showToast]
  );

  // Restore saved session on mount
  useEffect(() => {
    let active = true;
    async function restore() {
      let savedKey: string | null = null;
      try {
        savedKey = window.localStorage.getItem(STUDIO_KEY_STORAGE);
      } catch {
        savedKey = null;
      }

      if (!savedKey) {
        if (active) setCheckingSession(false);
        return;
      }

      const ok = await fetchOverview(savedKey, true);
      if (!active) return;
      if (ok) {
        setStudioKey(savedKey);
        fetchConfigRows(savedKey);
      }
      setCheckingSession(false);
    }
    restore();
    return () => {
      active = false;
    };
  }, [fetchOverview, fetchConfigRows]);

  // Escape key closes active 3D drawer back to overview
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && viewMode === "3d" && activeRoom !== "overview") {
        setActiveRoom("overview");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewMode, activeRoom]);

  // Dedicated 2800ms completion celebration timer (isolated from activeScan cleanup!)
  useEffect(() => {
    if (!justCompletedRoom) return;
    const timer = window.setTimeout(() => {
      setJustCompletedRoom(null);
    }, 2800);
    return () => {
      window.clearTimeout(timer);
    };
  }, [justCompletedRoom]);

  // Smart Auto-Polling while a scan is active (every 10s, up to 120s max)
  useEffect(() => {
    if (!activeScan || !studioKey) return;

    let cancelled = false;

    const elapsedInterval = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - activeScan.startedAt) / 1000);
      setScanElapsedSec(elapsed);
      if (elapsed >= 120) {
        setActiveScan(null);
        showToast(
          "Scan still running in background — check Telegram or Refresh shortly",
          "info"
        );
      }
    }, 1000);

    const pollInterval = window.setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/studio/overview?_t=${Date.now()}`, {
          method: "GET",
          headers: { "x-studio-key": studioKey },
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as StudioOverviewResponse;
        if (!data.ok || cancelled) return;

        setOverview(data);

        const nextSnap = buildRoomBaselineSignature(data, activeScan.room);
        if (nextSnap.signature !== activeScan.baselineSignature) {
          const completedRoom = activeScan.room;
          setActiveScan(null);
          setJustCompletedRoom(completedRoom);
          showToast("New results synced!", "success");
        }
      } catch {
        // Ignore transient poll errors; next tick retries
      }
    }, 10000);

    return () => {
      cancelled = true;
      window.clearInterval(elapsedInterval);
      window.clearInterval(pollInterval);
    };
  }, [activeScan, studioKey, showToast]);

  const handleUnlock = useCallback(
    (key: string, data: StudioOverviewResponse) => {
      setStudioKey(key);
      setOverview(data);
      setAdsLocation(data.brand?.defaultAdsCity || initialBrand.defaultAdsCity);
      setAdsKeyword(
        data.brand?.defaultAdsKeyword || initialBrand.defaultAdsKeyword
      );
      fetchConfigRows(key);
    },
    [fetchConfigRows, initialBrand]
  );

  const handleLock = useCallback(() => {
    try {
      window.localStorage.removeItem(STUDIO_KEY_STORAGE);
    } catch {
      // ignore
    }
    setStudioKey(null);
    setOverview(null);
    setActiveRoom("overview");
  }, []);

  const handleRefresh = useCallback(async () => {
    if (!studioKey) return;
    await Promise.all([fetchOverview(studioKey), fetchConfigRows(studioKey)]);
    showToast("Studio synced with live Google Sheets.", "info");
  }, [studioKey, fetchOverview, fetchConfigRows, showToast]);

  const handleSelectRoom = useCallback((room: RoomId) => {
    setActiveRoom(room);
    if (room !== "overview") {
      setTab2D(room);
    }
  }, []);

  const handleWebGLUnavailable = useCallback(() => {
    setWebglUnavailable(true);
    setViewMode("2d");
    showToast("WebGL unavailable — switched to fast 2D mode.", "info");
  }, [showToast]);

  // ─── Trigger Handlers ────────────────────────────────────────
  async function handleLaunchAdsSpy(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!studioKey) return;

    // Optimistically dispatch the 3D robot immediately on button tap
    const baseline = buildRoomBaselineSignature(overview, "ads");
    setScanElapsedSec(0);
    setJustCompletedRoom(null);
    setActiveScan({
      room: "ads",
      label: "Ads War Room",
      startedAt: Date.now(),
      baselineCount: baseline.count,
      baselineSignature: baseline.signature,
    });
    setAdsSubmitting(true);

    try {
      const res = await fetch("/api/studio/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-studio-key": studioKey,
        },
        body: JSON.stringify({
          mode: "ADS",
          location: adsLocation.trim() || brand.defaultAdsCity,
          keyword: adsKeyword.trim() || brand.defaultAdsKeyword,
          maxItems: Number(adsMaxItems) || 15,
        }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setActiveScan(null);
        showToast(data.error || "Could not launch Ads Spy scan.", "error");
        return;
      }
      showToast(
        "Scan started! Results arrive in Telegram & sync here in ~60s",
        "success"
      );
    } catch {
      setActiveScan(null);
      showToast("Network error while launching Ads Spy.", "error");
    } finally {
      setAdsSubmitting(false);
    }
  }

  async function handleLaunchViralScan(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!studioKey) return;

    const handleCheck = normalizeInstagramHandleInput(viralHandle);
    if (!handleCheck.valid) {
      showToast(
        "Enter a valid Instagram @handle (letters, numbers, dots, or underscores).",
        "error"
      );
      return;
    }

    const cleanKeyword = viralKeyword.trim();

    // Optimistically dispatch the 3D robot immediately on button tap
    const baseline = buildRoomBaselineSignature(overview, "viral");
    setScanElapsedSec(0);
    setJustCompletedRoom(null);
    setActiveScan({
      room: "viral",
      label: "Viral Studio",
      startedAt: Date.now(),
      baselineCount: baseline.count,
      baselineSignature: baseline.signature,
    });
    setViralSubmitting(true);

    try {
      const res = await fetch("/api/studio/trigger", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-studio-key": studioKey,
        },
        body: JSON.stringify({
          mode: viralMode,
          keyword: cleanKeyword || undefined,
          targetProfile: handleCheck.handle,
        }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setActiveScan(null);
        showToast(data.error || "Could not launch viral scan.", "error");
        return;
      }
      showToast(
        "Scan started! Results arrive in Telegram & sync here in ~60s",
        "success"
      );
      setViralKeyword("");
      setViralHandle("");
    } catch {
      setActiveScan(null);
      showToast("Network error while launching viral scan.", "error");
    } finally {
      setViralSubmitting(false);
    }
  }

  // ─── Config Manager Handlers ─────────────────────────────────
  function updateLocalConfigField(
    idx: number,
    field: keyof StudioConfigRow,
    value: string | number
  ) {
    setConfigRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  }

  async function handleSaveConfigRow(idx: number, rowOverride?: StudioConfigRow) {
    if (!studioKey) return;
    const rowToSave = rowOverride || configRows[idx];
    if (!rowToSave) return;
    setSavingRowIdx(idx);
    try {
      const res = await fetch("/api/studio/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-studio-key": studioKey,
        },
        body: JSON.stringify({
          rowIndex: idx,
          row: {
            Active: String(rowToSave.Active || "YES").toUpperCase(),
            Type: String(rowToSave.Type || "ADS").toUpperCase(),
            Locations: String(rowToSave.Locations || "AUTO").trim(),
            Keywords: String(rowToSave.Keywords || "").trim(),
            Max_Items: Number(rowToSave.Max_Items) || 3,
          },
        }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        showToast(data.error || "Failed to save config row.", "error");
        return;
      }
      showToast("Auto-Pilot schedule saved to Google Sheets.", "success");
      fetchOverview(studioKey, true);
    } catch {
      showToast("Network error while saving config.", "error");
    } finally {
      setSavingRowIdx(null);
    }
  }

  async function handleAddConfigRow(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!studioKey) return;
    setSavingRowIdx("new");
    try {
      const res = await fetch("/api/studio/config", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-studio-key": studioKey,
        },
        body: JSON.stringify({
          row: {
            Active: String(newRow.Active || "YES").toUpperCase(),
            Type: String(newRow.Type || "ADS").toUpperCase(),
            Locations: String(newRow.Locations || "AUTO").trim(),
            Keywords: String(newRow.Keywords || "").trim(),
            Max_Items: Number(newRow.Max_Items) || 3,
          },
        }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        showToast(data.error || "Failed to add Auto-Pilot job.", "error");
        return;
      }
      showToast("New Auto-Pilot job added to Google Sheets.", "success");
      setNewRow({
        Active: "YES",
        Type: "ADS",
        Locations: brand.defaultAdsCity || "AUTO",
        Keywords: "",
        Max_Items: 5,
      });
      await Promise.all([
        fetchConfigRows(studioKey),
        fetchOverview(studioKey, true),
      ]);
    } catch {
      showToast("Network error while adding config row.", "error");
    } finally {
      setSavingRowIdx(null);
    }
  }

  // Filtered viral content
  const filteredContent = useMemo(() => {
    const items = overview?.latestContent || [];
    if (contentFilter === "ALL") return items;
    return items.filter(
      (item) =>
        String(item.Mode || "")
          .trim()
          .toUpperCase() === contentFilter
    );
  }, [overview?.latestContent, contentFilter]);

  // ─── Loading / Lock Gates ────────────────────────────────────
  if (checkingSession) {
    return (
      <main className="flex min-h-[100dvh] w-full items-center justify-center bg-[#090b0f] text-stone-300">
        <div className="flex flex-col items-center gap-3">
          <span className="h-7 w-7 animate-spin rounded-full border-2 border-amber-300/20 border-t-amber-300" />
          <p className="text-xs uppercase tracking-[0.2em] text-stone-400">
            Unlocking Studio…
          </p>
        </div>
      </main>
    );
  }

  if (!studioKey || !overview) {
    return <StudioLock initialBrand={initialBrand} onUnlock={handleUnlock} />;
  }

  // ─── Room Panel Content Renderer (Shared by 3D Drawer & 2D Tabs) ─
  function renderRoomContent(room: ActiveRoomId) {
    if (room === "ads") {
      const ads = overview?.latestAds || [];
      return (
        <div className="space-y-5">
          {/* Quick Launch Local Ads Spy Form */}
          <form
            onSubmit={handleLaunchAdsSpy}
            className="rounded-2xl border border-amber-300/20 bg-[#151922]/90 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-200">
                Launch Local Ads Spy
              </h3>
              <span className="text-[11px] text-stone-400">Meta Ad Library</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="ads-location"
                  className="block text-[11px] text-stone-400 mb-1"
                >
                  Location / City
                </label>
                <input
                  id="ads-location"
                  type="text"
                  value={adsLocation}
                  onChange={(e) => setAdsLocation(e.target.value)}
                  placeholder={brand.defaultAdsCity || "City or region"}
                  className="w-full min-h-[44px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-3 text-sm text-stone-100 placeholder:text-stone-500 focus:border-amber-300/70 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="ads-keyword"
                  className="block text-[11px] text-stone-400 mb-1"
                >
                  Keyword
                </label>
                <input
                  id="ads-keyword"
                  type="text"
                  value={adsKeyword}
                  onChange={(e) => setAdsKeyword(e.target.value)}
                  placeholder={brand.defaultAdsKeyword || "Product or niche"}
                  className="w-full min-h-[44px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-3 text-sm text-stone-100 placeholder:text-stone-500 focus:border-amber-300/70 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2.5">
              <div className="w-28">
                <label
                  htmlFor="ads-max-items"
                  className="block text-[11px] text-stone-400 mb-1"
                >
                  Max Items
                </label>
                <input
                  id="ads-max-items"
                  type="number"
                  min={1}
                  max={50}
                  value={adsMaxItems}
                  onChange={(e) => setAdsMaxItems(Number(e.target.value) || 10)}
                  className="w-full min-h-[44px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-3 text-sm text-stone-100 focus:border-amber-300/70 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={adsSubmitting}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#d4af73] to-[#b98d4b] px-4 text-sm font-semibold text-[#0b0e14] transition-transform active:scale-[0.98] hover:brightness-105 disabled:opacity-60"
              >
                {adsSubmitting ? "Launching…" : "Run Local Ads Spy"}
              </button>
            </div>
          </form>

          {/* Live Ads Cards */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-stone-400">
                Tracked Local Ads ({ads.length})
              </h3>
            </div>

            {ads.length === 0 ? (
              <div className="rounded-2xl border border-stone-800 bg-[#12161e] p-6 text-center text-sm text-stone-400">
                No ads synced yet. Launch a Local Ads Spy scan above to populate
                this room.
              </div>
            ) : (
              <div className="space-y-3">
                {ads.map((ad, idx) => {
                  const adLibUrl = sanitizeExternalUrl(ad.Ad_Library_Link);
                  const pageUrl = sanitizeExternalUrl(ad.Page_Or_IG_Link);
                  const daysNum = Number(ad.Days_Active || 0);
                  const isWinner = Number.isFinite(daysNum) && daysNum >= 14;

                  return (
                    <article
                      key={`${ad.Ad_ID || "ad"}-${idx}`}
                      className="rounded-2xl border border-stone-800/90 bg-[#12161f]/90 p-4 space-y-3 hover:border-amber-300/30 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="text-sm font-semibold text-stone-100 leading-snug">
                            {ad.Page_Name || "Unnamed Advertiser"}
                          </h4>
                          {ad.Instagram_Handle ? (
                            <p className="text-xs text-stone-400 mt-0.5">
                              @{ad.Instagram_Handle.replace(/^@/, "")}
                            </p>
                          ) : null}
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            isWinner
                              ? "border border-amber-300/40 bg-amber-400/15 text-amber-200"
                              : "border border-stone-700 bg-stone-800/80 text-stone-300"
                          }`}
                        >
                          {ad.Days_Active ? `${ad.Days_Active}d active` : "New"}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {ad.Query_Location ? (
                          <span className="rounded-lg border border-stone-700/80 bg-stone-900 px-2 py-0.5 text-stone-300">
                            {ad.Query_Location}
                          </span>
                        ) : null}
                        {ad.Keyword ? (
                          <span className="rounded-lg border border-amber-300/20 bg-amber-300/10 px-2 py-0.5 text-amber-200">
                            {ad.Keyword}
                          </span>
                        ) : null}
                        {ad.Funnel ? (
                          <span className="rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-emerald-200">
                            Funnel: {ad.Funnel}
                          </span>
                        ) : null}
                        {ad.Tag ? (
                          <span className="rounded-lg border border-stone-700 bg-stone-800/60 px-2 py-0.5 text-stone-300">
                            {ad.Tag}
                          </span>
                        ) : null}
                      </div>

                      {(adLibUrl || pageUrl) && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {adLibUrl ? (
                            <a
                              href={adLibUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3 text-xs font-medium text-amber-200 hover:bg-amber-300/20 transition-colors"
                            >
                              Ad Library ↗
                            </a>
                          ) : null}
                          {pageUrl ? (
                            <a
                              href={pageUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-stone-700 bg-stone-800/70 px-3 text-xs font-medium text-stone-200 hover:bg-stone-800 transition-colors"
                            >
                              Page / IG ↗
                            </a>
                          ) : null}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (room === "viral") {
      const contentModes: TriggerContentMode[] = ["REEL", "AI_VIDEO", "POSTER"];
      const filterChips: ContentFilterMode[] = [
        "ALL",
        "REEL",
        "AI_VIDEO",
        "POSTER",
      ];

      return (
        <div className="space-y-5">
          {/* Quick Launch Viral / Brand Scan Form */}
          <form
            onSubmit={handleLaunchViralScan}
            className="rounded-2xl border border-emerald-400/20 bg-[#151922]/90 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-300">
                Launch Viral / Brand Scan
              </h3>
              <span className="text-[11px] text-stone-400">Instagram Spy</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {contentModes.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViralMode(m)}
                  className={`min-h-[40px] rounded-xl border text-xs font-semibold transition-colors ${
                    viralMode === m
                      ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                      : "border-stone-700/80 bg-[#0b0e14] text-stone-400 hover:text-stone-200"
                  }`}
                >
                  {m.replace("_", " ")}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="viral-keyword"
                  className="block text-[11px] text-stone-400 mb-1"
                >
                  Keyword / Topic (optional)
                </label>
                <input
                  id="viral-keyword"
                  type="text"
                  value={viralKeyword}
                  onChange={(e) => setViralKeyword(e.target.value)}
                  placeholder="e.g. packaging, unboxing"
                  className="w-full min-h-[44px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-3 text-sm text-stone-100 placeholder:text-stone-500 focus:border-emerald-400/70 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="viral-handle"
                  className="block text-[11px] text-stone-400 mb-1"
                >
                  Target @handle (optional)
                </label>
                <input
                  id="viral-handle"
                  type="text"
                  value={viralHandle}
                  onChange={(e) => setViralHandle(e.target.value)}
                  placeholder="@creator_handle"
                  className="w-full min-h-[44px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-3 text-sm text-stone-100 placeholder:text-stone-500 focus:border-emerald-400/70 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={viralSubmitting}
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-4 text-sm font-semibold text-[#06130f] transition-transform active:scale-[0.98] hover:brightness-105 disabled:opacity-60"
            >
              {viralSubmitting
                ? "Launching Scan…"
                : `Launch ${viralMode.replace("_", " ")} Scan`}
            </button>
          </form>

          {/* Filter Chips */}
          <div
            role="tablist"
            aria-label="Filter viral content by mode"
            className="flex items-center gap-2 overflow-x-auto pb-1 snap-x"
          >
            {filterChips.map((chip) => (
              <button
                key={chip}
                type="button"
                role="tab"
                aria-selected={contentFilter === chip}
                onClick={() => setContentFilter(chip)}
                className={`snap-start shrink-0 min-h-[38px] rounded-full border px-3.5 text-xs font-medium transition-colors ${
                  contentFilter === chip
                    ? "border-emerald-400/60 bg-emerald-400/20 text-emerald-200"
                    : "border-stone-800 bg-[#12161f] text-stone-400 hover:text-stone-200"
                }`}
              >
                {chip === "ALL" ? "All" : chip.replace("_", " ")}
              </button>
            ))}
          </div>

          {/* Live Viral Content Cards */}
          <div className="space-y-3">
            {filteredContent.length === 0 ? (
              <div className="rounded-2xl border border-stone-800 bg-[#12161e] p-6 text-center text-sm text-stone-400">
                No viral references match this filter yet.
              </div>
            ) : (
              filteredContent.map((item, idx) => {
                const igUrl = sanitizeExternalUrl(item.Instagram_URL);
                const handle = (item.Creator_Handle || "creator").replace(
                  /^@/,
                  ""
                );
                return (
                  <article
                    key={`${item.Instagram_URL || "content"}-${idx}`}
                    className="rounded-2xl border border-stone-800/90 bg-[#12161f]/90 p-4 space-y-3 hover:border-emerald-400/30 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-stone-100">
                        @{handle}
                      </span>
                      <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-200">
                        {(item.Mode || "REEL").replace("_", " ")}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#0b0e14] p-2.5 text-center border border-stone-800/70">
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-stone-500">
                          Views
                        </p>
                        <p className="text-xs font-semibold text-stone-100 mt-0.5">
                          {formatCompactNumber(item.Views)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-stone-500">
                          Likes
                        </p>
                        <p className="text-xs font-semibold text-stone-100 mt-0.5">
                          {formatCompactNumber(item.Likes)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] uppercase tracking-wider text-stone-500">
                          ER%
                        </p>
                        <p className="text-xs font-semibold text-emerald-300 mt-0.5">
                          {item.ER_Percent ? `${item.ER_Percent}%` : "—"}
                        </p>
                      </div>
                    </div>

                    {item.Short_Hook_Note ? (
                      <p className="text-xs text-stone-300 leading-relaxed">
                        {item.Short_Hook_Note}
                      </p>
                    ) : null}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-[11px] text-stone-500">
                        {item.Keyword || item.Posted_Date || ""}
                      </span>
                      {igUrl ? (
                        <a
                          href={igUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3 text-xs font-medium text-emerald-200 hover:bg-emerald-400/20 transition-colors"
                        >
                          Open Instagram ↗
                        </a>
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      );
    }

    // ROOM 3 — STRATEGY & AUTO-PILOT CONTROL ROOM
    const strategies = overview?.latestStrategies || [];
    return (
      <div className="space-y-6">
        {/* Latest Strategy Insights */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#e5c589]">
              Latest AI Strategy Insights ({strategies.length})
            </h3>
          </div>

          {strategies.length === 0 ? (
            <div className="rounded-2xl border border-stone-800 bg-[#12161e] p-5 text-center text-sm text-stone-400">
              No strategy briefs recorded yet.
            </div>
          ) : (
            <div className="space-y-3">
              {strategies.map((st, idx) => (
                <article
                  key={`${st.Date || "st"}-${idx}`}
                  className="rounded-2xl border border-amber-200/15 bg-[#12161f]/90 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">
                        {st.Type || "BRIEF"}
                      </span>
                      {st.Query ? (
                        <span className="text-xs font-medium text-stone-200">
                          {st.Query}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-[11px] text-stone-500">
                      {st.Date || ""}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-stone-300 leading-relaxed whitespace-pre-line">
                    {st.Short_Strategy || "No summary text."}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Sunday 8 PM Auto-Pilot Config Manager */}
        <section className="space-y-3 pt-2 border-t border-stone-800/80">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#e5c589]">
                Sunday 8 PM Auto-Pilot Manager
              </h3>
              <p className="text-[11px] text-stone-400 mt-0.5">
                Edits sync directly to your Studio_Config Google Sheet
              </p>
            </div>
            {configLoading ? (
              <span className="text-[11px] text-stone-400">Loading…</span>
            ) : null}
          </div>

          <div className="space-y-3">
            {configRows.map((row, idx) => {
              const isActive =
                String(row.Active || "")
                  .trim()
                  .toUpperCase() === "YES";
              const isSaving = savingRowIdx === idx;

              return (
                <div
                  key={`cfg-${idx}`}
                  className="rounded-2xl border border-stone-800 bg-[#141822] p-3.5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const nextActive = isActive ? "NO" : "YES";
                          const updated = { ...row, Active: nextActive };
                          updateLocalConfigField(idx, "Active", nextActive);
                          handleSaveConfigRow(idx, updated);
                        }}
                        aria-pressed={isActive}
                        className={`min-h-[36px] rounded-full border px-3 text-xs font-semibold transition-colors ${
                          isActive
                            ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                            : "border-stone-700 bg-stone-800/80 text-stone-400"
                        }`}
                      >
                        {isActive ? "Active: YES" : "Active: NO"}
                      </button>

                      <select
                        aria-label={`Job ${idx + 1} type`}
                        value={String(row.Type || "ADS").toUpperCase()}
                        onChange={(e) =>
                          updateLocalConfigField(idx, "Type", e.target.value)
                        }
                        className="min-h-[36px] rounded-xl border border-stone-700 bg-[#0b0e14] px-2.5 text-xs font-medium text-stone-200 focus:border-amber-300/70 focus:outline-none"
                      >
                        <option value="ADS">ADS</option>
                        <option value="REEL">REEL</option>
                        <option value="AI_VIDEO">AI_VIDEO</option>
                        <option value="POSTER">POSTER</option>
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleSaveConfigRow(idx)}
                      className="min-h-[36px] rounded-xl border border-amber-300/40 bg-amber-300/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-300/25 disabled:opacity-50"
                    >
                      {isSaving ? "Saving…" : "Save"}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                        Locations
                      </label>
                      <input
                        type="text"
                        value={row.Locations || ""}
                        onChange={(e) =>
                          updateLocalConfigField(
                            idx,
                            "Locations",
                            e.target.value
                          )
                        }
                        className="w-full min-h-[40px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-2.5 text-xs text-stone-100 focus:border-amber-300/70 focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                        Keywords
                      </label>
                      <input
                        type="text"
                        value={row.Keywords || ""}
                        onChange={(e) =>
                          updateLocalConfigField(
                            idx,
                            "Keywords",
                            e.target.value
                          )
                        }
                        className="w-full min-h-[40px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-2.5 text-xs text-stone-100 focus:border-amber-300/70 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                        Max
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={row.Max_Items ?? 3}
                        onChange={(e) =>
                          updateLocalConfigField(
                            idx,
                            "Max_Items",
                            Number(e.target.value) || 3
                          )
                        }
                        className="w-full min-h-[40px] rounded-xl border border-stone-700/80 bg-[#0b0e14] px-2.5 text-xs text-stone-100 focus:border-amber-300/70 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Add New Auto-Pilot Row */}
          <form
            onSubmit={handleAddConfigRow}
            className="rounded-2xl border border-dashed border-amber-300/25 bg-[#11151d] p-4 space-y-3"
          >
            <h4 className="text-xs font-semibold text-stone-200">
              + Add Auto-Pilot Job
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                  Type
                </label>
                <select
                  value={newRow.Type}
                  onChange={(e) =>
                    setNewRow((prev) => ({ ...prev, Type: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-stone-700 bg-[#0b0e14] px-2.5 text-xs text-stone-100"
                >
                  <option value="ADS">ADS</option>
                  <option value="REEL">REEL</option>
                  <option value="AI_VIDEO">AI_VIDEO</option>
                  <option value="POSTER">POSTER</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                  Active
                </label>
                <select
                  value={newRow.Active}
                  onChange={(e) =>
                    setNewRow((prev) => ({ ...prev, Active: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-stone-700 bg-[#0b0e14] px-2.5 text-xs text-stone-100"
                >
                  <option value="YES">YES</option>
                  <option value="NO">NO</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                  Locations
                </label>
                <input
                  type="text"
                  value={newRow.Locations}
                  onChange={(e) =>
                    setNewRow((prev) => ({
                      ...prev,
                      Locations: e.target.value,
                    }))
                  }
                  placeholder="City or AUTO"
                  className="w-full min-h-[40px] rounded-xl border border-stone-700 bg-[#0b0e14] px-2.5 text-xs text-stone-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                  Keywords
                </label>
                <input
                  type="text"
                  value={newRow.Keywords}
                  onChange={(e) =>
                    setNewRow((prev) => ({ ...prev, Keywords: e.target.value }))
                  }
                  placeholder="Comma-separated keywords"
                  className="w-full min-h-[40px] rounded-xl border border-stone-700 bg-[#0b0e14] px-2.5 text-xs text-stone-100"
                />
              </div>
              <div className="w-20">
                <label className="block text-[10px] uppercase tracking-wider text-stone-500 mb-1">
                  Max
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={newRow.Max_Items}
                  onChange={(e) =>
                    setNewRow((prev) => ({
                      ...prev,
                      Max_Items: Number(e.target.value) || 3,
                    }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-stone-700 bg-[#0b0e14] px-2.5 text-xs text-stone-100"
                />
              </div>
              <button
                type="submit"
                disabled={savingRowIdx === "new"}
                className="min-h-[40px] rounded-xl bg-[#d4af73] px-4 text-xs font-semibold text-[#0b0e14] hover:brightness-105 disabled:opacity-50"
              >
                {savingRowIdx === "new" ? "Adding…" : "Add Row"}
              </button>
            </div>
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="relative min-h-[100dvh] w-full bg-[#090c11] text-stone-100">
      {/* ─── Floating Top HUD Bar ──────────────────────────────── */}
      <header
        className="fixed top-0 left-0 right-0 z-30 border-b border-amber-200/10 bg-[#0b0e15]/85 backdrop-blur-xl"
        style={{
          paddingTop: "max(0.5rem, env(safe-area-inset-top, 0px))",
          paddingLeft: "max(0.75rem, env(safe-area-inset-left, 0px))",
          paddingRight: "max(0.75rem, env(safe-area-inset-right, 0px))",
        }}
      >
        <div className="mx-auto max-w-7xl pb-2">
          {/* Row 1: Brand + Controls */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-300/25 bg-amber-300/10 text-amber-200">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M12 3L3.5 7.8v8.4L12 21l8.5-4.8V7.8L12 3z" />
                  <path d="M12 12l8.5-4.2M12 12v9M12 12L3.5 7.8" />
                </svg>
              </div>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-semibold tracking-tight text-stone-50 truncate">
                  {brand.brandName}
                </h1>
                <div className="flex items-center gap-1.5 text-[11px] text-stone-400">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  <span>
                    {counts.ads} Ads · {counts.content} Viral ·{" "}
                    {counts.activeConfig} Auto
                  </span>
                </div>
              </div>
            </div>

            {/* Right Actions: 3D/2D Toggle, Refresh, Lock */}
            <div className="flex items-center gap-1.5 shrink-0">
              <div
                role="group"
                aria-label="Display mode"
                className="inline-flex rounded-xl border border-stone-700/80 bg-[#090c11] p-0.5"
              >
                <button
                  type="button"
                  disabled={webglUnavailable}
                  onClick={() => setViewMode("3d")}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                    viewMode === "3d"
                      ? "bg-[#d4af73] text-[#090c11]"
                      : "text-stone-400 hover:text-stone-200 disabled:opacity-40"
                  }`}
                >
                  3D
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("2d")}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                    viewMode === "2d"
                      ? "bg-[#d4af73] text-[#090c11]"
                      : "text-stone-400 hover:text-stone-200"
                  }`}
                >
                  2D
                </button>
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                disabled={refreshing}
                aria-label="Refresh studio data"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-700/80 bg-[#12161f] text-stone-300 hover:border-amber-300/40 hover:text-amber-200 transition-colors disabled:opacity-50"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                >
                  <path d="M21 12a9 9 0 11-2.64-6.36" />
                  <polyline points="21 3 21 9 15 9" />
                </svg>
              </button>

              <button
                type="button"
                onClick={handleLock}
                aria-label="Lock studio and sign out"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-700/80 bg-[#12161f] text-stone-300 hover:border-rose-400/40 hover:text-rose-200 transition-colors"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                >
                  <rect x="3" y="11" width="18" height="11" rx="2" />
                  <path d="M7 11V7a5 5 0 0110 0v4" />
                </svg>
              </button>
            </div>
          </div>

          {/* Row 2: Quick Room Switcher Pills (in 3D mode) */}
          {viewMode === "3d" ? (
            <nav
              aria-label="Studio rooms"
              className="mt-2 flex items-center gap-1.5 overflow-x-auto pb-0.5 snap-x"
            >
              {(
                [
                  { id: "overview", label: "Overview" },
                  { id: "ads", label: "Ads Room" },
                  { id: "viral", label: "Viral Room" },
                  { id: "control", label: "Control Room" },
                ] as { id: RoomId; label: string }[]
              ).map((pill) => {
                const isSelected = activeRoom === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => handleSelectRoom(pill.id)}
                    className={`snap-start shrink-0 min-h-[36px] rounded-full border px-3.5 text-xs font-medium transition-colors ${
                      isSelected
                        ? "border-amber-300/60 bg-amber-300/20 text-amber-100"
                        : "border-stone-800 bg-[#12161f]/80 text-stone-400 hover:text-stone-200"
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </nav>
          ) : null}
        </div>
      </header>

      {/* ─── Floating Live Scan Status Pill ────────────────────── */}
      {activeScan ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-1/2 top-[106px] sm:top-[112px] z-30 flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2 rounded-full border border-emerald-400/35 bg-[#0e141d]/92 pl-3.5 pr-2 py-1.5 text-xs text-stone-100 shadow-[0_12px_40px_rgba(0,0,0,0.65)] backdrop-blur-xl"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`h-2 w-2 shrink-0 animate-pulse rounded-full ${
                activeScan.room === "ads"
                  ? "bg-amber-400 shadow-[0_0_8px_#f59e0b]"
                  : "bg-emerald-400 shadow-[0_0_8px_#10b981]"
              }`}
            />
            <span className="truncate font-medium">
              AI Robot scanning {activeScan.label}…
            </span>
            <span className="shrink-0 tabular-nums text-[11px] text-stone-400">
              {scanElapsedSec}s
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!webglUnavailable && (viewMode === "2d" || activeRoom !== "overview") ? (
              <button
                type="button"
                onClick={() => {
                  setViewMode("3d");
                  setActiveRoom("overview");
                }}
                className="min-h-[30px] rounded-full border border-amber-300/40 bg-amber-300/15 px-2.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-300/25 transition-colors"
              >
                Watch 3D
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setActiveScan(null)}
              aria-label="Dismiss live scan status"
              className="inline-flex h-7 w-7 items-center justify-center rounded-full text-stone-400 hover:bg-stone-800 hover:text-stone-100 transition-colors"
            >
              ×
            </button>
          </div>
        </div>
      ) : null}

      {/* ─── Toast Notification ────────────────────────────────── */}
      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 ${
            activeScan ? "top-[160px] sm:top-[166px]" : "top-28"
          } z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium shadow-2xl backdrop-blur-xl ${
            toast.tone === "success"
              ? "border-emerald-400/40 bg-emerald-950/90 text-emerald-100"
              : toast.tone === "error"
                ? "border-rose-400/40 bg-rose-950/90 text-rose-100"
                : "border-amber-300/40 bg-[#161a24]/95 text-amber-100"
          }`}
        >
          {toast.message}
        </div>
      ) : null}

      {/* ─── 3D INTERACTIVE STUDIO VIEW ────────────────────────── */}
      {viewMode === "3d" ? (
        <main className="relative h-[100dvh] w-full overflow-hidden">
          <Studio3DScene
            activeRoom={activeRoom}
            onSelectRoom={(room) => handleSelectRoom(room)}
            counts={counts}
            scanningRoom={activeScan?.room ?? null}
            justCompletedRoom={justCompletedRoom}
            onWebGLUnavailable={handleWebGLUnavailable}
          />

          {/* Subtle bottom gesture hint when in Overview */}
          {activeRoom === "overview" ? (
            <div
              className="pointer-events-none fixed bottom-0 left-0 right-0 z-20 flex justify-center px-4"
              style={{
                paddingBottom: "max(1rem, env(safe-area-inset-bottom, 0px))",
              }}
            >
              <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-amber-200/15 bg-[#0e121a]/85 px-4 py-2 text-xs text-stone-300 backdrop-blur-md shadow-xl">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
                <span>Tap any room to inspect · Drag to orbit · Pinch to zoom</span>
              </div>
            </div>
          ) : null}

          {/* Mobile Bottom Sheet / Desktop Slide-Over Drawer */}
          {activeRoom !== "overview" ? (
            <aside
              aria-label={ROOM_META[activeRoom].label}
              className="fixed inset-x-0 bottom-0 z-40 flex max-h-[76dvh] flex-col rounded-t-3xl border-t border-amber-200/20 bg-[#0d1118]/95 backdrop-blur-2xl shadow-[0_-16px_60px_rgba(0,0,0,0.75)] md:inset-y-0 md:left-auto md:right-0 md:top-[104px] md:max-h-none md:w-[440px] md:rounded-t-none md:rounded-tl-3xl md:border-l"
            >
              {/* Mobile drag handle visual */}
              <div className="flex justify-center pt-2.5 pb-1 md:hidden">
                <span
                  aria-hidden="true"
                  className="h-1 w-10 rounded-full bg-stone-700"
                />
              </div>

              {/* Drawer Header */}
              <div className="flex items-center justify-between gap-2 border-b border-stone-800/80 px-5 py-3.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full ${ROOM_META[activeRoom].dot}`}
                  />
                  <h2 className="text-sm sm:text-base font-semibold text-stone-50 truncate">
                    {ROOM_META[activeRoom].label}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRoom("overview")}
                  aria-label="Close room panel and return to overview"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-700/80 bg-[#141923] text-stone-300 hover:text-white transition-colors"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </div>

              {/* Drawer Scrollable Body */}
              <div
                className="flex-1 overflow-y-auto px-5 py-4"
                style={{
                  paddingBottom: "max(1.5rem, env(safe-area-inset-bottom, 0px))",
                }}
              >
                {renderRoomContent(activeRoom)}
              </div>
            </aside>
          ) : null}
        </main>
      ) : (
        /* ─── 2D FAST MODE (ZERO WEBGL OVERHEAD) ──────────────── */
        <main
          className="mx-auto max-w-5xl px-4 pb-10"
          style={{
            paddingTop: "calc(5.25rem + env(safe-area-inset-top, 0px))",
            paddingBottom: "max(2.5rem, env(safe-area-inset-bottom, 0px))",
          }}
        >
          {/* Quick Stats Strip */}
          <section
            aria-label="Studio metrics"
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5"
          >
            <div className="rounded-2xl border border-amber-300/15 bg-[#12161f] p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-stone-400">
                Local Ads
              </p>
              <p className="mt-1 text-2xl font-semibold text-amber-200">
                {counts.ads}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-400/15 bg-[#12161f] p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-stone-400">
                Viral Refs
              </p>
              <p className="mt-1 text-2xl font-semibold text-emerald-300">
                {counts.content}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200/15 bg-[#12161f] p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-stone-400">
                Strategies
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#e5c589]">
                {counts.strategy}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-800 bg-[#12161f] p-3.5">
              <p className="text-[11px] uppercase tracking-wider text-stone-400">
                Auto-Pilot
              </p>
              <p className="mt-1 text-2xl font-semibold text-stone-100">
                {counts.activeConfig}
                <span className="text-xs font-normal text-stone-500">
                  /{counts.config}
                </span>
              </p>
            </div>
          </section>

          {/* 2D Room Tabs */}
          <div
            role="tablist"
            aria-label="Studio rooms"
            className="grid grid-cols-3 gap-2 mb-5 rounded-2xl border border-stone-800 bg-[#10141c] p-1.5"
          >
            {(["ads", "viral", "control"] as ActiveRoomId[]).map((rid) => {
              const selected = tab2D === rid;
              return (
                <button
                  key={rid}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setTab2D(rid);
                    setActiveRoom(rid);
                  }}
                  className={`min-h-[44px] rounded-xl px-3 text-xs sm:text-sm font-semibold transition-colors ${
                    selected
                      ? "bg-[#d4af73] text-[#090c11] shadow"
                      : "text-stone-400 hover:text-stone-100"
                  }`}
                >
                  {ROOM_META[rid].shortLabel}
                </button>
              );
            })}
          </div>

          {/* Active 2D Room Panel */}
          <section
            aria-label={ROOM_META[tab2D].label}
            className="rounded-3xl border border-stone-800/80 bg-[#0f131b] p-4 sm:p-6"
          >
            {renderRoomContent(tab2D)}
          </section>
        </main>
      )}
    </div>
  );
}
