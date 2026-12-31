'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Frown,
  Meh,
  Menu,
  MessageSquarePlus,
  Paperclip,
  Send,
  Smile,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { formatInr, formatUsdSmall } from '@/lib/config/pricing';

interface ConversationItem {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface JobCard {
  id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  fitScore: number;
  matchedSkills?: string[];
  missingSkills?: string[];
  reason?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  kind: 'text' | 'resume' | 'jobs';
  metadata?: Record<string, unknown>;
  created_at: string;
}

interface ResumeProfile {
  id: string;
  skills: string[];
  self_reported_skills: string[];
  summary: string;
}

interface MessageUsage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  model: string;
  latencyMs: number;
}

interface ConversationTotals {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

type FeedbackRating = 'happy' | 'neutral' | 'not_happy';

const DEVICE_ID_STORAGE_KEY = 'alumnx_device_id';
const ACTIVE_CONV_STORAGE_KEY = 'alumnx_active_conversation_id';
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return '';
  let id = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
  if (!id || id.length < 8) {
    id =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dev_${Math.random().toString(36).slice(2)}_${Date.now()}`;
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
  }
  return id;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function toFriendlyError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message.trim();
  if (
    /failed to fetch|networkerror|network request failed|load failed/i.test(msg)
  ) {
    return 'You appear to be offline. Please check your internet connection and try again.';
  }
  if (!msg || msg.startsWith('{')) return fallback;
  return msg;
}

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderFormattedContent(content: string): React.ReactNode {
  const lines = content.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    nodes.push(
      <ul key={`ul-${keyPrefix}`} className="my-1 ml-4 list-disc space-y-0.5">
        {listItems.map((item, i) => (
          <li key={i}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((line, idx) => {
    const bulletMatch = line.match(/^\s*[*-]\s+(.+)$/);
    if (bulletMatch) {
      listItems.push(bulletMatch[1]);
      return;
    }
    flushList(String(idx));
    if (!line.trim()) {
      nodes.push(<div key={`br-${idx}`} className="h-2" />);
    } else {
      nodes.push(
        <p key={`p-${idx}`} className="leading-relaxed">
          {renderInlineBold(line)}
        </p>
      );
    }
  });
  flushList('end');
  return <div className="space-y-0.5">{nodes}</div>;
}

export default function ChatApp() {
  const [deviceId, setDeviceId] = useState<string>('');
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(
    null
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [usageByMessage, setUsageByMessage] = useState<
    Record<string, MessageUsage>
  >({});
  const [feedbackByMessage, setFeedbackByMessage] = useState<
    Record<string, FeedbackRating>
  >({});
  const [resumeProfile, setResumeProfile] = useState<ResumeProfile | null>(
    null
  );
  const [totals, setTotals] = useState<ConversationTotals>({
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
  });
  const [expandedUsage, setExpandedUsage] = useState<Record<string, boolean>>({});
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [input, setInput] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tempMsgCounterRef = useRef<number>(0);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending, uploadingResume, scrollToBottom]);

  const loadConversations = useCallback(async (devId: string) => {
    setLoadingList(true);
    try {
      const res = await fetch(
        `/api/conversations?deviceId=${encodeURIComponent(devId)}`
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load conversations.');
      }
      setConversations(data.conversations ?? []);
    } catch (err) {
      setError(toFriendlyError(err, 'Failed to load conversations.'));
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const id = getOrCreateDeviceId();
    if (!id) return;

    fetch(`/api/conversations?deviceId=${encodeURIComponent(id)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not load conversations.');
        }
        return data;
      })
      .then(async (data) => {
        if (!active) return;
        const convList: ConversationItem[] = data.conversations ?? [];
        setDeviceId(id);
        setConversations(convList);
        const savedConvId = sessionStorage.getItem(ACTIVE_CONV_STORAGE_KEY);
        if (savedConvId && convList.some((c) => c.id === savedConvId)) {
          setActiveConversationId(savedConvId);
          setLoadingMessages(true);
          try {
            const convRes = await fetch(
              `/api/conversations/${encodeURIComponent(savedConvId)}?deviceId=${encodeURIComponent(id)}`
            );
            const convData = await convRes.json();
            if (active && convRes.ok) {
              setMessages(convData.messages ?? []);
              setUsageByMessage(convData.usageByMessage ?? {});
              setFeedbackByMessage(convData.feedbackByMessage ?? {});
              setResumeProfile(convData.resumeProfile ?? null);
              setTotals(
                convData.totals ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 }
              );
            }
          } finally {
            if (active) setLoadingMessages(false);
          }
        }
      })
      .catch((err) => {
        if (active) {
          setDeviceId(id);
          setError(toFriendlyError(err, 'Failed to load conversations.'));
        }
      })
      .finally(() => {
        if (active) setLoadingList(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const openConversation = useCallback(
    async (convId: string) => {
      if (!deviceId) return;
      setError(null);
      setLoadingMessages(true);
      setActiveConversationId(convId);
      sessionStorage.setItem(ACTIVE_CONV_STORAGE_KEY, convId);
      setSidebarOpen(false);
      try {
        const res = await fetch(
          `/api/conversations/${encodeURIComponent(convId)}?deviceId=${encodeURIComponent(deviceId)}`
        );
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not load conversation.');
        }
        setMessages(data.messages ?? []);
        setUsageByMessage(data.usageByMessage ?? {});
        setFeedbackByMessage(data.feedbackByMessage ?? {});
        setResumeProfile(data.resumeProfile ?? null);
        setTotals(
          data.totals ?? { inputTokens: 0, outputTokens: 0, costUsd: 0 }
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load conversation.'
        );
      } finally {
        setLoadingMessages(false);
      }
    },
    [deviceId]
  );

  const handleNewChat = () => {
    setActiveConversationId(null);
    sessionStorage.removeItem(ACTIVE_CONV_STORAGE_KEY);
    setMessages([]);
    setUsageByMessage({});
    setFeedbackByMessage({});
    setResumeProfile(null);
    setTotals({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
    setError(null);
    setSidebarOpen(false);
  };

  const handleDeleteConversation = async (convId: string) => {
    if (!deviceId) return;
    setConfirmDeleteId(null);

    try {
      const res = await fetch(
        `/api/conversations/${encodeURIComponent(convId)}?deviceId=${encodeURIComponent(deviceId)}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not delete conversation.');
      }
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      if (activeConversationId === convId) {
        handleNewChat();
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete conversation.'
      );
    }
  };

  const handleCopyAnswer = async (msgId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msgId ? null : prev));
      }, 1500);
    } catch {
      // Ignore clipboard errors
    }
  };

  const sendMessageText = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || sending || uploadingResume || !deviceId) return;

    setError(null);
    setSending(true);
    setInput('');

    tempMsgCounterRef.current += 1;
    const optimisticUserMsg: ChatMessage = {
      id: `temp-${tempMsgCounterRef.current}`,
      role: 'user',
      content: trimmed,
      kind: 'text',
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId,
          conversationId: activeConversationId ?? undefined,
          message: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send message.');
      }

      setActiveConversationId(data.conversationId);
      sessionStorage.setItem(ACTIVE_CONV_STORAGE_KEY, data.conversationId);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUserMsg.id),
        data.userMessage,
        data.assistantMessage,
      ]);

      if (data.resumeProfile) {
        setResumeProfile(data.resumeProfile);
      }
      if (data.messageUsage && data.assistantMessage?.id) {
        setUsageByMessage((prev) => ({
          ...prev,
          [data.assistantMessage.id]: data.messageUsage,
        }));
      }
      if (data.conversationTotals) {
        setTotals(data.conversationTotals);
      }
      await loadConversations(deviceId);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      setInput(trimmed);
      setError(toFriendlyError(err, 'Failed to send message.'));
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    await sendMessageText(input);
  };

  const uploadResumeFile = async (file: File) => {
    if (!deviceId || sending || uploadingResume) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.pdf') && !lower.endsWith('.docx')) {
      setError('Unsupported file type. Please upload a .pdf or .docx resume.');
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setError('File is too large. Maximum resume size is 5 MB.');
      return;
    }

    setError(null);
    setUploadingResume(true);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('deviceId', deviceId);
      if (activeConversationId) {
        formData.append('conversationId', activeConversationId);
      }

      const res = await fetch('/api/resume', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to analyze resume.');
      }

      setActiveConversationId(data.conversationId);
      sessionStorage.setItem(ACTIVE_CONV_STORAGE_KEY, data.conversationId);
      setMessages((prev) => [...prev, data.userMessage, data.assistantMessage]);
      if (data.resumeProfile) {
        setResumeProfile(data.resumeProfile);
      }
      if (data.resumeProfile) {
        setResumeProfile(data.resumeProfile);
      }
      if (data.messageUsage && data.assistantMessage?.id) {
        setUsageByMessage((prev) => ({
          ...prev,
          [data.assistantMessage.id]: data.messageUsage,
        }));
      }
      if (data.conversationTotals) {
        setTotals(data.conversationTotals);
      }
      await loadConversations(deviceId);
    } catch (err) {
      setError(toFriendlyError(err, 'Resume upload failed.'));
    } finally {
      setUploadingResume(false);
    }
  };

  const handleConfirmSkill = async (skill: string, confirmed: boolean) => {
    if (!activeConversationId || !deviceId || sending || uploadingResume) return;
    setError(null);
    setSending(true);
    try {
      const res = await fetch('/api/resume/confirm-skill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId,
          conversationId: activeConversationId,
          skill,
          confirmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not update skill.');
      }
      setMessages((prev) => [...prev, data.userMessage, data.assistantMessage]);
      if (data.resumeProfile) {
        setResumeProfile(data.resumeProfile);
      }
      if (data.resumeProfile) {
        setResumeProfile(data.resumeProfile);
      }
      if (data.messageUsage && data.assistantMessage?.id) {
        setUsageByMessage((prev) => ({
          ...prev,
          [data.assistantMessage.id]: data.messageUsage,
        }));
      }
      if (data.conversationTotals) {
        setTotals(data.conversationTotals);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm skill.');
    } finally {
      setSending(false);
    }
  };

  const handleFeedback = async (messageId: string, rating: FeedbackRating) => {
    if (!activeConversationId || !deviceId) return;
    const prevRating = feedbackByMessage[messageId];
    setFeedbackByMessage((prev) => ({ ...prev, [messageId]: rating }));

    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deviceId,
          conversationId: activeConversationId,
          messageId,
          rating,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Could not save feedback.');
      }
    } catch (err) {
      setFeedbackByMessage((prev) => {
        const copy = { ...prev };
        if (prevRating) copy[messageId] = prevRating;
        else delete copy[messageId];
        return copy;
      });
      setError(err instanceof Error ? err.message : 'Failed to save feedback.');
    }
  };

  const toggleUsage = (msgId: string) => {
    setExpandedUsage((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const toggleSources = (msgId: string) => {
    setExpandedSources((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  const fallbackTotals = Object.values(usageByMessage).reduce(
    (acc, u) => ({
      inputTokens: acc.inputTokens + (u.inputTokens ?? 0),
      outputTokens: acc.outputTokens + (u.outputTokens ?? 0),
      costUsd: Number((acc.costUsd + (u.costUsd ?? 0)).toFixed(8)),
    }),
    { inputTokens: 0, outputTokens: 0, costUsd: 0 }
  );
  const displayTotals =
    totals.inputTokens + totals.outputTokens > 0 ? totals : fallbackTotals;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#eae6df] text-[#111b21]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-72 flex-col border-r border-[#d1d7db] bg-white transition-transform duration-200 md:static md:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between bg-[#008069] px-4 text-white">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5" />
            <span className="font-semibold tracking-tight">Alumnx Chats</span>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded p-1 hover:bg-white/10 md:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-[#e9edef] p-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#008069] px-3 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-[#016b58]"
          >
            <MessageSquarePlus className="h-4 w-4" />
            New chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loadingList ? (
            <div className="p-4 text-center text-xs text-[#667781]">
              Loading chats...
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#667781]">
              No conversations yet. Ask a question or upload a resume!
            </div>
          ) : (
            <ul className="divide-y divide-[#f0f2f5]">
              {conversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                return (
                  <li key={conv.id} className="group flex items-center hover:bg-[#f5f6f6]">
                    <button
                      type="button"
                      onClick={() => void openConversation(conv.id)}
                      className={`flex flex-1 flex-col items-start px-4 py-3 text-left transition ${
                        isActive ? 'bg-[#f0f2f5]' : ''
                      }`}
                    >
                      <span className="line-clamp-1 text-sm font-medium text-[#111b21]">
                        {conv.title || 'New chat'}
                      </span>
                      <span className="mt-0.5 text-[11px] text-[#667781]">
                        {new Date(conv.updated_at).toLocaleDateString()} •{' '}
                        {formatTime(conv.updated_at)}
                      </span>
                    </button>
                    {confirmDeleteId === conv.id ? (
                      <div className="mr-2 flex items-center gap-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => void handleDeleteConversation(conv.id)}
                          className="rounded bg-red-600 px-2 py-1 font-medium text-white hover:bg-red-700"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded border border-[#d1d7db] bg-white px-2 py-1 text-[#54656f] hover:bg-[#f0f2f5]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmDeleteId(conv.id);
                        }}
                        className="mr-2 rounded p-2 text-[#667781] opacity-70 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100"
                        title="Delete conversation"
                        aria-label="Delete conversation"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

      </aside>

      {/* Main Chat Panel */}
      <main
        className="relative flex min-w-0 flex-1 flex-col overflow-hidden"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingFile(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) void uploadResumeFile(dropped);
        }}
      >
        {isDraggingFile && (
          <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-[#075E54]/80 text-white backdrop-blur-xs">
            <div className="rounded-xl border-2 border-dashed border-white px-8 py-6 text-center">
              <p className="text-base font-semibold">
                Drop your resume (PDF or .docx, max 5 MB)
              </p>
            </div>
          </div>
        )}
        <header className="flex h-16 shrink-0 items-center justify-between gap-2 bg-[#075E54] px-3 text-white shadow-sm sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded p-1.5 hover:bg-white/10 md:hidden"
              aria-label="Open chat list"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex h-10 shrink-0 items-center justify-center rounded-lg bg-[#111b21] px-2.5 text-[11px] font-bold tracking-tight text-white ring-1 ring-orange-400/60">
              <span>Alumnx</span>
              <span className="ml-1 text-orange-400">AI</span>
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-semibold leading-tight sm:text-base">
                Alumnx AI Labs Assistant
              </h1>
              <p className="truncate text-[11px] text-white/80 sm:text-xs">
                Alumnx AI Labs • Hyderabad &amp; Talent Hunt
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium sm:px-3 sm:text-xs"
              title="Total tokens and estimated cost for this conversation"
            >
              {(displayTotals.inputTokens + displayTotals.outputTokens).toLocaleString()}
              <span className="hidden sm:inline"> tok</span> •{' '}
              {formatInr(displayTotals.costUsd)}{' '}
              <span className="hidden text-[10px] opacity-80 sm:inline">
                ({formatUsdSmall(displayTotals.costUsd)})
              </span>
            </div>
            <Link
              href="/dashboard"
              className="rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-medium transition hover:bg-white/25 sm:text-xs"
            >
              Dashboard
            </Link>
          </div>
        </header>

        {/* Active Resume Skills Bar (Resume vs Self-reported) */}
        {resumeProfile && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#d1d7db] bg-[#f8f9fa] px-4 py-2 text-[11px]">
            <span className="font-semibold text-[#075E54]">Profile Skills:</span>
            {(resumeProfile.skills ?? []).slice(0, 8).map((s) => (
              <span
                key={`res-${s}`}
                className="rounded-full bg-[#e7f8ef] px-2 py-0.5 text-[#075E54]"
                title="Extracted from resume"
              >
                {s}
              </span>
            ))}
            {(resumeProfile.self_reported_skills ?? []).map((s) => (
              <span
                key={`self-${s}`}
                className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900 border border-amber-300"
                title="Self-reported in chat"
              >
                {s} (Self-reported)
              </span>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-center justify-between border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="ml-3 font-semibold hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Messages Area */}
        <div
          className="flex-1 overflow-y-auto px-4 py-4 sm:px-8"
          style={{
            backgroundColor: '#efeae2',
            backgroundImage:
              'radial-gradient(rgba(17, 27, 33, 0.06) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          {loadingMessages ? (
            <div className="flex h-full items-center justify-center text-sm text-[#667781]">
              Loading conversation history...
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto flex max-w-3xl flex-col gap-3">
              <div className="flex flex-col items-start">
                <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-[#111b21] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  <span>Alumnx AI Labs</span>
                  <span className="h-1.5 w-1.5 rounded-full bg-orange-400" />
                </div>
                <div className="max-w-[90%] rounded-lg rounded-tl-none bg-white px-3.5 py-2.5 text-sm text-[#111b21] shadow-sm sm:max-w-[78%]">
                  <p className="leading-relaxed">
                    Hi, I&apos;m the Alumnx AI Labs Assistant. Ask me about
                    programs, fees, cohorts or the FDE Talent Hunt, or upload
                    your resume for job matches.
                  </p>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[
                    'What does the AI FDE Accelerator cost?',
                    'When is the next cohort?',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => void sendMessageText(sample)}
                      className="rounded-full border border-[#d1d7db] bg-white px-3 py-1.5 text-left text-xs font-medium text-[#111b21] shadow-xs transition hover:bg-[#f8f9fa]"
                    >
                      {sample}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-full border border-[#008069]/40 bg-[#e7f8ef] px-3 py-1.5 text-left text-xs font-medium text-[#075E54] shadow-xs transition hover:bg-[#d9fdd3]"
                  >
                    Upload my resume for jobs
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-3">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const usage = usageByMessage[msg.id];
                const isExpanded = !!expandedUsage[msg.id];
                const rating = feedbackByMessage[msg.id];
                const jobs =
                  msg.kind === 'jobs' &&
                  Array.isArray(msg.metadata?.jobs)
                    ? (msg.metadata.jobs as JobCard[])
                    : [];
                const gapSkill =
                  msg.kind === 'jobs' &&
                  typeof msg.metadata?.gapSkill === 'string'
                    ? msg.metadata.gapSkill
                    : null;
                const sources = Array.isArray(msg.metadata?.sections)
                  ? (msg.metadata.sections as string[])
                  : [];
                const isNearMiss = msg.metadata?.isNearMiss === true;
                const isLatestMessage = idx === messages.length - 1;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      isUser ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`relative max-w-[90%] rounded-lg px-3.5 py-2.5 text-sm shadow-sm sm:max-w-[78%] ${
                        isUser
                          ? 'rounded-tr-none bg-[#d9fdd3] text-[#111b21]'
                          : 'rounded-tl-none bg-white text-[#111b21]'
                      }`}
                    >
                      {msg.kind === 'resume' && (
                        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#075E54]">
                          <FileText className="h-4 w-4" />
                          <span>Resume Uploaded</span>
                        </div>
                      )}

                      {!isUser && isNearMiss && (
                        <div className="mb-1.5 inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Uncertain match (near-miss)
                        </div>
                      )}

                      {isUser ? (
                        <p className="whitespace-pre-wrap leading-relaxed">
                          {msg.content}
                        </p>
                      ) : (
                        renderFormattedContent(msg.content)
                      )}

                      {/* Job Cards */}
                      {jobs.length > 0 && (
                        <div className="mt-3 flex flex-col gap-2.5">
                          {jobs.map((job) => (
                            <div
                              key={job.id}
                              className="rounded-lg border border-[#e9edef] bg-[#f8f9fa] p-3"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <div className="flex items-center gap-1.5 font-semibold text-[#111b21]">
                                    <Briefcase className="h-3.5 w-3.5 text-[#008069]" />
                                    <span>{job.title}</span>
                                  </div>
                                  <div className="text-xs text-[#54656f]">
                                    {job.company} • {job.location}
                                  </div>
                                </div>
                                <span className="shrink-0 rounded-full bg-[#e7f8ef] px-2 py-0.5 text-xs font-semibold text-[#075E54]">
                                  {job.fitScore}% fit
                                </span>
                              </div>
                              {job.reason && (
                                <p className="mt-1.5 text-xs text-[#3b4a54]">
                                  {job.reason}
                                </p>
                              )}
                              {job.url && job.url !== '#' && (
                                <a
                                  href={job.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => {
                                    if (!activeConversationId || !deviceId) return;
                                    void fetch('/api/events', {
                                      method: 'POST',
                                      headers: {
                                        'Content-Type': 'application/json',
                                      },
                                      body: JSON.stringify({
                                        deviceId,
                                        conversationId: activeConversationId,
                                        eventType: 'job_click',
                                        metadata: {
                                          jobTitle: job.title,
                                          company: job.company,
                                        },
                                      }),
                                      keepalive: true,
                                    });
                                  }}
                                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#008069] hover:underline"
                                >
                                  View Job
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Gap Question Quick Reply */}
                      {gapSkill && isLatestMessage && !sending && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleConfirmSkill(gapSkill, true)}
                            className="rounded-full bg-[#008069] px-3 py-1 text-xs font-medium text-white hover:bg-[#016b58]"
                          >
                            Yes, I have used {gapSkill}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleConfirmSkill(gapSkill, false)
                            }
                            className="rounded-full border border-[#d1d7db] bg-white px-3 py-1 text-xs font-medium text-[#54656f] hover:bg-[#f0f2f5]"
                          >
                            No
                          </button>
                        </div>
                      )}

                      <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#667781]">
                        <span>{formatTime(msg.created_at)}</span>
                      </div>
                    </div>

                    {/* Assistant message footer: Source chips + Feedback + Expandable Token/Cost */}
                    {!isUser && (
                      <div className="mt-1 flex max-w-full flex-col gap-1 pl-1">
                        {sources.length > 0 && (
                          <div className="flex flex-col items-start gap-1">
                            <button
                              type="button"
                              onClick={() => toggleSources(msg.id)}
                              className="inline-flex items-center gap-1 rounded-full border border-[#d1d7db] bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-[#075E54] transition hover:bg-white"
                            >
                              <span>
                                {isNearMiss
                                  ? `Closest section (${sources.length})`
                                  : `Sources (${sources.length})`}
                              </span>
                              {expandedSources[msg.id] ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                            {expandedSources[msg.id] && (
                              <div className="flex flex-wrap items-center gap-1">
                                {sources.map((sec) => (
                                  <span
                                    key={sec}
                                    className="max-w-[300px] truncate rounded-full border border-[#d1d7db] bg-white/90 px-2 py-0.5 text-[10px] text-[#075E54] sm:max-w-none"
                                    title={sec}
                                  >
                                    {sec}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleCopyAnswer(msg.id, msg.content)}
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] text-[#54656f] transition hover:bg-white/80 sm:px-2 sm:py-0.5"
                          title="Copy answer"
                        >
                          {copiedMsgId === msg.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy
                            </>
                          )}
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleFeedback(msg.id, 'happy')}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] transition sm:px-2 sm:py-0.5 ${
                              rating === 'happy'
                                ? 'bg-emerald-100 text-emerald-800 font-semibold'
                                : 'text-[#54656f] hover:bg-white/80'
                            }`}
                            title="Happy"
                          >
                            <Smile className="h-3 w-3" />
                            Happy
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleFeedback(msg.id, 'neutral')}
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] transition sm:px-2 sm:py-0.5 ${
                              rating === 'neutral'
                                ? 'bg-amber-100 text-amber-800 font-semibold'
                                : 'text-[#54656f] hover:bg-white/80'
                            }`}
                            title="Neutral"
                          >
                            <Meh className="h-3 w-3" />
                            Neutral
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleFeedback(msg.id, 'not_happy')
                            }
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] transition sm:px-2 sm:py-0.5 ${
                              rating === 'not_happy'
                                ? 'bg-red-100 text-red-800 font-semibold'
                                : 'text-[#54656f] hover:bg-white/80'
                            }`}
                            title="Not happy"
                          >
                            <Frown className="h-3 w-3" />
                            Not happy
                          </button>
                        </div>

                        {usage && (
                          <div>
                            <button
                              type="button"
                              onClick={() => toggleUsage(msg.id)}
                              className="inline-flex items-center gap-1 text-[11px] text-[#54656f] hover:text-[#111b21]"
                            >
                              <span>
                                {(
                                  usage.inputTokens + usage.outputTokens
                                ).toLocaleString()}{' '}
                                tokens • {formatInr(usage.costUsd)}{' '}
                                <span className="text-[10px] opacity-75">
                                  ({formatUsdSmall(usage.costUsd)})
                                </span>
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                            {isExpanded && (
                              <div className="mt-0.5 rounded bg-white/80 px-2 py-1 text-[11px] text-[#54656f] shadow-xs">
                                Model: {usage.model} • Input:{' '}
                                {usage.inputTokens.toLocaleString()} • Output:{' '}
                                {usage.outputTokens.toLocaleString()} • Latency:{' '}
                                {usage.latencyMs}ms
                              </div>
                            )}
                          </div>
                        )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {(sending || uploadingResume) && (
                <div className="flex items-start">
                  <div className="flex items-center gap-2 rounded-lg rounded-tl-none bg-white px-4 py-3 text-xs text-[#54656f] shadow-sm">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-[#667781] [animation-delay:-0.3s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-[#667781] [animation-delay:-0.15s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-[#667781]" />
                    {uploadingResume && (
                      <span>Analyzing resume &amp; matching jobs...</span>
                    )}
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Bottom Composer */}
        <div className="shrink-0 bg-[#f0f2f5] px-3 pt-2 pb-1.5 sm:px-4">
          <form
            onSubmit={handleSend}
            className="flex items-center gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void uploadResumeFile(file);
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={sending || uploadingResume}
              title="Upload resume (PDF or .docx, max 5 MB)"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#54656f] transition hover:bg-[#e9edef] disabled:opacity-40"
              aria-label="Attach resume"
            >
              <Paperclip className="h-5 w-5" />
            </button>

            <div className="relative min-w-0 flex-1">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Ask about Alumnx or drop a resume..."
                maxLength={4000}
                disabled={sending || uploadingResume}
                className="max-h-32 w-full resize-none rounded-2xl bg-white px-4 py-2.5 text-sm text-[#111b21] placeholder-[#667781] outline-none focus:ring-2 focus:ring-[#008069]/40 disabled:opacity-60"
              />
              {input.length >= 3500 && (
                <span className="absolute right-3 bottom-1 text-[10px] text-[#667781]">
                  {input.length}/4000
                </span>
              )}
            </div>

            <button
              type="submit"
              disabled={sending || uploadingResume || !input.trim()}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white transition hover:bg-[#016b58] disabled:opacity-40"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
          <p className="mt-1 text-center text-[10px] text-[#667781]">
            AI assistant. Answers come from the Alumnx Knowledge Base.
          </p>
        </div>
      </main>
    </div>
  );
}
