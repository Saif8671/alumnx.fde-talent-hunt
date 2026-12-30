'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Menu,
  MessageSquarePlus,
  Paperclip,
  Send,
  Sparkles,
  X,
} from 'lucide-react';

interface ConversationItem {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  kind: 'text' | 'resume' | 'jobs';
  metadata?: Record<string, unknown>;
  created_at: string;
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

const DEVICE_ID_STORAGE_KEY = 'alumnx_device_id';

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

function formatUsd(cost: number): string {
  if (cost <= 0) return '$0.0000';
  if (cost < 0.01) return `$${cost.toFixed(6)}`;
  return `$${cost.toFixed(4)}`;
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
  const [totals, setTotals] = useState<ConversationTotals>({
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
  });
  const [expandedUsage, setExpandedUsage] = useState<Record<string, boolean>>({});
  const [input, setInput] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending, scrollToBottom]);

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
      setError(
        err instanceof Error ? err.message : 'Failed to load conversations.'
      );
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    const id = getOrCreateDeviceId();
    setDeviceId(id);
    if (id) {
      void loadConversations(id);
    }
  }, [loadConversations]);

  const openConversation = useCallback(
    async (convId: string) => {
      if (!deviceId) return;
      setError(null);
      setLoadingMessages(true);
      setActiveConversationId(convId);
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
    setMessages([]);
    setUsageByMessage({});
    setTotals({ inputTokens: 0, outputTokens: 0, costUsd: 0 });
    setError(null);
    setSidebarOpen(false);
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending || !deviceId) return;

    setError(null);
    setSending(true);
    setInput('');

    const optimisticUserMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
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
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUserMsg.id),
        data.userMessage,
        data.assistantMessage,
      ]);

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
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const toggleUsage = (msgId: string) => {
    setExpandedUsage((prev) => ({ ...prev, [msgId]: !prev[msgId] }));
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#eae6df] text-[#111b21]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar: Conversations */}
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
              No conversations yet. Ask a question to get started!
            </div>
          ) : (
            <ul className="divide-y divide-[#f0f2f5]">
              {conversations.map((conv) => {
                const isActive = conv.id === activeConversationId;
                return (
                  <li key={conv.id}>
                    <button
                      type="button"
                      onClick={() => void openConversation(conv.id)}
                      className={`flex w-full flex-col items-start px-4 py-3 text-left transition hover:bg-[#f5f6f6] ${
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
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-[#e9edef] p-3">
          <Link
            href="/dashboard"
            className="flex items-center justify-center gap-2 rounded-lg border border-[#d1d7db] bg-[#f8f9fa] px-3 py-2 text-xs font-medium text-[#111b21] transition hover:bg-[#e9edef]"
          >
            <BarChart3 className="h-4 w-4 text-[#008069]" />
            Analytics Dashboard
          </Link>
        </div>
      </aside>

      {/* Main Chat Panel */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {/* WhatsApp Green Header */}
        <header className="flex h-16 shrink-0 items-center justify-between bg-[#075E54] px-4 text-white shadow-sm">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded p-1.5 hover:bg-white/10 md:hidden"
              aria-label="Open chat list"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#25D366] text-sm font-bold text-[#075E54]">
              AX
            </div>
            <div>
              <h1 className="text-base font-semibold leading-tight">
                Alumnx AI Labs Assistant
              </h1>
              <p className="text-xs text-white/80">
                Online • Hyderabad AI Training &amp; Talent Hunt
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="hidden rounded-full bg-white/15 px-3 py-1 text-xs font-medium sm:block"
              title="Total tokens and estimated cost for this conversation"
            >
              {(totals.inputTokens + totals.outputTokens).toLocaleString()} tok •{' '}
              {formatUsd(totals.costUsd)}
            </div>
            <Link
              href="/dashboard"
              className="rounded-md bg-white/15 px-2.5 py-1.5 text-xs font-medium hover:bg-white/25 md:hidden"
            >
              Dashboard
            </Link>
          </div>
        </header>

        {/* Error Banner */}
        {error && (
          <div className="flex items-center justify-between bg-red-50 px-4 py-2 text-xs text-red-700 border-b border-red-200">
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
            <div className="mx-auto mt-10 max-w-md rounded-xl bg-white/90 p-5 text-center shadow-sm">
              <p className="text-sm font-semibold text-[#075E54]">
                Welcome to Alumnx AI Labs Assistant
              </p>
              <p className="mt-2 text-xs leading-relaxed text-[#54656f]">
                Ask me anything about Alumnx programs, cohorts, schedules, or
                career guidance. Answers are strictly grounded in the Alumnx
                Knowledge Base.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {[
                  'When does the AI FDE Accelerator run?',
                  'Where is Alumnx AI Labs located?',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setInput(sample)}
                    className="rounded-full border border-[#d1d7db] bg-[#f8f9fa] px-3 py-1.5 text-xs text-[#111b21] transition hover:bg-[#e9edef]"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto flex max-w-3xl flex-col gap-3">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const usage = usageByMessage[msg.id];
                const isExpanded = !!expandedUsage[msg.id];

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      isUser ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`relative max-w-[85%] rounded-lg px-3.5 py-2 text-sm shadow-sm sm:max-w-[72%] ${
                        isUser
                          ? 'rounded-tr-none bg-[#d9fdd3] text-[#111b21]'
                          : 'rounded-tl-none bg-white text-[#111b21]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                      </p>
                      <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-[#667781]">
                        <span>{formatTime(msg.created_at)}</span>
                      </div>
                    </div>

                    {/* Expandable token & cost line for assistant answers */}
                    {!isUser && usage && (
                      <div className="mt-1 pl-1">
                        <button
                          type="button"
                          onClick={() => toggleUsage(msg.id)}
                          className="inline-flex items-center gap-1 text-[11px] text-[#54656f] hover:text-[#111b21]"
                        >
                          <span>
                            {(
                              usage.inputTokens + usage.outputTokens
                            ).toLocaleString()}{' '}
                            tokens • {formatUsd(usage.costUsd)}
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
                );
              })}

              {sending && (
                <div className="flex items-start">
                  <div className="flex items-center gap-1.5 rounded-lg rounded-tl-none bg-white px-4 py-3 shadow-sm">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-[#667781] [animation-delay:-0.3s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-[#667781] [animation-delay:-0.15s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-[#667781]" />
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* Bottom Message Composer */}
        <form
          onSubmit={handleSend}
          className="flex shrink-0 items-center gap-2 bg-[#f0f2f5] px-3 py-2.5 sm:px-4"
        >
          <button
            type="button"
            disabled
            title="Resume upload (PDF/DOCX) coming in Phase 2"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] opacity-50 cursor-not-allowed"
            aria-label="Attach resume"
          >
            <Paperclip className="h-5 w-5" />
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question about Alumnx..."
            maxLength={4000}
            disabled={sending}
            className="flex-1 rounded-full bg-white px-4 py-2.5 text-sm text-[#111b21] placeholder-[#667781] outline-none focus:ring-2 focus:ring-[#008069]/40 disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#008069] text-white transition hover:bg-[#016b58] disabled:opacity-40"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </main>
    </div>
  );
}
