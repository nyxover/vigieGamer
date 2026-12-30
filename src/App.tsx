import { useEffect, useState } from "react";
import { Menu } from "lucide-react";
import Sidebar from "./components/Sidebar";
import CopilotView from "./components/CopilotView";
import LiveVoiceCoachView from "./components/LiveVoiceCoachView";
import QuestAssistantView from "./components/QuestAssistantView";
import ChecklistView from "./components/ChecklistView";
import NotesView from "./components/NotesView";
import type {
  ActiveView,
  AttachedImage,
  ChatMessage,
  ChatSession,
  ChecklistCategory,
  ChecklistItem,
  CopilotMode,
  GameNote,
  QuestTrackerEntry,
  SpoilerLevel,
} from "./types";
import {
  loadActiveGame,
  loadChecklist,
  loadNotes,
  loadQuests,
  loadSessions,
  saveActiveGame,
  saveChecklist,
  saveNotes,
  saveQuests,
  saveSessions,
} from "./utils/storage";

function createId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

const VIEW_TABS: Array<{ id: ActiveView; label: string }> = [
  { id: "copilot", label: "Copilote" },
  { id: "voice", label: "Vocal" },
  { id: "quests", label: "Quêtes" },
  { id: "checklist", label: "Checklist" },
  { id: "notes", label: "Notes" },
];

