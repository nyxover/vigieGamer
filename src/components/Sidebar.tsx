import { useState } from "react";
import {
  Compass,
  Crosshair,
  Globe,
  Plus,
  Shield,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import type { ChatSession, CopilotMode, SpoilerLevel } from "../types";
import { COPILOT_MODES, POPULAR_GAMES, SPOILER_OPTIONS } from "../data/presets";

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeGame: string;
  onChangeGame: (game: string) => void;
  mode: CopilotMode;
  onChangeMode: (mode: CopilotMode) => void;
  spoilerLevel: SpoilerLevel;
  onChangeSpoilerLevel: (level: SpoilerLevel) => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onNewSession: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
}

const MODE_ICONS: Record<CopilotMode, typeof Swords> = {
  boss: Swords,
  build: Shield,
  quest: Compass,
  coaching: Crosshair,
  meta: Globe,
};

function formatShortDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "short",
    }).format(new Date(timestamp));
  } catch {
    return "";
  }
}

export default function Sidebar({
  isOpen,
  onClose,
  activeGame,
  onChangeGame,
  mode,
  onChangeMode,
  spoilerLevel,
  onChangeSpoilerLevel,
  sessions,
  activeSessionId,
  onNewSession,
  onSelectSession,
  onDeleteSession,
}: SidebarProps) {
  const [showSuggestions, setShowSuggestions] = useState(false);

  const filteredGames = POPULAR_GAMES.filter((g) =>
    activeGame.trim()
      ? g.toLowerCase().includes(activeGame.toLowerCase()) &&
        g.toLowerCase() !== activeGame.toLowerCase()
      : true
  ).slice(0, 6);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0F1218] border-r border-white/[0.07]">
      {/* Brand header */}
      <div className="flex h-14 items-center justify-between px-5 border-b border-white/[0.07] shrink-0">
        <button
          type="button"
          onClick={onNewSession}
          className="font-display text-lg font-bold tracking-tight text-[#F8FAFC] hover:text-[#FBBF24] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Vigie
        </button>
        <button
          type="button"
          onClick={onClose}
          className="lg:hidden p-1.5 text-[#94A3B8] hover:text-[#F8FAFC] rounded-md transition-colors cursor-pointer"
          aria-label="Fermer le panneau"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary New Session CTA */}
      <div className="px-4 pt-4 pb-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewSession();
            onClose();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] px-4 py-2 text-sm font-semibold text-[#0B0D11] transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Nouvelle session</span>
        </button>
      </div>

      {/* Scrollable Controls + History */}
      <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-6">
        {/* Game selector */}
        <section>
          <label
            htmlFor="vigie-game-input"
            className="block text-xs font-medium text-[#94A3B8] mb-2"
          >
            Jeu actif
          </label>
          <div className="relative">
            <input
              id="vigie-game-input"
              type="text"
              value={activeGame}
              onChange={(e) => onChangeGame(e.target.value)}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
              placeholder="Ex. Elden Ring, Valorant..."
              className="w-full rounded-lg bg-[#161B24] border border-white/[0.08] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]/70 transition-colors"
            />
            {activeGame && (
              <button
                type="button"
                onClick={() => onChangeGame("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#64748B] hover:text-[#E2E8F0] transition-colors cursor-pointer"
                aria-label="Effacer le jeu"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            {showSuggestions && filteredGames.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-lg bg-[#161B24] border border-white/[0.1] shadow-xl py-1 max-h-52 overflow-y-auto">
                {filteredGames.map((gameName) => (
                  <button
                    key={gameName}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onChangeGame(gameName);
                      setShowSuggestions(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-sm text-[#CBD5E1] hover:bg-white/[0.06] hover:text-[#F8FAFC] transition-colors truncate cursor-pointer"
                  >
                    {gameName}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Tactical Mode selector */}
        <section>
          <p className="text-xs font-medium text-[#94A3B8] mb-2">
            Mode tactique
          </p>
          <div className="space-y-1">
            {COPILOT_MODES.map((item) => {
              const Icon = MODE_ICONS[item.id] ?? Swords;
              const isActive = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeMode(item.id)}
                  className={`flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    isActive
                      ? "bg-[#1B222E] text-[#F8FAFC] border border-[#F59E0B]/40"
                      : "text-[#94A3B8] hover:bg-white/[0.04] hover:text-[#E2E8F0] border border-transparent"
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 mt-0.5 shrink-0 ${
                      isActive ? "text-[#F59E0B]" : "text-[#64748B]"
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium leading-tight truncate">
                      {item.label}
                    </span>
                    <span className="block text-xs text-[#64748B] mt-0.5 truncate">
                      {item.shortDesc}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Spoiler Level */}
        <section>
          <p className="text-xs font-medium text-[#94A3B8] mb-2">
            Niveau de spoil
          </p>
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#161B24] p-1 border border-white/[0.06]">
            {SPOILER_OPTIONS.map((opt) => {
              const active = spoilerLevel === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeSpoilerLevel(opt.id)}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? "bg-[#242C3B] text-[#F8FAFC]"
                      : "text-[#94A3B8] hover:text-[#E2E8F0]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Session history */}
        <section className="pt-2 border-t border-white/[0.07]">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-medium text-[#94A3B8]">
              Sessions récentes
            </p>
            <span className="text-xs font-mono tabular-nums text-[#64748B]">
              {sessions.length}
            </span>
          </div>

          {sessions.length === 0 ? (
            <p className="text-xs text-[#64748B] py-2">
              Tes échanges sauvegardés apparaîtront ici.
            </p>
          ) : (
            <div className="space-y-1">
              {sessions.map((session) => {
                const isSelected = session.id === activeSessionId;
                return (
                  <div
                    key={session.id}
                    className={`group flex items-center gap-1 rounded-lg px-2.5 py-2 transition-colors ${
                      isSelected
                        ? "bg-[#1B222E] text-[#F8FAFC]"
                        : "text-[#94A3B8] hover:bg-white/[0.04] hover:text-[#E2E8F0]"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectSession(session.id);
                        onClose();
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span className="block text-sm truncate">
                        {session.title}
                      </span>
                      <span className="block text-xs text-[#64748B] mt-0.5 truncate tabular-nums">
                        {session.game || "Multi-jeux"} ·{" "}
                        {formatShortDate(session.updatedAt)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSession(session.id)}
                      className="p-1 text-[#64748B] hover:text-[#F87171] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity shrink-0 cursor-pointer"
                      aria-label="Supprimer la session"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop static sidebar */}
      <aside className="hidden lg:block w-[272px] shrink-0 h-full">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-full shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
