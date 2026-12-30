export type CopilotMode = "boss" | "build" | "quest" | "coaching" | "meta";
export type SpoilerLevel = "none" | "hints" | "full";
export type ActiveView = "copilot" | "voice" | "quests" | "checklist" | "notes";
export type ChecklistCategory = "boss" | "quete" | "build" | "collectible";

export interface WebSource {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  imagePreviewUrl?: string;
  sources?: WebSource[];
  usedWebSearch?: boolean;
  mode?: CopilotMode;
  error?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  game: string;
  mode: CopilotMode;
  spoilerLevel: SpoilerLevel;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface ChecklistItem {
  id: string;
  game: string;
  text: string;
  category: ChecklistCategory;
  done: boolean;
  createdAt: number;
}

export interface GameNote {
  id: string;
  game: string;
  title: string;
  content: string;
  updatedAt: number;
}

export interface AttachedImage {
  data: string; // raw base64 without data: prefix
  mimeType: string;
  previewUrl: string;
  name: string;
}

export interface QuestHint {
  level: 1 | 2 | 3;
  label: string;
  content: string;
}

export interface QuestSuggestedStep {
  text: string;
  category: ChecklistCategory;
}

export interface QuestAnalysis {
  situationSummary: string;
  progressAssessment: string;
  detectedBlocker: string;
  strategicAdvice: string[];
  hints: QuestHint[];
  suggestedChecklistSteps: QuestSuggestedStep[];
  analyzedAt: number;
}

export interface QuestTrackerEntry {
  id: string;
  game: string;
  title: string;
  situation: string;
  status: "en_cours" | "bloquee" | "terminee";
  unlockedHintLevel: 1 | 2 | 3;
  lastAnalysis: QuestAnalysis | null;
  updatedAt: number;
}
