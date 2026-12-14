import { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles } from 'lucide-react';
import { StillPointLogo } from '@/components/ui/StillPointLogo';
import { useAuth } from '@/lib/hooks/use-auth';
import { ChatMessage, sendChatbotMessage } from '@/lib/chatbot-service';

const CITIZEN_SUGGESTIONS = [
  'How do I report a defect?',
  'Why do I need to sign up first?',
  'How does BBMP zone routing work?',
  'How do I track my report?',
];

const OFFICIAL_SUGGESTIONS = [
  'How do I upload an After repair photo?',
  'How do I get Google Maps directions?',
  'How does AI Repair Audit work?',
  'How do I export a ward CSV report?',
];

function formatInline(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-[#26302A]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-[#EDE9E0] text-[#26302A] font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedBotMessage({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);

  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) return <div key={idx} className="h-1" />;

        // Headings: ### Title or ## Title
        const headingMatch = line.match(/^#{1,3}\s+(.+)$/);
        if (headingMatch) {
          return (
            <div
              key={idx}
              className="font-heading font-bold text-[#26302A] text-xs pt-1 first:pt-0"
            >
              {formatInline(headingMatch[1])}
            </div>
          );
        }

        // Numbered list: 1. Item
        const numMatch = line.match(/^(\d+)\.\s+(.+)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="w-4 h-4 rounded-full bg-[#EDE9E0] text-[#26302A] font-mono text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                {numMatch[1]}
              </span>
              <span className="flex-1 leading-relaxed">{formatInline(numMatch[2])}</span>
            </div>
          );
        }

        // Bullet list: - Item or * Item
        const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="w-1.5 h-1.5 rounded-full bg-[#C58A66] shrink-0 mt-1.5" />
              <span className="flex-1 leading-relaxed">{formatInline(bulletMatch[1])}</span>
            </div>
          );
        }

        return (
          <p key={idx} className="leading-relaxed">
            {formatInline(line)}
          </p>
        );
      })}
    </div>
  );
}

export function StillPointChatbot() {
  const { profile } = useAuth();
  const role = profile?.role === 'official' ? 'official' : 'user';

  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text:
        role === 'official'
          ? 'Hello! I am the STILL POINT Official Ops Guide. Ask me about inspecting ward tickets, Google Maps directions, uploading After repair photos, AI Repair Audits, or exporting CSV reports.'
          : 'Hello! I am the STILL POINT Guide. Ask me how to sign up, report a defect in 3 steps, use the Live Map, or track repairs across Bengaluru’s 8 BBMP zones.',
      timestamp: new Date().toISOString(),
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen]);

  const handleSend = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!textOverride) setInput('');
    setSending(true);

    try {
      const reply = await sendChatbotMessage(trimmed, nextHistory, role);
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          text: reply,
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const suggestions = role === 'official' ? OFFICIAL_SUGGESTIONS : CITIZEN_SUGGESTIONS;

  return (
    <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 flex flex-col items-end">
      {/* Chat Drawer */}
      {isOpen && (
        <div className="mb-3 w-[calc(100vw-2rem)] sm:w-96 max-h-[75vh] bg-[#F6F4EF] border border-[#D5CFBE] rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          {/* Header with STILL POINT Logo + Barriecito Font */}
          <div className="px-4 py-3.5 bg-[#26302A] text-[#F6F4EF] flex items-center justify-between border-b border-[#3D4B41]">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-9 rounded-xl bg-[#34423A] border border-[#4D5E52] flex items-center justify-center shrink-0 px-1.5">
                <StillPointLogo
                  variant="mark"
                  inverted
                  size={14}
                  imageClassName="w-7 h-auto"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-brand text-base tracking-wide text-[#F6F4EF] leading-none">
                    STILL POINT
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#C58A66]/25 text-[#F2E4DC]">
                    {role === 'official' ? 'Official Guide' : 'Citizen Guide'}
                  </span>
                </div>
                <p className="text-[10px] text-[#A3AD9C] truncate mt-0.5">
                  Platform-only assistant · BBMP PIAMS
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1.5 rounded-lg text-[#A3AD9C] hover:text-white hover:bg-[#34423A] transition-colors"
              aria-label="Close STILL POINT Assistant"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[260px]">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    msg.sender === 'user'
                      ? 'bg-[#26302A] text-[#F6F4EF] rounded-br-sm whitespace-pre-wrap'
                      : 'bg-white border border-[#E4E0D6] text-[#26302A] rounded-bl-sm shadow-sm'
                  }`}
                >
                  {msg.sender === 'bot' ? <FormattedBotMessage text={msg.text} /> : msg.text}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex justify-start">
                <div className="bg-white border border-[#E4E0D6] rounded-2xl rounded-bl-sm px-3.5 py-2 text-xs text-[#5E6F63] inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#C58A66] animate-pulse" />
                  <span>Thinking...</span>
                </div>
              </div>
            )}
          </div>

          {/* Quick Prompt Chips */}
          <div className="px-3 pt-2 pb-3 border-t border-[#E4E0D6] bg-[#EDE9E0]/60 flex gap-1.5 overflow-x-auto">
            {suggestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleSend(q)}
                className="shrink-0 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-white border border-[#D5CFBE] text-[#26302A] hover:border-[#C58A66] transition-colors"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-3 bg-white border-t border-[#E4E0D6] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about STILL POINT..."
              className="flex-1 text-xs px-3 py-2 rounded-xl bg-[#F6F4EF] border border-[#E4E0D6] text-[#26302A] focus:outline-none focus:ring-2 focus:ring-[#C58A66]/40"
            />
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="p-2 rounded-xl bg-[#C58A66] text-white hover:bg-[#B57955] disabled:opacity-50 transition-colors"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Floating STILL POINT Logo Launcher */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Open STILL POINT Assistant"
        title="STILL POINT Guide"
        className="group relative w-14 h-14 rounded-full bg-white border-2 border-[#C58A66] shadow-[0_8px_24px_rgba(38,48,42,0.18)] hover:scale-105 active:scale-95 transition-all flex items-center justify-center p-1"
      >
        <StillPointLogo variant="mark" size={26} imageClassName="w-12 h-auto" />
        <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[#C58A66] border-2 border-white" />
      </button>
    </div>
  );
}
