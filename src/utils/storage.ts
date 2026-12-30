import type {
  ChatSession,
  ChecklistItem,
  GameNote,
  QuestTrackerEntry,
} from "../types";

const SESSIONS_KEY = "vigie_sessions_v1";
const CHECKLIST_KEY = "vigie_checklist_v1";
const NOTES_KEY = "vigie_notes_v1";
const QUESTS_KEY = "vigie_quests_v1";
const ACTIVE_GAME_KEY = "vigie_active_game_v1";

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadSessions(): ChatSession[] {
  const data = safeParse<ChatSession[]>(localStorage.getItem(SESSIONS_KEY), []);
  return Array.isArray(data) ? data : [];
}

export function saveSessions(sessions: ChatSession[]): void {
  try {
    // Strip heavy base64 preview URLs before persisting to avoid quota overflow
    const compact = sessions.slice(0, 30).map((session) => ({
      ...session,
      messages: session.messages.map((msg) => ({
        ...msg,
        imagePreviewUrl: undefined,
      })),
    }));
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadChecklist(): ChecklistItem[] {
  const data = safeParse<ChecklistItem[]>(
    localStorage.getItem(CHECKLIST_KEY),
    []
  );
  return Array.isArray(data) ? data : [];
}

export function saveChecklist(items: ChecklistItem[]): void {
  try {
    localStorage.setItem(CHECKLIST_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadNotes(): GameNote[] {
  const data = safeParse<GameNote[]>(localStorage.getItem(NOTES_KEY), []);
  return Array.isArray(data) ? data : [];
}

export function saveNotes(notes: GameNote[]): void {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadQuests(): QuestTrackerEntry[] {
  const data = safeParse<QuestTrackerEntry[]>(
    localStorage.getItem(QUESTS_KEY),
    []
  );
  return Array.isArray(data) ? data : [];
}

export function saveQuests(quests: QuestTrackerEntry[]): void {
  try {
    localStorage.setItem(QUESTS_KEY, JSON.stringify(quests));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadActiveGame(): string {
  try {
    return localStorage.getItem(ACTIVE_GAME_KEY) || "";
  } catch {
    return "";
  }
}

export function saveActiveGame(game: string): void {
  try {
    localStorage.setItem(ACTIVE_GAME_KEY, game);
  } catch {
    // Ignore storage quota errors gracefully
  }
}
