import { useEffect, useRef, useState } from "react";
import type { ClipboardEvent, FormEvent } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  Camera,
  Check,
  ChevronRight,
  Compass,
  Eye,
  ImagePlus,
  Loader2,
  Lock,
  MessageSquare,
  Monitor,
  MonitorOff,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type {
  AttachedImage,
  ChecklistCategory,
  ChecklistItem,
  QuestAnalysis,
  QuestTrackerEntry,
  SpoilerLevel,
} from "../types";
import { getCategoryLabel } from "../data/presets";

interface QuestAssistantViewProps {
  activeGame: string;
  spoilerLevel: SpoilerLevel;
  checklistItems: ChecklistItem[];
  quests: QuestTrackerEntry[];
  selectedQuestId: string | null;
  onSelectQuest: (id: string | null) => void;
  onCreateQuest: (title?: string, situation?: string) => void;
  onUpdateQuest: (
    id: string,
    patch: Partial<
      Pick<
        QuestTrackerEntry,
        "title" | "situation" | "status" | "unlockedHintLevel" | "lastAnalysis"
      >
    >
  ) => void;
  onDeleteQuest: (id: string) => void;
  onAddChecklistSteps: (
    entries: Array<{ text: string; category: ChecklistCategory; game: string }>
  ) => void;
  onSaveToNotes: (title: string, content: string) => void;
  onAskInCopilot: (prompt: string) => void;
}

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

const STATUS_LABELS: Record<QuestTrackerEntry["status"], string> = {
  en_cours: "En cours",
  bloquee: "Bloquée",
  terminee: "Terminée",
};

function fileToAttachedImage(file: File): Promise<AttachedImage> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_MIME.has(file.type)) {
      reject(new Error("Utilise une image PNG, JPEG, WebP ou GIF."));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error("Image trop lourde (maximum 6 Mo)."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      if (commaIdx === -1) {
        reject(new Error("Impossible de lire l'image."));
        return;
      }
      resolve({
        data: result.slice(commaIdx + 1),
        mimeType: file.type,
        previewUrl: result,
        name: file.name || "capture-quete.png",
      });
    };
    reader.onerror = () => reject(new Error("Erreur de lecture de l'image."));
    reader.readAsDataURL(file);
  });
}

function formatTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

function buildNoteMarkdown(
  quest: QuestTrackerEntry,
  analysis: QuestAnalysis
): string {
  const lines = [
    `## ${quest.title || "Quête"}`,
    "",
    `**Situation :** ${analysis.situationSummary}`,
    "",
    `**Progression :** ${analysis.progressAssessment}`,
  ];
  if (analysis.detectedBlocker) {
    lines.push("", `**Point de blocage :** ${analysis.detectedBlocker}`);
  }
  if (analysis.strategicAdvice.length > 0) {
    lines.push(
      "",
      "### Conseils stratégiques",
      ...analysis.strategicAdvice.map((tip) => `- ${tip}`)
    );
  }
  const unlockedHints = analysis.hints.filter(
    (h) => h.level <= quest.unlockedHintLevel
  );
  if (unlockedHints.length > 0) {
    lines.push(
      "",
      "### Indices débloqués",
      ...unlockedHints.map((h) => `- **${h.label} :** ${h.content}`)
    );
  }
  return lines.join("\n");
}