export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>("copilot");
  const [activeGame, setActiveGame] = useState<string>(() => loadActiveGame());
  const [mode, setMode] = useState<CopilotMode>("boss");
  const [spoilerLevel, setSpoilerLevel] = useState<SpoilerLevel>("hints");
  const [webSearch, setWebSearch] = useState(true);

  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [checklist, setChecklist] = useState<ChecklistItem[]>(() =>
    loadChecklist()
  );
  const [notes, setNotes] = useState<GameNote[]>(() => loadNotes());
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [quests, setQuests] = useState<QuestTrackerEntry[]>(() => loadQuests());
  const [selectedQuestId, setSelectedQuestId] = useState<string | null>(null);

  useEffect(() => {
    saveActiveGame(activeGame);
  }, [activeGame]);

  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    saveChecklist(checklist);
  }, [checklist]);

  useEffect(() => {
    saveNotes(notes);
  }, [notes]);

  useEffect(() => {
    saveQuests(quests);
  }, [quests]);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? null;

  const handleNewSession = () => {
    setActiveSessionId(null);
    setActiveView("copilot");
  };

  const handleSelectSession = (id: string) => {
    const found = sessions.find((s) => s.id === id);
    if (!found) return;
    setActiveSessionId(id);
    setActiveGame(found.game);
    setMode(found.mode);
    setSpoilerLevel(found.spoilerLevel);
    setActiveView("copilot");
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeSessionId === id) {
      setActiveSessionId(null);
    }
  };

  const handleSendMessage = async (
    text: string,
    image: AttachedImage | null,
    overrideMode?: CopilotMode
  ) => {
    const effectiveMode = overrideMode ?? mode;
    if (overrideMode) {
      setMode(overrideMode);
    }

    const effectiveText =
      text.trim() ||
      "Analyse cette capture d'écran et donne-moi des conseils tactiques précis.";

    const userMsg: ChatMessage = {
      id: createId(),
      role: "user",
      content: effectiveText,
      timestamp: Date.now(),
      imagePreviewUrl: image?.previewUrl,
      mode: effectiveMode,
    };

    const existingSession = sessions.find((s) => s.id === activeSessionId);
    const historyForApi = (existingSession?.messages ?? [])
      .filter((m) => !m.error)
      .map((m) => ({ role: m.role, content: m.content }));

    const targetSessionId = existingSession?.id ?? createId();
    const sessionTitle =
      existingSession?.title ?? effectiveText.slice(0, 48).trim();

    if (existingSession) {
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                game: activeGame.trim(),
                mode: effectiveMode,
                spoilerLevel,
                messages: [...s.messages, userMsg],
                updatedAt: Date.now(),
              }
            : s
        )
      );
    } else {
      const created: ChatSession = {
        id: targetSessionId,
        title: sessionTitle || "Nouvelle session",
        game: activeGame.trim(),
        mode: effectiveMode,
        spoilerLevel,
        messages: [userMsg],
        updatedAt: Date.now(),
      };
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(targetSessionId);
    }

    setActiveView("copilot");
    setIsLoading(true);

    try {
      const response = await fetch("/api/copilot/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          game: activeGame.trim(),
          mode: effectiveMode,
          spoilerLevel,
          webSearch: webSearch || effectiveMode === "meta",
          history: historyForApi,
          message: effectiveText,
          image: image
            ? { data: image.data, mimeType: image.mimeType }
            : null,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || "Erreur serveur.");
      }

      const assistantMsg: ChatMessage = {
        id: createId(),
        role: "assistant",
        content: data.reply,
        timestamp: Date.now(),
        sources: Array.isArray(data.sources) ? data.sources : [],
        usedWebSearch: Boolean(data.usedWebSearch),
        mode: effectiveMode,
      };

      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                messages: [...s.messages, assistantMsg],
                updatedAt: Date.now(),
              }
            : s
        )
      );
    } catch (err) {
      const errMsg: ChatMessage = {
        id: createId(),
        role: "assistant",
        content:
          err instanceof Error
            ? err.message
            : "Impossible de contacter Vigie pour le moment.",
        timestamp: Date.now(),
        mode: effectiveMode,
        error: true,
      };
      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                messages: [...s.messages, errMsg],
                updatedAt: Date.now(),
              }
            : s
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddChecklistItems = (
    entries: Array<{ text: string; category: ChecklistCategory; game: string }>
  ) => {
    const now = Date.now();
    const created: ChecklistItem[] = entries.map((entry, idx) => ({
      id: `${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      game: entry.game,
      text: entry.text,
      category: entry.category,
      done: false,
      createdAt: now + idx,
    }));
    setChecklist((prev) => [...created, ...prev]);
  };

  const handleToggleChecklistItem = (id: string) => {
    setChecklist((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item
      )
    );
  };

  const handleDeleteChecklistItem = (id: string) => {
    setChecklist((prev) => prev.filter((item) => item.id !== id));
  };

  const handleCreateNote = (title?: string, content?: string) => {
    const newNote: GameNote = {
      id: createId(),
      game: activeGame.trim() || "Général",
      title: title || "Nouvelle note",
      content: content || "",
      updatedAt: Date.now(),
    };
    setNotes((prev) => [newNote, ...prev]);
    setSelectedNoteId(newNote.id);
    setActiveView("notes");
  };

  const handleUpdateNote = (
    id: string,
    patch: { title?: string; content?: string }
  ) => {
    setNotes((prev) =>
      prev.map((n) =>
        n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n
      )
    );
  };

  const handleDeleteNote = (id: string) => {
    setNotes((prev) => prev.filter((n) => n.id !== id));
    if (selectedNoteId === id) {
      setSelectedNoteId(null);
    }
  };

  const handleCreateQuest = (title?: string, situation?: string) => {
    const entry: QuestTrackerEntry = {
      id: createId(),
      game: activeGame.trim() || "Général",
      title: title || "Nouvelle quête",
      situation: situation || "",
      status: "en_cours",
      unlockedHintLevel: 1,
      lastAnalysis: null,
      updatedAt: Date.now(),
    };
    setQuests((prev) => [entry, ...prev]);
    setSelectedQuestId(entry.id);
    setActiveView("quests");
  };

  const handleUpdateQuest = (
    id: string,
    patch: Partial<
      Pick<
        QuestTrackerEntry,
        "title" | "situation" | "status" | "unlockedHintLevel" | "lastAnalysis"
      >
    >
  ) => {
    setQuests((prev) =>
      prev.map((q) =>
        q.id === id ? { ...q, ...patch, updatedAt: Date.now() } : q
      )
    );
  };

  const handleDeleteQuest = (id: string) => {
    setQuests((prev) => prev.filter((q) => q.id !== id));
    if (selectedQuestId === id) {
      setSelectedQuestId(null);
    }
  };

  const handleAskInCopilot = (prompt: string) => {
    setMode("quest");
    setActiveView("copilot");
    void handleSendMessage(prompt, null, "quest");
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0B0D11] text-[#F1F5F9]">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeGame={activeGame}
        onChangeGame={setActiveGame}
        mode={mode}
        onChangeMode={setMode}
        spoilerLevel={spoilerLevel}
        onChangeSpoilerLevel={setSpoilerLevel}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onNewSession={handleNewSession}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
      />

      <div className="flex flex-1 flex-col min-w-0 h-full">
        {/* Top Header Bar */}
        <header className="flex h-14 items-center justify-between gap-4 border-b border-white/[0.07] bg-[#0B0D11] px-4 sm:px-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 rounded-md text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] transition-colors shrink-0 cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-bold text-[#F8FAFC] lg:hidden whitespace-nowrap shrink-0">
                Vigie
              </span>
              <span className="text-[#64748B] lg:hidden">/</span>
              <span className="font-medium text-[#E2E8F0] truncate">
                {activeGame.trim() || "Tous les jeux"}
              </span>
            </div>
          </div>

          <nav
            aria-label="Vues de l'espace de travail"
            className="flex items-center gap-1 rounded-lg bg-[#12161D] p-1 border border-white/[0.07] shrink-0 overflow-x-auto max-w-[65vw] sm:max-w-none"
          >
            {VIEW_TABS.map((tab) => {
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveView(tab.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-[#242C3B] text-[#F8FAFC]"
                      : "text-[#94A3B8] hover:text-[#E2E8F0]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeView === "copilot" && (
            <CopilotView
              activeGame={activeGame}
              mode={mode}
              spoilerLevel={spoilerLevel}
              webSearch={webSearch}
              onToggleWebSearch={() => setWebSearch((prev) => !prev)}
              messages={activeSession?.messages ?? []}
              isLoading={isLoading}
              onSendMessage={handleSendMessage}
              onSaveToNotes={(title, content) => handleCreateNote(title, content)}
            />
          )}

          {activeView === "voice" && (
            <LiveVoiceCoachView
              activeGame={activeGame}
              mode={mode}
              spoilerLevel={spoilerLevel}
              checklistItems={checklist}
              onSaveToNotes={(title, content) => handleCreateNote(title, content)}
            />
          )}

          {activeView === "quests" && (
            <QuestAssistantView
              activeGame={activeGame}
              spoilerLevel={spoilerLevel}
              checklistItems={checklist}
              quests={quests}
              selectedQuestId={selectedQuestId}
              onSelectQuest={setSelectedQuestId}
              onCreateQuest={handleCreateQuest}
              onUpdateQuest={handleUpdateQuest}
              onDeleteQuest={handleDeleteQuest}
              onAddChecklistSteps={handleAddChecklistItems}
              onSaveToNotes={(title, content) => handleCreateNote(title, content)}
              onAskInCopilot={handleAskInCopilot}
            />
          )}

          {activeView === "checklist" && (
            <ChecklistView
              activeGame={activeGame}
              items={checklist}
              onAddItems={handleAddChecklistItems}
              onToggleItem={handleToggleChecklistItem}
              onDeleteItem={handleDeleteChecklistItem}
            />
          )}

          {activeView === "notes" && (
            <NotesView
              activeGame={activeGame}
              notes={notes}
              selectedNoteId={selectedNoteId}
              onSelectNote={setSelectedNoteId}
              onCreateNote={handleCreateNote}
              onUpdateNote={handleUpdateNote}
              onDeleteNote={handleDeleteNote}
            />
          )}
        </main>
      </div>
    </div>
  );
}
