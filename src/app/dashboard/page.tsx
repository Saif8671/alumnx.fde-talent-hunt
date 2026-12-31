'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Bot,
  Calendar,
  Coins,
  Cpu,
  Database,
  Download,
  MessageSquare,
  RefreshCw,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  DEFAULT_CREDIT_INR,
  formatCostInrUsd,
  formatInr,
  formatUsdSmall,
  usdToInr,
} from '@/lib/config/pricing';

interface DashboardData {
  kpis: {
    totalConversations: number;
    totalQueries: number;
    totalTokens: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    estimatedCostUsd: number;
    hasEstimatedUsage?: boolean;
    seededCount?: number;
  };
  questionTypes: Array<{ category: string; count: number }>;
  sentimentDistribution: Array<{ name: string; value: number; key: string }>;
  feedbackSourceSplit: {
    humanProvidedCount: number;
    aiEvaluatedCount: number;
    humanCounts: { happy: number; neutral: number; not_happy: number };
    aiCounts: { happy: number; neutral: number; not_happy: number };
  };
  dailyTrend: Array<{ date: string; tokens: number; costUsd: number }>;
  costByStage: Array<{ stage: string; tokens: number; costUsd: number }>;
  recentConversations: Array<{
    id: string;
    title: string;
    sampleQuestion: string;
    humanFeedback: string | null;
    aiSentiment: string | null;
    aiConfidence: number | null;
    sentimentSource: string;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    createdAt: string;
  }>;
  unansweredQuestions: Array<{
    id: string;
    conversationId: string;
    category: string;
    sampleQuestion: string;
    createdAt: string;
  }>;
  commonMissingSkills: Array<{ skill: string; count: number }>;
  outcomes?: {
    uniqueDevices: number;
    returningDevices: number;
    returningDeviceRatePct: number;
    resumesAnalyzed: number;
    gapsConfirmed: number;
    gapConfirmationRatePct: number;
    jobClicks: number;
  };
  alerts?: Array<{ level: 'warning' | 'info'; message: string }>;
  kbHealth?: {
    chunksCount: number;
    nearMissRatePct?: number;
    unansweredRatePct?: number;
    similarityHistogram: Array<{ range: string; count: number }>;
    nearMissQuestions: Array<{
      id: string;
      sampleQuestion: string;
      similarity: number;
      createdAt: string;
    }>;
  };
}

interface ConversationDetail {
  conversation: { id: string; title: string; created_at: string };
  messages: Array<{
    id: string;
    role: string;
    content: string;
    kind: string;
    created_at: string;
  }>;
  usageEvents: Array<{
    id: string;
    stage: string;
    model: string;
    input_tokens: number;
    output_tokens: number;
    cost_usd: number;
    latency_ms: number;
    created_at: string;
  }>;
  feedback: Array<{ message_id: string; rating: string }>;
  sentimentEvals: Array<{ sentiment: string; confidence: number }>;
}

const SENTIMENT_COLORS: Record<string, string> = {
  happy: '#10b981',
  neutral: '#f59e0b',
  not_happy: '#ef4444',
};