export default function QuestAssistantView({
  activeGame,
  spoilerLevel,
  checklistItems,
  quests,
  selectedQuestId,
  onSelectQuest,
  onCreateQuest,
  onUpdateQuest,
  onDeleteQuest,
  onAddChecklistSteps,
  onSaveToNotes,
  onAskInCopilot,
}: QuestAssistantViewProps) {
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [screenActive, setScreenActive] = useState(false);
  const [addedStepsKeys, setAddedStepsKeys] = useState<Set<string>>(new Set());
  const [savedNotice, setSavedNotice] = useState(false);
  const [newQuestTitle, setNewQuestTitle] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const normalizedGame = activeGame.trim().toLowerCase();

  const scopedQuests = normalizedGame
    ? quests.filter((q) => q.game.trim().toLowerCase() === normalizedGame)
    : quests;

  const activeQuest =
    quests.find((q) => q.id === selectedQuestId) ?? scopedQuests[0] ?? null;

  const scopedChecklist = normalizedGame
    ? checklistItems.filter(
        (item) => item.game.trim().toLowerCase() === normalizedGame
      )
    : checklistItems;

  const completedSteps = scopedChecklist
    .filter((item) => item.done)
    .map((item) => item.text);
  const pendingSteps = scopedChecklist
    .filter((item) => !item.done)
    .map((item) => item.text);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const stopScreenShare = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScreenActive(false);
  };

  const startScreenShare = async () => {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorMsg(
        "La capture d'écran en direct n'est pas disponible dans ce navigateur. Utilise le bouton Capture ou Ctrl+V."
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const [track] = stream.getVideoTracks();
      if (track) {
        track.addEventListener("ended", () => {
          stopScreenShare();
        });
      }
      setScreenActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      let inIframe = false;
      try {
        inIframe = window.self !== window.top;
      } catch {
        inIframe = true;
      }
      if (inIframe || msg.includes("permissions policy") || msg.includes("disallowed")) {
        setErrorMsg(
          "La fenêtre d'aperçu bloque le partage d'écran. Ouvre Vigie dans un nouvel onglet du navigateur pour l'activer (sinon utilise Importer capture ou Ctrl+V)."
        );
      } else {
        setErrorMsg(
          "Partage d'écran annulé ou refusé. Vérifie l'autorisation d'enregistrement d'écran de ton navigateur."
        );
      }
    }
  };

  const grabFrameFromStream = (): AttachedImage | null => {
    const video = videoRef.current;
    if (!video || !screenActive || video.videoWidth === 0) return null;
    const maxWidth = 1280;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return null;
    return {
      data: dataUrl.slice(commaIdx + 1),
      mimeType: "image/jpeg",
      previewUrl: dataUrl,
      name: `ecran-${formatTime(Date.now()).replace(":", "h")}.jpg`,
    };
  };

  const handleImageFile = async (file: File) => {
    setErrorMsg(null);
    try {
      const processed = await fileToAttachedImage(file);
      setAttachedImage(processed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Image non reconnue.");
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleImageFile(file);
          return;
        }
      }
    }
  };

  const handleQuickCreate = (e: FormEvent) => {
    e.preventDefault();
    const title = newQuestTitle.trim();
    if (!title) return;
    onCreateQuest(title, "");
    setNewQuestTitle("");
  };

  const runAnalysis = async (captureFromLive = false) => {
    if (!activeQuest || isAnalyzing) return;
    setErrorMsg(null);

    let imageToSend = attachedImage;
    if (captureFromLive && screenActive) {
      const frame = grabFrameFromStream();
      if (frame) {
        imageToSend = frame;
        setAttachedImage(frame);
      }
    }

    if (
      !activeQuest.title.trim() &&
      !activeQuest.situation.trim() &&
      !imageToSend
    ) {
      setErrorMsg(
        "Décris ta quête/énigme ou ajoute une capture d'écran avant de lancer l'analyse."
      );
      return;
    }

    setIsAnalyzing(true);
    try {
      const response = await fetch("/api/copilot/quest-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          game: activeGame.trim() || activeQuest.game,
          questTitle: activeQuest.title.trim(),
          currentSituation: activeQuest.situation.trim(),
          completedSteps,
          pendingSteps,
          spoilerLevel,
          image: imageToSend
            ? { data: imageToSend.data, mimeType: imageToSend.mimeType }
            : null,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || "Impossible d'analyser la quête.");
      }

      const initialLevel: 1 | 2 | 3 = spoilerLevel === "full" ? 3 : 1;
      onUpdateQuest(activeQuest.id, {
        lastAnalysis: data.analysis as QuestAnalysis,
        unlockedHintLevel: initialLevel,
      });
      setAddedStepsKeys(new Set());
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Erreur lors de l'analyse en temps réel."
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAddSingleStep = (
    text: string,
    category: ChecklistCategory,
    key: string
  ) => {
    onAddChecklistSteps([
      {
        text,
        category,
        game: activeGame.trim() || activeQuest?.game || "Général",
      },
    ]);
    setAddedStepsKeys((prev) => new Set(prev).add(key));
  };

  const handleSaveAnalysis = () => {
    if (!activeQuest || !activeQuest.lastAnalysis) return;
    onSaveToNotes(
      `Quête — ${activeQuest.title || "Analyse"}`,
      buildNoteMarkdown(activeQuest, activeQuest.lastAnalysis)
    );
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const analysis = activeQuest?.lastAnalysis ?? null;

  return (
    <div className="h-full flex flex-col md:flex-row">
      {/* Hidden video element bound to live display capture */}
      <video ref={videoRef} muted playsInline className="hidden" />

      {/* Left Column: Tracked Quests */}
      <div className="w-full md:w-[290px] shrink-0 border-b md:border-b-0 md:border-r border-white/[0.07] bg-[#0E1117] flex flex-col max-h-[38%] md:max-h-full">
        <div className="p-4 border-b border-white/[0.07] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Quêtes suivies
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#64748B]">
              {scopedQuests.length}
            </span>
          </div>

          <form onSubmit={handleQuickCreate} className="flex gap-1.5">
            <input
              type="text"
              value={newQuestTitle}
              onChange={(e) => setNewQuestTitle(e.target.value)}
              placeholder="Nouvelle quête ou énigme…"
              className="min-w-0 flex-1 rounded-lg bg-[#161B24] border border-white/[0.08] px-2.5 py-1.5 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]/60"
            />
            <button
              type="submit"
              disabled={!newQuestTitle.trim()}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] disabled:bg-[#242B37] disabled:text-[#64748B] text-[#0B0D11] transition-colors shrink-0 cursor-pointer"
              aria-label="Ajouter la quête"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
          {scopedQuests.length === 0 ? (
            <p className="p-4 text-xs text-[#64748B] leading-relaxed">
              Ajoute une quête, un donjon ou une énigme pour suivre ta
              progression et obtenir des indices graduels.
            </p>
          ) : (
            scopedQuests.map((quest) => {
              const selected = activeQuest?.id === quest.id;
              return (
                <button
                  key={quest.id}
                  type="button"
                  onClick={() => {
                    onSelectQuest(quest.id);
                    setErrorMsg(null);
                  }}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#19202B] text-[#F8FAFC]"
                      : "text-[#CBD5E1] hover:bg-white/[0.03]"
                  }`}
                >
                  <p className="text-sm font-medium truncate">
                    {quest.title || "Quête sans titre"}
                  </p>
                  <p className="text-xs text-[#64748B] mt-1 truncate tabular-nums">
                    {STATUS_LABELS[quest.status]}
                    {quest.lastAnalysis
                      ? ` · Analysée ${formatTime(quest.lastAnalysis.analyzedAt)}`
                      : ""}
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Live progression sync summary */}
        <div className="p-4 border-t border-white/[0.07] bg-[#0B0D11]/60 shrink-0">
          <p className="text-xs font-medium text-[#CBD5E1]">
            Synchronisation checklist
          </p>
          <p className="text-xs text-[#64748B] mt-1 tabular-nums">
            <span className="font-mono text-[#FBBF24]">
              {completedSteps.length}
            </span>{" "}
            terminées ·{" "}
            <span className="font-mono text-[#E2E8F0]">
              {pendingSteps.length}
            </span>{" "}
            restantes envoyées à l'analyse
          </p>
        </div>
      </div>

      {/* Right Column: Live Quest Analyzer */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 bg-[#0B0D11]">
        <div className="mx-auto max-w-3xl space-y-6">
          {!activeQuest ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#12161D] p-8 text-center">
              <Compass className="h-8 w-8 text-[#F59E0B] mx-auto mb-3" />
              <h1 className="font-display text-xl font-bold text-[#F8FAFC]">
                Assistant de quête en temps réel
              </h1>
              <p className="mt-2 text-sm text-[#94A3B8] max-w-lg mx-auto leading-relaxed">
                Décris l'énigme ou partage une capture de ta partie : Vigie
                croise ta situation avec ta checklist pour te donner des
                conseils stratégiques et des indices progressifs sans spoil.
              </p>
              <button
                type="button"
                onClick={() =>
                  onCreateQuest(
                    activeGame.trim()
                      ? `Exploration — ${activeGame.trim()}`
                      : "Ma première quête",
                    ""
                  )
                }
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] px-4 py-2 text-sm font-semibold text-[#0B0D11] transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Suivre une quête</span>
              </button>
            </div>
          ) : (
            <>
              {/* Quest title + status bar */}
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-white/[0.07] pb-4">
                <div className="min-w-0 flex-1">
                  <input
                    type="text"
                    value={activeQuest.title}
                    onChange={(e) =>
                      onUpdateQuest(activeQuest.id, { title: e.target.value })
                    }
                    placeholder="Nom de la quête, du donjon ou de l'énigme"
                    className="w-full bg-transparent font-display text-2xl font-bold text-[#F8FAFC] placeholder-[#64748B] focus:outline-none"
                  />
                  <p className="text-xs text-[#94A3B8] mt-1">
                    {activeGame.trim() || activeQuest.game || "Tous les jeux"} ·{" "}
                    {STATUS_LABELS[activeQuest.status]}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    value={activeQuest.status}
                    onChange={(e) =>
                      onUpdateQuest(activeQuest.id, {
                        status: e.target.value as QuestTrackerEntry["status"],
                      })
                    }
                    aria-label="Statut de la quête"
                    className="rounded-lg bg-[#161B24] border border-white/[0.08] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] focus:outline-none focus:border-[#F59E0B]/60"
                  >
                    <option value="en_cours">En cours</option>
                    <option value="bloquee">Bloquée</option>
                    <option value="terminee">Terminée</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => onDeleteQuest(activeQuest.id)}
                    className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F87171] hover:bg-white/[0.05] transition-colors cursor-pointer"
                    aria-label="Supprimer la quête"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Input & Live Capture Panel */}
              <div className="rounded-xl border border-white/[0.08] bg-[#12161D] p-4 space-y-4">
                <div>
                  <label
                    htmlFor="vigie-quest-situation"
                    className="block text-xs font-medium text-[#94A3B8] mb-2"
                  >
                    Où en es-tu ? Décris ce que tu vois ou les indices trouvés
                  </label>
                  <textarea
                    id="vigie-quest-situation"
                    rows={3}
                    value={activeQuest.situation}
                    onChange={(e) =>
                      onUpdateQuest(activeQuest.id, {
                        situation: e.target.value,
                      })
                    }
                    onPaste={handlePaste}
                    placeholder="Ex. Je suis devant une porte avec 3 braseros éteints, une stèle parle de l'aube et de l'ombre. Colle aussi une capture avec Ctrl+V."
                    className="w-full resize-y rounded-lg bg-[#0B0D11] border border-white/[0.08] px-3 py-2.5 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]/60 leading-relaxed"
                  />
                </div>

                {/* Attached screenshot preview */}
                {attachedImage && (
                  <div className="flex items-center gap-3 rounded-lg bg-[#181E29] border border-white/[0.08] p-2.5 w-fit max-w-full">
                    <img
                      src={attachedImage.previewUrl}
                      alt="Capture de la situation de quête"
                      className="h-14 w-20 rounded object-cover border border-white/[0.08] shrink-0"
                    />
                    <div className="min-w-0 pr-1">
                      <p className="text-xs font-medium text-[#F1F5F9] truncate max-w-[220px]">
                        {attachedImage.name}
                      </p>
                      <p className="text-xs text-[#94A3B8]">
                        Incluse dans la prochaine analyse
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAttachedImage(null)}
                      className="p-1 text-[#94A3B8] hover:text-[#F8FAFC] cursor-pointer"
                      aria-label="Retirer l'image"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <p className="rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                    {errorMsg}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleImageFile(file);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#161B24] hover:bg-[#1E2532] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#94A3B8]" />
                      <span>Importer capture</span>
                    </button>

                    {!screenActive ? (
                      <button
                        type="button"
                        onClick={() => void startScreenShare()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#161B24] hover:bg-[#1E2532] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Monitor className="h-3.5 w-3.5 text-[#94A3B8]" />
                        <span>Partager écran</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={stopScreenShare}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-3 py-1.5 text-xs font-medium text-[#FBBF24] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <MonitorOff className="h-3.5 w-3.5" />
                        <span>Arrêter partage</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {screenActive && (
                      <button
                        type="button"
                        disabled={isAnalyzing}
                        onClick={() => void runAnalysis(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#F59E0B]/40 bg-[#1B222E] hover:bg-[#242D3D] px-3.5 py-2 text-xs font-semibold text-[#FBBF24] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>Analyser l'écran</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isAnalyzing}
                      onClick={() => void runAnalysis(false)}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] disabled:bg-[#242B37] disabled:text-[#64748B] px-4 py-2 text-xs font-semibold text-[#0B0D11] transition-colors whitespace-nowrap cursor-pointer disabled:cursor-not-allowed"
                    >
                      {isAnalyzing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Compass className="h-3.5 w-3.5" />
                      )}
                      <span>Analyser ma progression</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Analysis Output */}
              {analysis && (
                <div className="space-y-6 pb-8">
                  {/* Situation & Progress */}
                  <section className="rounded-xl border border-white/[0.08] bg-[#12161D] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                        Lecture de la progression
                      </h3>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={handleSaveAnalysis}
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          {savedNotice ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-[#FBBF24]" />
                              <span className="text-[#FBBF24]">Noté</span>
                            </>
                          ) : (
                            <>
                              <BookmarkPlus className="h-3.5 w-3.5" />
                              <span>Sauver</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onAskInCopilot(
                              `À propos de la quête "${activeQuest.title}" : ${analysis.situationSummary} Peux-tu approfondir la stratégie ?`
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>Approfondir</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm leading-relaxed">
                      <div>
                        <p className="text-xs text-[#94A3B8] mb-1">
                          Situation détectée
                        </p>
                        <p className="text-[#E2E8F0]">
                          {analysis.situationSummary}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[#94A3B8] mb-1">
                          Avancement
                        </p>
                        <p className="text-[#E2E8F0]">
                          {analysis.progressAssessment}
                        </p>
                      </div>
                    </div>

                    {analysis.detectedBlocker && (
                      <div className="flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/30 bg-[#F59E0B]/8 px-3.5 py-2.5 text-sm text-[#FDE68A]">
                        <AlertTriangle className="h-4 w-4 text-[#F59E0B] mt-0.5 shrink-0" />
                        <span>{analysis.detectedBlocker}</span>
                      </div>
                    )}
                  </section>

                  {/* Progressive Hint Ladder */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                        Indices progressifs
                      </h3>
                      <span className="text-xs text-[#94A3B8] tabular-nums">
                        {activeQuest.unlockedHintLevel}/3 dévoilés
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {analysis.hints.map((hint) => {
                        const unlocked =
                          hint.level <= activeQuest.unlockedHintLevel;
                        return (
                          <div
                            key={hint.level}
                            className={`rounded-xl border p-4 transition-colors ${
                              unlocked
                                ? "border-white/[0.1] bg-[#12161D]"
                                : "border-white/[0.06] bg-[#0F1218]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-xs font-medium text-[#FBBF24] tabular-nums">
                                {hint.level}. {hint.label}
                              </p>
                              {!unlocked && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateQuest(activeQuest.id, {
                                      unlockedHintLevel: hint.level,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-md border border-white/[0.12] bg-[#181E29] hover:bg-[#222A39] px-2.5 py-1 text-xs font-medium text-[#F8FAFC] transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5 text-[#F59E0B]" />
                                  <span>Dévoiler</span>
                                </button>
                              )}
                            </div>

                            {unlocked ? (
                              <p className="mt-2 text-sm text-[#E2E8F0] leading-relaxed">
                                {hint.content}
                              </p>
                            ) : (
                              <div className="mt-2 flex items-center gap-2 text-xs text-[#64748B]">
                                <Lock className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  Masqué pour éviter le spoil. Clique sur
                                  Dévoiler quand tu veux ce niveau d'aide.
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Strategic Advice */}
                  {analysis.strategicAdvice.length > 0 && (
                    <section className="rounded-xl border border-white/[0.08] bg-[#12161D] p-5 space-y-3">
                      <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                        Conseils stratégiques
                      </h3>
                      <ul className="space-y-2.5 text-sm text-[#E2E8F0]">
                        {analysis.strategicAdvice.map((tip, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <ChevronRight className="h-4 w-4 text-[#F59E0B] mt-0.5 shrink-0" />
                            <span className="leading-relaxed">{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* Suggested next checklist steps */}
                  {analysis.suggestedChecklistSteps.length > 0 && (
                    <section className="rounded-xl border border-white/[0.08] bg-[#12161D] p-5 space-y-3">
                      <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                        Prochaines étapes suggérées
                      </h3>
                      <div className="divide-y divide-white/[0.06]">
                        {analysis.suggestedChecklistSteps.map((step, idx) => {
                          const key = `${analysis.analyzedAt}-${idx}`;
                          const added = addedStepsKeys.has(key);
                          return (
                            <div
                              key={key}
                              className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                            >
                              <div className="min-w-0">
                                <p className="text-sm text-[#F1F5F9]">
                                  {step.text}
                                </p>
                                <p className="text-xs text-[#64748B]">
                                  {getCategoryLabel(step.category)}
                                </p>
                              </div>
                              <button
                                type="button"
                                disabled={added}
                                onClick={() =>
                                  handleAddSingleStep(
                                    step.text,
                                    step.category,
                                    key
                                  )
                                }
                                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  added
                                    ? "text-[#FBBF24] bg-[#F59E0B]/10"
                                    : "border border-white/[0.12] bg-[#181E29] hover:bg-[#222A39] text-[#F8FAFC] cursor-pointer"
                                }`}
                              >
                                {added ? (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Ajouté</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="h-3.5 w-3.5" />
                                    <span>Checklist</span>
                                  </>
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
