'use client';

import React, { useRef, useState } from 'react';
import {
  Bot,
  Check,
  Crown,
  ExternalLink,
  KeyRound,
  Loader2,
  Paperclip,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { getCycleDisplayName } from '@/lib/cam/universalProject';
import {
  AiStrategyResponse,
  AiTierMode,
  AiUserSession,
  ClampingZone,
  EconomicsConfig,
  MachineSpec,
  MachiningArea,
  StockDimensions,
  ToolDefinition,
} from '@/lib/cam/types';

interface GeminiStrategistViewerProps {
  partNumber: string;
  materialId: string;
  machine: MachineSpec;
  stock: StockDimensions;
  clampingZones: ClampingZone[];
  tools: ToolDefinition[];
  areas: MachiningArea[];
  economics: EconomicsConfig;
  aiSession: AiUserSession;
  onUpdateAiSession: (session: AiUserSession) => void;
  onApplyAiCycleUpgrades: (
    upgrades: AiStrategyResponse['cycleUpgrades']
  ) => void;
}

export function GeminiStrategistViewer({
  partNumber,
  materialId,
  machine,
  stock,
  clampingZones,
  tools,
  areas,
  economics,
  aiSession,
  onUpdateAiSession,
  onApplyAiCycleUpgrades,
}: GeminiStrategistViewerProps) {
  const [strategy, setStrategy] = useState<AiStrategyResponse | null>(null);
  const [loadingStrategy, setLoadingStrategy] = useState(false);

  const [chatInput, setChatInput] = useState('');
  const [chatHistory, setChatHistory] = useState<
    Array<{ role: 'user' | 'assistant'; text: string; model?: string }>
  >([
    {
      role: 'assistant',
      text: 'Welcome to the **Gemini AI CAM Strategist**. Choose **Free Tier (`gemini-2.5-flash`)** or sign in with your **Paid Pro Subscription (`gemini-2.5-pro`)** key on the left, then generate a complete 3D machining & clamping strategy or ask any shop-floor tooling question!',
    },
  ]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [attachedFile, setAttachedFile] = useState<{
    name: string;
    dataUrl: string;
    mimeType: string;
  } | null>(null);

  const attachRef = useRef<HTMLInputElement | null>(null);

  const handleGenerateStrategy = async () => {
    setLoadingStrategy(true);
    try {
      const res = await fetch('/api/ai/strategize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'strategy',
          tier: aiSession.tier,
          apiKey: aiSession.apiKey,
          preferredModel: aiSession.preferredModel,
          partNumber,
          materialId,
          machine,
          stock,
          clampingZones,
          tools,
          areas,
          economics,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setStrategy(data as AiStrategyResponse);
      } else {
        alert(data.error || 'AI Strategy synthesis failed');
      }
    } finally {
      setLoadingStrategy(false);
    }
  };

  const handleSendChat = async () => {
    if (!chatInput.trim() && !attachedFile) return;
    const msg = chatInput.trim() || 'Analyze the attached component/tool drawing and recommend machining strategy.';
    setChatHistory((prev) => [
      ...prev,
      {
        role: 'user',
        text: attachedFile ? `[Attached: ${attachedFile.name}] ${msg}` : msg,
      },
    ]);
    setChatInput('');
    setLoadingChat(true);
    try {
      const res = await fetch('/api/ai/strategize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'chat',
          tier: aiSession.tier,
          apiKey: aiSession.apiKey,
          preferredModel: aiSession.preferredModel,
          partNumber,
          materialId,
          machine,
          stock,
          clampingZones,
          tools,
          areas,
          economics,
          userMessage: msg,
          attachmentDataUrl: attachedFile?.dataUrl,
          attachmentMimeType: attachedFile?.mimeType,
        }),
      });
      const data = await res.json();
      setChatHistory((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: data.reply || data.error || 'No response.',
          model: data.modelUsed,
        },
      ]);
      setAttachedFile(null);
    } finally {
      setLoadingChat(false);
    }
  };

  const handleAttach = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const f = files[0];
    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve) => {
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(f);
    });
    setAttachedFile({
      name: f.name,
      dataUrl,
      mimeType: f.type || 'image/png',
    });
  };

  const switchTier = (tier: AiTierMode) => {
    onUpdateAiSession({
      ...aiSession,
      tier,
      preferredModel: tier === 'pro_subscription' ? 'gemini-2.5-pro' : 'gemini-2.5-flash',
    });
  };

  return (
    <div className="flex h-full w-full flex-col lg:flex-row gap-3 p-3 overflow-hidden bg-slate-950">
      {/* Left Column: Gemini Free Tier / Paid Subscription Login & Account Card */}
      <div className="flex w-full lg:w-[370px] shrink-0 flex-col gap-3 overflow-y-auto">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-bold text-white">
              <Sparkles className="h-4 w-4 text-violet-400" />
              Gemini AI Tier & User Sign-In
            </span>
            <span
              className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                aiSession.apiKey
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {aiSession.apiKey ? 'LIVE GEMINI' : 'OFFLINE CO-PILOT'}
            </span>
          </div>

          {/* Free Tier vs Paid Pro Subscription Selector */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => switchTier('free_tier')}
              className={`rounded-xl border p-2.5 text-left transition ${
                aiSession.tier === 'free_tier'
                  ? 'border-cyan-400 bg-cyan-500/15'
                  : 'border-slate-800 bg-slate-950/60 hover:bg-slate-900'
              }`}
            >
              <div className="text-xs font-bold text-cyan-300">Gemini Free Tier</div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                $0 Google AI Studio · Gemini 2.5 Flash (15 RPM) + Built-in Co-Pilot
              </div>
            </button>

            <button
              onClick={() => switchTier('pro_subscription')}
              className={`rounded-xl border p-2.5 text-left transition ${
                aiSession.tier === 'pro_subscription'
                  ? 'border-violet-400 bg-violet-500/15'
                  : 'border-slate-800 bg-slate-950/60 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center gap-1 text-xs font-bold text-violet-300">
                <Crown className="h-3.5 w-3.5 text-amber-400" /> Paid / Pro Tier
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Pay-as-you-go / Pro · Gemini 2.5 Pro Deep CAM Reasoning
              </div>
            </button>
          </div>

          {/* Account Profile & API Key Login */}
          <div className="space-y-2 text-xs">
            <label className="block text-slate-400">
              Engineer Name / Account Label
              <div className="mt-1 flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5">
                <UserCheck className="h-3.5 w-3.5 text-cyan-400" />
                <input
                  value={aiSession.userName}
                  onChange={(e) =>
                    onUpdateAiSession({ ...aiSession, userName: e.target.value })
                  }
                  placeholder="e.g. CAM Engineer (Free / Pro)"
                  className="w-full bg-transparent text-xs text-slate-100 focus:outline-none"
                />
              </div>
            </label>

            <label className="block text-slate-400">
              Gemini API Key ({aiSession.tier === 'free_tier' ? 'Free AI Studio Key' : 'Paid Billing Key'})
              <div className="mt-1 flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5">
                <KeyRound className="h-3.5 w-3.5 text-violet-400" />
                <input
                  type="password"
                  value={aiSession.apiKey}
                  onChange={(e) =>
                    onUpdateAiSession({
                      ...aiSession,
                      apiKey: e.target.value,
                      connected: Boolean(e.target.value.trim()),
                    })
                  }
                  placeholder="Paste AIza... key (saved in browser only)"
                  className="w-full bg-transparent font-mono text-xs text-slate-100 focus:outline-none"
                />
              </div>
            </label>

            <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
              <span>Model: {aiSession.preferredModel}</span>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
              >
                Get Free Key ($0) <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
          </div>

          <button
            onClick={() => void handleGenerateStrategy()}
            disabled={loadingStrategy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-500 via-cyan-500 to-emerald-500 py-2 text-xs font-bold text-slate-950 shadow-lg hover:brightness-110 disabled:opacity-60 transition"
          >
            {loadingStrategy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>Generate AI Machining Paths & Strategy</span>
          </button>
        </div>

        {/* Strategy Synthesis Output Card */}
        {strategy && (
          <div className="rounded-xl border border-violet-500/40 bg-violet-500/10 p-3.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-violet-200">{strategy.modelUsed}</span>
              {strategy.cycleUpgrades.length > 0 && (
                <button
                  onClick={() => onApplyAiCycleUpgrades(strategy.cycleUpgrades)}
                  className="flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-slate-950 hover:bg-emerald-400"
                >
                  <Check className="h-3.5 w-3.5" /> Apply {strategy.cycleUpgrades.length} Paths
                </button>
              )}
            </div>

            <p className="text-slate-200 leading-relaxed">{strategy.executiveSummary}</p>

            <div className="rounded-lg bg-slate-950/80 p-2.5 border border-slate-800">
              <div className="text-[10px] font-bold uppercase text-amber-300">
                Clamping & Fixture Guidance
              </div>
              <p className="mt-0.5 text-[11px] text-slate-300">{strategy.clampingStrategy}</p>
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-bold uppercase text-cyan-300">
                Controller & Toolpath Directives
              </div>
              {strategy.controllerRecommendations.map((rec, i) => (
                <div key={i} className="text-[11px] text-slate-300">
                  • {rec}
                </div>
              ))}
            </div>

            {strategy.cycleUpgrades.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] font-bold uppercase text-emerald-300">
                  Proposed Cycle & Parameter Upgrades
                </div>
                {strategy.cycleUpgrades.map((u, idx) => (
                  <div
                    key={idx}
                    className="rounded border border-slate-800 bg-slate-950/90 p-2 text-[10px]"
                  >
                    <div className="font-semibold text-white">{u.areaName}</div>
                    <div className="font-mono text-cyan-300">
                      → {getCycleDisplayName(u.suggestedCycle)} | Vc {u.vc} · fz {u.fz} · ae {u.ae} · ap {u.ap}
                    </div>
                    <div className="text-slate-400">{u.reason}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="text-[11px] font-semibold text-emerald-300">
              {strategy.estimatedSavingsNote}
            </div>
          </div>
        )}
      </div>

      {/* Right Column: Interactive Multimodal AI CAM Engineer Chat */}
      <div className="flex flex-1 flex-col rounded-xl border border-slate-800 bg-slate-900/70 overflow-hidden min-h-0">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-cyan-400" />
            <span className="text-xs font-bold text-white">
              Interactive AI CAM & Tooling Applications Engineer
            </span>
          </div>
          <span className="font-mono text-[10px] text-slate-400">
            Supports 2D Drawing / PDF Attachments
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {chatHistory.map((m, idx) => (
            <div
              key={idx}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-3.5 py-2.5 whitespace-pre-wrap leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-cyan-500 text-slate-950 font-medium'
                    : 'border border-slate-800 bg-slate-950 text-slate-200'
                }`}
              >
                {m.model && (
                  <div className="mb-1 font-mono text-[9px] text-violet-400">
                    {m.model}
                  </div>
                )}
                {m.text}
              </div>
            </div>
          ))}
          {loadingChat && (
            <div className="flex items-center gap-2 text-xs text-cyan-300">
              <Loader2 className="h-4 w-4 animate-spin" /> Gemini is analyzing setup physics...
            </div>
          )}
        </div>

        {attachedFile && (
          <div className="flex items-center justify-between border-t border-slate-800 bg-slate-950 px-4 py-1.5 text-[11px] text-cyan-300">
            <span>Attached: {attachedFile.name}</span>
            <button
              onClick={() => setAttachedFile(null)}
              className="text-rose-400 hover:underline"
            >
              Remove
            </button>
          </div>
        )}

        <div className="flex items-center gap-2 border-t border-slate-800 bg-slate-900 p-3">
          <input
            ref={attachRef}
            type="file"
            accept="image/*,.pdf"
            className="hidden"
            onChange={(e) => void handleAttach(e.target.files)}
          />
          <button
            onClick={() => attachRef.current?.click()}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-300 hover:text-cyan-300"
            title="Attach Part Drawing or Tool Drawing (PNG/JPG/PDF)"
          >
            <Paperclip className="h-4 w-4" />
          </button>
          <input
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendChat();
              }
            }}
            placeholder="Ask about cutting speeds, clamping thin walls, Siemens CYCLE832, or attach a drawing..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
          />
          <button
            onClick={() => void handleSendChat()}
            disabled={loadingChat}
            className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" /> Ask AI
          </button>
        </div>
      </div>
    </div>
  );
}