function escapeCsvCell(val: string | number): string {
  const s = String(val).replace(/"/g, '""');
  return `"${s}"`;
}

function downloadInsightsCsv(data: DashboardData) {
  const rows: string[] = [
    ['Section', 'Item', 'Category / Value', 'Date'].map(escapeCsvCell).join(','),
    [
      'Cost Summary',
      'Total Estimated Cost',
      formatCostInrUsd(data.kpis.estimatedCostUsd),
      '',
    ]
      .map(escapeCsvCell)
      .join(','),
  ];

  for (const st of data.costByStage) {
    rows.push(
      ['Cost by Stage', st.stage, formatCostInrUsd(st.costUsd), '']
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const rc of data.recentConversations) {
    rows.push(
      ['Conversation Cost', rc.sampleQuestion, formatCostInrUsd(rc.costUsd), rc.createdAt]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const uq of data.unansweredQuestions) {
    rows.push(
      ['Unanswered Question', uq.sampleQuestion, uq.category, uq.createdAt]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const ms of data.commonMissingSkills) {
    rows.push(
      ['Common Missing Skill', ms.skill, ms.count, '']
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `alumnx-insights-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const ADMIN_KEY_STORAGE = 'alumnx_dashboard_admin_key';

function getStoredAdminKey(): string {
  if (typeof window === 'undefined') return '';
  return sessionStorage.getItem(ADMIN_KEY_STORAGE) ?? '';
}

export default function DashboardPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [hideSeeded, setHideSeeded] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');

  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [convDetail, setConvDetail] = useState<ConversationDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (hideSeeded) params.set('hideSeeded', 'true');
      const adminKey = getStoredAdminKey();
      const res = await fetch(`/api/dashboard?${params.toString()}`, {
        headers: adminKey ? { 'x-admin-key': adminKey } : {},
      });
      const json = await res.json();
      if (res.status === 401) {
        setNeedsPasscode(true);
        setData(null);
        return;
      }
      if (!res.ok) {
        throw new Error(json.error || 'Failed to load dashboard.');
      }
      setNeedsPasscode(false);
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load dashboard.'
      );
    } finally {
      setLoading(false);
    }
  }, [from, to, hideSeeded]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (hideSeeded) params.set('hideSeeded', 'true');
    const adminKey = getStoredAdminKey();

    fetch(`/api/dashboard?${params.toString()}`, {
      headers: adminKey ? { 'x-admin-key': adminKey } : {},
    })
      .then(async (res) => {
        const json = await res.json();
        if (res.status === 401) {
          if (active) setNeedsPasscode(true);
          return null;
        }
        if (!res.ok) {
          throw new Error(json.error || 'Failed to load dashboard.');
        }
        return json as DashboardData;
      })
      .then((json) => {
        if (active && json) {
          setNeedsPasscode(false);
          setData(json);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Could not load dashboard.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [from, to, hideSeeded]);

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = passcodeInput.trim();
    if (!trimmed) return;
    sessionStorage.setItem(ADMIN_KEY_STORAGE, trimmed);
    setPasscodeInput('');
    await fetchDashboard();
  };

  const openDetail = async (id: string) => {
    setSelectedConvId(id);
    setLoadingDetail(true);
    setConvDetail(null);
    try {
      const adminKey = getStoredAdminKey();
      const res = await fetch(`/api/dashboard/conversations/${id}`, {
        headers: adminKey ? { 'x-admin-key': adminKey } : {},
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to load details.');
      setConvDetail(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load conversation.'
      );
    } finally {
      setLoadingDetail(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#f4f6f8] text-[#111b21]">
      {/* Header */}
      <header className="z-10 flex flex-wrap items-center justify-between gap-3 bg-[#075E54] px-4 py-3.5 text-white shadow-sm sm:px-6 sm:py-4 md:sticky md:top-0">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium hover:bg-white/25"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Back to Chat</span>
          </Link>
          <div className="hidden h-9 shrink-0 items-center justify-center rounded-lg bg-[#111b21] px-2.5 text-[11px] font-bold tracking-tight text-white ring-1 ring-orange-400/60 sm:flex">
            <span>Alumnx</span>
            <span className="ml-1 text-orange-400">AI</span>
          </div>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold sm:text-base">
              Alumnx AI Labs Assistant — Analytics Dashboard
            </h1>
            <p className="truncate text-[11px] text-white/80 sm:text-xs">
              Alumnx AI Labs • Usage, Cost, Human Feedback &amp; AI Sentiment
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowMobileFilters((v) => !v)}
          className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-medium sm:hidden"
        >
          {showMobileFilters ? 'Hide Filters' : 'Filters'}
        </button>

        {/* Date Filter & Seeded Toggle */}
        <div
          className={`${
            showMobileFilters ? 'flex' : 'hidden'
          } w-full flex-wrap items-center gap-2 text-xs sm:flex sm:w-auto`}
        >
          {(data?.kpis.seededCount ?? 0) > 0 && !hideSeeded && (
            <span className="rounded-full bg-amber-300/90 px-2.5 py-1 font-semibold text-[#075E54]">
              Seeded demo data ({data?.kpis.seededCount})
            </span>
          )}
          <label className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5">
            <input
              type="checkbox"
              checked={hideSeeded}
              onChange={(e) => setHideSeeded(e.target.checked)}
              className="accent-[#25D366]"
            />
            <span>Hide seeded</span>
          </label>
          <div className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5">
            <Calendar className="h-3.5 w-3.5" />
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="bg-transparent text-white outline-none [color-scheme:dark]"
              aria-label="From date"
            />
            <span>to</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="bg-transparent text-white outline-none [color-scheme:dark]"
              aria-label="To date"
            />
          </div>
          <button
            type="button"
            onClick={() => void fetchDashboard()}
            className="inline-flex items-center gap-1 rounded-lg bg-[#25D366] px-3 py-1.5 font-semibold text-[#075E54] hover:bg-[#20bd5a]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {data && (
            <button
              type="button"
              onClick={() => downloadInsightsCsv(data)}
              className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 font-medium text-white hover:bg-white/25"
              title="Export unanswered questions and common missing skills as CSV"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {error}
          </div>
        )}

        {needsPasscode ? (
          <form
            onSubmit={handlePasscodeSubmit}
            className="mx-auto mt-12 max-w-sm rounded-xl border border-[#e9edef] bg-white p-6 shadow-xs space-y-4"
          >
            <h2 className="text-base font-semibold text-[#075E54]">
              Dashboard Passcode Required
            </h2>
            <p className="text-xs text-[#667781]">
              Enter the admin key to view analytics. It will be stored in this
              tab&apos;s sessionStorage.
            </p>
            <input
              type="password"
              value={passcodeInput}
              onChange={(e) => setPasscodeInput(e.target.value)}
              placeholder="Enter admin passcode..."
              className="w-full rounded-lg border border-[#d1d7db] px-3 py-2 text-sm outline-none focus:border-[#008069]"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-[#008069] px-4 py-2 text-sm font-medium text-white hover:bg-[#016b58]"
            >
              Unlock Dashboard
            </button>
          </form>
        ) : loading && !data ? (
          <div className="rounded-xl bg-white p-12 text-center text-sm text-[#667781] shadow-xs">
            Loading analytics...
          </div>
        ) : data ? (
          <>
            {/* Automated Retrieval & Coverage Alerts */}
            {data.alerts && data.alerts.length > 0 && (
              <section className="space-y-2">
                {data.alerts.map((al, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900"
                  >
                    Alert: {al.message}
                  </div>
                ))}
              </section>
            )}

            {/* KPI Cards */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <div className="flex items-center justify-between text-xs text-[#667781]">
                  <span>Total Conversations</span>
                  <MessageSquare className="h-4 w-4 text-[#008069]" />
                </div>
                <div className="mt-2 text-2xl font-bold">
                  {data.kpis.totalConversations.toLocaleString()}
                </div>
              </div>

              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <div className="flex items-center justify-between text-xs text-[#667781]">
                  <span>Total Queries</span>
                  <Bot className="h-4 w-4 text-[#008069]" />
                </div>
                <div className="mt-2 text-2xl font-bold">
                  {data.kpis.totalQueries.toLocaleString()}
                </div>
              </div>

              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <div className="flex items-center justify-between text-xs text-[#667781]">
                  <span>Total Tokens</span>
                  <Cpu className="h-4 w-4 text-[#008069]" />
                </div>
                <div className="mt-2 text-2xl font-bold">
                  {data.kpis.totalTokens.toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-[#667781]">
                  In: {data.kpis.totalInputTokens.toLocaleString()} • Out:{' '}
                  {data.kpis.totalOutputTokens.toLocaleString()}
                </div>
              </div>

              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <div className="flex items-center justify-between text-xs text-[#667781]">
                  <span>Estimated Cost</span>
                  <Coins className="h-4 w-4 text-[#008069]" />
                </div>
                <div className="mt-2 text-2xl font-bold">
                  {formatInr(data.kpis.estimatedCostUsd)}
                </div>
                <div className="mt-0.5 text-xs text-[#667781]">
                  about {formatUsdSmall(data.kpis.estimatedCostUsd)}
                </div>
                {data.kpis.hasEstimatedUsage && (
                  <div className="mt-1 text-[11px] text-[#667781]">
                    * Includes estimated embedding tokens
                  </div>
                )}
              </div>
            </section>

            {/* Credit Used Panel */}
            {(() => {
              const spentInr = usdToInr(data.kpis.estimatedCostUsd);
              const pct = Math.min(100, (spentInr / DEFAULT_CREDIT_INR) * 100);
              return (
                <section className="rounded-xl border border-[#e9edef] bg-white p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#111b21]">
                      Credit used
                    </span>
                    <span className="font-medium text-[#075E54]">
                      {formatInr(data.kpis.estimatedCostUsd)} / Rs{' '}
                      {DEFAULT_CREDIT_INR} ({pct.toFixed(2)}%)
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#e9edef]">
                    <div
                      className="h-full rounded-full bg-[#008069] transition-all"
                      style={{ width: `${Math.max(pct, spentInr > 0 ? 1 : 0)}%` }}
                    />
                  </div>
                </section>
              );
            })()}

            {/* Outcome Funnel & Retention */}
            {data.outcomes && (
              <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-[#e9edef] bg-white p-4 shadow-xs">
                  <div className="text-xs text-[#667781]">Returning Devices</div>
                  <div className="mt-1 text-xl font-bold text-[#075E54]">
                    {data.outcomes.returningDeviceRatePct}%
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#667781]">
                    {data.outcomes.returningDevices} of {data.outcomes.uniqueDevices} devices
                  </div>
                </div>

                <div className="rounded-xl border border-[#e9edef] bg-white p-4 shadow-xs">
                  <div className="text-xs text-[#667781]">Resumes Analyzed</div>
                  <div className="mt-1 text-xl font-bold">
                    {data.outcomes.resumesAnalyzed}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#667781]">
                    Talent Hunt candidates
                  </div>
                </div>

                <div className="rounded-xl border border-[#e9edef] bg-white p-4 shadow-xs">
                  <div className="text-xs text-[#667781]">Gap Confirmation Rate</div>
                  <div className="mt-1 text-xl font-bold text-[#008069]">
                    {data.outcomes.gapConfirmationRatePct}%
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#667781]">
                    {data.outcomes.gapsConfirmed} confirmed self-reported skills
                  </div>
                </div>

                <div className="rounded-xl border border-[#e9edef] bg-white p-4 shadow-xs">
                  <div className="text-xs text-[#667781]">Job Apply Clicks</div>
                  <div className="mt-1 text-xl font-bold text-emerald-700">
                    {data.outcomes.jobClicks}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#667781]">
                    View Job conversions
                  </div>
                </div>
              </section>
            )}

            {/* Charts Row 1: Question Types + Sentiment Donut + Feedback Source Split */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <h2 className="mb-4 text-sm font-semibold">Question Types</h2>
                {data.questionTypes.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#667781]">
                    No question data yet.
                  </p>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.questionTypes}
                        layout="vertical"
                        margin={{ left: 10, right: 16 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis type="number" allowDecimals={false} />
                        <YAxis
                          dataKey="category"
                          type="category"
                          width={125}
                          tick={{ fontSize: 11 }}
                        />
                        <Tooltip />
                        <Bar dataKey="count" fill="#008069" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <h2 className="mb-4 text-sm font-semibold">
                  Sentiment Distribution
                </h2>
                {data.sentimentDistribution.every((d) => d.value === 0) ? (
                  <p className="py-12 text-center text-xs text-[#667781]">
                    No feedback or sentiment evaluations yet.
                  </p>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.sentimentDistribution}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={80}
                          paddingAngle={3}
                        >
                          {data.sentimentDistribution.map((entry) => (
                            <Cell
                              key={entry.key}
                              fill={SENTIMENT_COLORS[entry.key] ?? '#94a3b8'}
                            />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Separate & Clearly Labelled Human vs AI Split */}
              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef] flex flex-col justify-between">
                <div>
                  <h2 className="mb-1 text-sm font-semibold">
                    Feedback Source Split
                  </h2>
                  <p className="mb-4 text-xs text-[#667781]">
                    Human feedback and AI sentiment are stored separately and
                    never merged or overwritten.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                        <UserCheck className="h-4 w-4" />
                        Human Provided (feedback table)
                      </span>
                      <span className="text-lg font-bold text-emerald-900">
                        {data.feedbackSourceSplit.humanProvidedCount}
                      </span>
                    </div>
                    <div className="mt-2 flex gap-3 text-[11px] text-emerald-800">
                      <span>
                        Happy: {data.feedbackSourceSplit.humanCounts.happy}
                      </span>
                      <span>
                        Neutral: {data.feedbackSourceSplit.humanCounts.neutral}
                      </span>
                      <span>
                        Not happy:{' '}
                        {data.feedbackSourceSplit.humanCounts.not_happy}
                      </span>
                    </div>
                  </div>

                  <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-900">
                        <Bot className="h-4 w-4" />
                        AI Evaluated (sentiment_evals table)
                      </span>
                      <span className="text-lg font-bold text-sky-900">
                        {data.feedbackSourceSplit.aiEvaluatedCount}
                      </span>
                    </div>
                    <div className="mt-2 flex gap-3 text-[11px] text-sky-800">
                      <span>
                        Happy: {data.feedbackSourceSplit.aiCounts.happy}
                      </span>
                      <span>
                        Neutral: {data.feedbackSourceSplit.aiCounts.neutral}
                      </span>
                      <span>
                        Not happy: {data.feedbackSourceSplit.aiCounts.not_happy}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Charts Row 2: Daily Trend + Cost by Stage */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <h2 className="mb-4 text-sm font-semibold">
                  Token &amp; Cost Trend by Day
                </h2>
                {data.dailyTrend.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#667781]">
                    No usage events recorded yet.
                  </p>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={data.dailyTrend.map((d) => ({
                          ...d,
                          costInr: Number(usdToInr(d.costUsd).toFixed(4)),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                        <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          tick={{ fontSize: 11 }}
                        />
                        <Tooltip
                          formatter={(value, name) => {
                            if (name === 'Cost (Rs)') {
                              const inr = Number(value ?? 0);
                              return [`Rs ${inr.toFixed(4)}`, name];
                            }
                            return [value, name];
                          }}
                        />
                        <Legend />
                        <Line
                          yAxisId="left"
                          type="monotone"
                          dataKey="tokens"
                          name="Tokens"
                          stroke="#008069"
                          strokeWidth={2}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="costInr"
                          name="Cost (Rs)"
                          stroke="#0284c7"
                          strokeWidth={2}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <h2 className="mb-4 text-sm font-semibold">Cost by Stage</h2>
                {data.costByStage.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[#667781]">
                    No stage data recorded yet.
                  </p>
                ) : (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={data.costByStage.map((s) => ({
                          ...s,
                          costInr: Number(usdToInr(s.costUsd).toFixed(4)),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip
                          formatter={(_val, _name, item) => {
                            const usd = Number(
                              (item?.payload as { costUsd?: number })?.costUsd ?? 0
                            );
                            return [formatCostInrUsd(usd), 'Cost'];
                          }}
                        />
                        <Bar
                          dataKey="costInr"
                          name="Cost (Rs)"
                          fill="#075E54"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </section>

            {/* Knowledge Base Health Panel */}
            {data.kbHealth && (
              <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="rounded-xl border border-[#e9edef] bg-white p-5 shadow-xs">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">
                      Knowledge Base Health — Similarity Histogram
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#e7f8ef] px-2.5 py-0.5 font-semibold text-[#075E54]">
                        <Database className="h-3 w-3" />
                        {data.kbHealth.chunksCount} chunks
                      </span>
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-medium text-amber-800">
                        Near-miss: {data.kbHealth.nearMissRatePct ?? 0}%
                      </span>
                      <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-medium text-red-800">
                        Unanswered: {data.kbHealth.unansweredRatePct ?? 0}%
                      </span>
                    </div>
                  </div>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.kbHealth.similarityHistogram}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="range" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar
                          dataKey="count"
                          name="Queries"
                          fill="#008069"
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-xl border border-[#e9edef] bg-white p-5 shadow-xs">
                  <h2 className="mb-3 text-sm font-semibold">
                    Near-Miss Questions (Similarity 0.45 – 0.55)
                  </h2>
                  {data.kbHealth.nearMissQuestions.length === 0 ? (
                    <p className="py-10 text-center text-xs text-[#667781]">
                      No near-miss questions in this range yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#f0f2f5] text-xs">
                      {data.kbHealth.nearMissQuestions.map((nm) => (
                        <li
                          key={nm.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <span className="line-clamp-1 font-medium text-[#111b21]">
                            {nm.sampleQuestion}
                          </span>
                          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                            {nm.similarity}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {/* Extra Panels: Unanswered Questions + Common Missing Skills */}
            <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <h2 className="mb-3 text-sm font-semibold">
                  Questions Not Answered from Knowledge Base
                </h2>
                {data.unansweredQuestions.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#667781]">
                    All logged questions were answered from the Knowledge Base.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#f0f2f5] text-xs">
                    {data.unansweredQuestions.map((uq) => (
                      <li
                        key={uq.id}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <span className="line-clamp-1 font-medium text-[#111b21]">
                          {uq.sampleQuestion}
                        </span>
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                          {uq.category}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
                <h2 className="mb-3 text-sm font-semibold">
                  Most Common Missing Skills in Resumes
                </h2>
                {data.commonMissingSkills.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#667781]">
                    No resume skill gap data yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {data.commonMissingSkills.map((ms) => (
                      <span
                        key={ms.skill}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#d1d7db] bg-[#f8f9fa] px-3 py-1 text-xs"
                      >
                        <span className="font-medium">{ms.skill}</span>
                        <span className="rounded-full bg-[#008069] px-1.5 py-0.2 text-[10px] text-white">
                          {ms.count}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Recent Conversations Table */}
            <section className="rounded-xl bg-white p-5 shadow-xs border border-[#e9edef]">
              <h2 className="mb-3 text-sm font-semibold">
                Recent Conversations (click a row for per-query breakdown)
              </h2>
              {data.recentConversations.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#667781]">
                  No conversations recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#e9edef] text-[#667781]">
                      <tr>
                        <th className="py-2 pr-4 font-medium">
                          Sample Question
                        </th>
                        <th className="py-2 pr-4 font-medium">
                          Human Feedback
                        </th>
                        <th className="py-2 pr-4 font-medium">AI Sentiment</th>
                        <th className="py-2 pr-4 font-medium">Source</th>
                        <th className="py-2 pr-4 font-medium">Tokens (In/Out)</th>
                        <th className="py-2 font-medium">Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f0f2f5]">
                      {data.recentConversations.map((c) => (
                        <tr
                          key={c.id}
                          tabIndex={0}
                          role="button"
                          onClick={() => void openDetail(c.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void openDetail(c.id);
                            }
                          }}
                          className="cursor-pointer transition hover:bg-[#f8f9fa] focus:bg-[#f0f2f5] focus:outline-none"
                        >
                          <td className="max-w-xs truncate py-2.5 pr-4 font-medium">
                            {c.sampleQuestion}
                          </td>
                          <td className="py-2.5 pr-4 capitalize">
                            {c.humanFeedback
                              ? c.humanFeedback.replace('_', ' ')
                              : '—'}
                          </td>
                          <td className="py-2.5 pr-4 capitalize">
                            {c.aiSentiment
                              ? `${c.aiSentiment.replace('_', ' ')} (${Math.round((c.aiConfidence ?? 0) * 100)}%)`
                              : '—'}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                c.sentimentSource === 'Human Provided'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : c.sentimentSource === 'AI Evaluated'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {c.sentimentSource}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4">
                            {c.inputTokens.toLocaleString()} /{' '}
                            {c.outputTokens.toLocaleString()}
                          </td>
                          <td className="py-2.5 font-mono">
                            <span>{formatInr(c.costUsd)}</span>{' '}
                            <span className="text-[10px] text-[#667781]">
                              ({formatUsdSmall(c.costUsd)})
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </main>

      {/* Single Conversation Click-through Modal */}
      {selectedConvId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-xl">
            <div className="flex items-center justify-between bg-[#075E54] px-5 py-3.5 text-white">
              <h3 className="text-sm font-semibold">
                Conversation Per-Query Breakdown
              </h3>
              <button
                type="button"
                onClick={() => setSelectedConvId(null)}
                className="rounded p-1 hover:bg-white/15"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {loadingDetail ? (
                <p className="py-8 text-center text-[#667781]">
                  Loading conversation breakdown...
                </p>
              ) : convDetail ? (
                <>
                  <div>
                    <h4 className="mb-2 font-semibold text-[#075E54]">
                      Messages ({convDetail.messages.length})
                    </h4>
                    <div className="space-y-2">
                      {convDetail.messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-lg p-3 ${
                            m.role === 'user'
                              ? 'bg-[#d9fdd3]'
                              : 'bg-[#f4f6f8] border border-[#e9edef]'
                          }`}
                        >
                          <div className="mb-1 font-semibold uppercase text-[10px] text-[#54656f]">
                            {m.role} • {m.kind}
                          </div>
                          <p className="whitespace-pre-wrap">{m.content}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2 font-semibold text-[#075E54]">
                      Usage Events Breakdown ({convDetail.usageEvents.length})
                    </h4>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#e9edef] text-[#667781]">
                          <tr>
                            <th className="py-1.5 pr-3">Stage</th>
                            <th className="py-1.5 pr-3">Model</th>
                            <th className="py-1.5 pr-3">In</th>
                            <th className="py-1.5 pr-3">Out</th>
                            <th className="py-1.5 pr-3">Latency</th>
                            <th className="py-1.5">Cost</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#f0f2f5]">
                          {convDetail.usageEvents.map((ev) => (
                            <tr key={ev.id}>
                              <td className="py-1.5 pr-3 font-medium">
                                {ev.stage}
                              </td>
                              <td className="py-1.5 pr-3">{ev.model}</td>
                              <td className="py-1.5 pr-3">
                                {ev.input_tokens.toLocaleString()}
                              </td>
                              <td className="py-1.5 pr-3">
                                {ev.output_tokens.toLocaleString()}
                              </td>
                              <td className="py-1.5 pr-3">
                                {ev.latency_ms}ms
                              </td>
                              <td className="py-1.5 font-mono">
                                <span>{formatInr(Number(ev.cost_usd))}</span>{' '}
                                <span className="text-[10px] text-[#667781]">
                                  ({formatUsdSmall(Number(ev.cost_usd))})
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
