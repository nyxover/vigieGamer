import { useEffect, useRef, useState } from "react";
import type { ClipboardEvent, DragEvent, FormEvent, KeyboardEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  BookmarkPlus,
  Check,
  Copy,
  ExternalLink,
  Globe,
  ImagePlus,
  Loader2,
  X,
} from "lucide-react";
import type {
  AttachedImage,
  ChatMessage,
  CopilotMode,
  SpoilerLevel,
} from "../types";
import { getModeLabel, getStarterPrompts } from "../data/presets";

interface CopilotViewProps {
  activeGame: string;
  mode: CopilotMode;
  spoilerLevel: SpoilerLevel;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  messages: ChatMessage[];
  isLoading: boolean;
  onSendMessage: (
    text: string,
    image: AttachedImage | null,
    overrideMode?: CopilotMode
  ) => void;
  onSaveToNotes: (title: string, content: string) => void;
}

const HERO_IMAGE_URL = "/src/assets/images/hero_gaming_desk_1798642469868.jpg";
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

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
        name: file.name || "capture.png",
      });
    };
    reader.onerror = () => reject(new Error("Erreur lors de la lecture."));
    reader.readAsDataURL(file);
  });
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export default function CopilotView({
  activeGame,
  mode,
  spoilerLevel,
  webSearch,
  onToggleWebSearch,
  messages,
  isLoading,
  onSendMessage,
  onSaveToNotes,
}: CopilotViewProps) {
  const [input, setInput] = useState("");
  const [attachedImage, setAttachedImage] = useState<AttachedImage | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedNoteId, setSavedNoteId] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);

  const starterPrompts = getStarterPrompts(activeGame);
  const effectiveWebSearch = webSearch || mode === "meta";

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isLoading]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const handleImageFile = async (file: File) => {
    setUploadError(null);
    try {
      const processed = await fileToAttachedImage(file);
      setAttachedImage(processed);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "Image non reconnue."
      );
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

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      void handleImageFile(file);
    } else if (file) {
      setUploadError("Dépose uniquement une image (PNG, JPEG, WebP ou GIF).");
    }
  };

  const submit = () => {
    if (isLoading) return;
    if (!input.trim() && !attachedImage) return;
    const textToSend = input.trim();
    const imageToSend = attachedImage;
    setInput("");
    setAttachedImage(null);
    setUploadError(null);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
    onSendMessage(textToSend, imageToSend);
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePinToNotes = (msg: ChatMessage) => {
    const titleBase =
      activeGame.trim() || getModeLabel(msg.mode ?? mode);
    const firstHeading = msg.content
      .split("\n")
      .map((line) => line.replace(/^#+\s*/, "").trim())
      .find((line) => line.length > 4);
    const title = firstHeading
      ? firstHeading.slice(0, 64)
      : `Conseil — ${titleBase}`;
    onSaveToNotes(title, msg.content);
    setSavedNoteId(msg.id);
    setTimeout(() => setSavedNoteId(null), 1800);
  };

  const spoilerText =
    spoilerLevel === "none"
      ? "Sans spoil"
      : spoilerLevel === "full"
      ? "Guide complet"
      : "Indices progressifs";

  return (
    <div
      className="flex h-full flex-col relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Drag overlay */}
      {isDragging && (
        <div className="pointer-events-none absolute inset-4 z-30 flex items-center justify-center rounded-xl border border-dashed border-[#F59E0B] bg-[#0B0D11]/90">
          <div className="text-center">
            <ImagePlus className="h-7 w-7 text-[#F59E0B] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#F8FAFC]">
              Dépose ta capture d'écran ici
            </p>
            <p className="text-xs text-[#94A3B8] mt-1">
              Build, inventaire, boss, carte ou stats
            </p>
          </div>
        </div>
      )}

      {/* Scrollable conversation or welcome canvas */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            <div className="space-y-8 pt-2">
              {/* Atmospheric Hero Banner */}
              <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#12161D] min-h-[240px] flex items-end">
                {!heroImgFailed && (
                  <img
                    src={HERO_IMAGE_URL}
                    alt="Poste de jeu minimaliste éclairé à la lumière chaude"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="absolute inset-0 h-full w-full object-cover object-center"
                  />
                )}
                <div
                  className={`absolute inset-0 ${
                    heroImgFailed
                      ? "bg-gradient-to-br from-[#191F2B] via-[#12161D] to-[#0B0D11]"
                      : "bg-gradient-to-t from-[#0B0D11] via-[#0B0D11]/75 to-[#0B0D11]/25"
                  }`}
                />
                <div className="relative z-10 p-6 sm:p-8 max-w-xl">
                  <p className="text-xs text-[#FBBF24] font-medium mb-2">
                    {activeGame.trim() || "Tous les jeux"} · {getModeLabel(mode)} · {spoilerText}
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F8FAFC] leading-tight text-balance">
                    {activeGame.trim()
                      ? `Prêt à débloquer ta partie sur ${activeGame.trim()}.`
                      : "Ton copilote tactique pour chaque session."}
                  </h1>
                  <p className="mt-2.5 text-sm text-[#CBD5E1] leading-relaxed">
                    Pose une question, colle une capture d'écran avec Ctrl+V ou
                    choisis un objectif ci-dessous pour démarrer.
                  </p>
                </div>
              </div>

              {/* Starter Prompts */}
              <div>
                <p className="text-xs font-medium text-[#94A3B8] mb-3">
                  Suggestions rapides
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {starterPrompts.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => onSendMessage(item.prompt, null, item.mode)}
                      className="group flex flex-col items-start text-left rounded-xl border border-white/[0.08] bg-[#12161D] hover:bg-[#171C25] hover:border-[#F59E0B]/40 p-4 transition-colors cursor-pointer"
                    >
                      <span className="text-xs text-[#94A3B8] mb-1.5">
                        {getModeLabel(item.mode)}
                      </span>
                      <span className="text-sm font-semibold text-[#F8FAFC] group-hover:text-[#FBBF24] transition-colors">
                        {item.title}
                      </span>
                      <span className="mt-1.5 text-xs text-[#94A3B8] line-clamp-2 leading-relaxed">
                        {item.prompt}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-8 pb-4">
              {messages.map((msg) =>
                msg.role === "user" ? (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[85%] sm:max-w-[75%] rounded-xl bg-[#181E29] border border-white/[0.08] px-4 py-3 text-sm text-[#F1F5F9]">
                      {msg.imagePreviewUrl && (
                        <img
                          src={msg.imagePreviewUrl}
                          alt="Capture d'écran envoyée"
                          referrerPolicy="no-referrer"
                          className="mb-2.5 max-h-60 rounded-lg border border-white/[0.08] object-contain"
                        />
                      )}
                      {msg.content && (
                        <p className="whitespace-pre-wrap leading-relaxed">
                          {msg.content}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <article
                    key={msg.id}
                    className="border-b border-white/[0.07] pb-6 last:border-b-0"
                  >
                    <div className="flex items-center justify-between gap-4 mb-3">
                      <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                        <span className="font-semibold text-[#F8FAFC]">
                          Vigie
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getModeLabel(msg.mode ?? mode)}</span>
                        {msg.usedWebSearch && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#FBBF24]">
                              Recherche web
                            </span>
                          </>
                        )}
                      </div>

                      {!msg.error && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handlePinToNotes(msg)}
                            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
                            title="Enregistrer dans le carnet de notes"
                          >
                            {savedNoteId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#FBBF24]" />
                                <span className="text-[#FBBF24]">Noté</span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">
                                  Sauver
                                </span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.content)}
                            className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
                            title="Copier la réponse"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#FBBF24]" />
                                <span className="text-[#FBBF24]">Copié</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">
                                  Copier
                                </span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {msg.error ? (
                      <div className="rounded-lg border border-[#EF4444]/30 bg-[#EF4444]/10 px-4 py-3 text-sm text-[#FCA5A5]">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="vigie-prose">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {msg.content}
                        </ReactMarkdown>
                      </div>
                    )}

                    {/* Web citation sources */}
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-white/[0.06]">
                        <p className="text-xs text-[#94A3B8] mb-2">Sources</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                          {msg.sources.map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-[#CBD5E1] hover:text-[#FBBF24] underline decoration-white/20 hover:decoration-[#FBBF24] underline-offset-3 transition-colors"
                            >
                              <span className="truncate max-w-[220px]">
                                {src.title || getHostname(src.url)}
                              </span>
                              <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </article>
                )
              )}

              {isLoading && (
                <div className="flex items-center gap-2.5 text-sm text-[#94A3B8] py-2">
                  <Loader2 className="h-4 w-4 animate-spin text-[#F59E0B]" />
                  <span>
                    {effectiveWebSearch
                      ? "Vigie vérifie la méta et rédige ta stratégie…"
                      : "Vigie analyse ta situation…"}
                  </span>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>
          )}
        </div>
      </div>

      {/* Bottom Composer */}
      <div className="border-t border-white/[0.07] bg-[#0B0D11]/95 px-4 sm:px-8 py-4 shrink-0">
        <form
          onSubmit={handleFormSubmit}
          className="mx-auto max-w-3xl rounded-xl bg-[#12161D] border border-white/[0.1] focus-within:border-[#F59E0B]/60 transition-colors p-2.5"
        >
          {/* Upload error */}
          {uploadError && (
            <div className="mb-2 flex items-center justify-between rounded-lg bg-[#EF4444]/10 border border-[#EF4444]/30 px-3 py-1.5 text-xs text-[#FCA5A5]">
              <span>{uploadError}</span>
              <button
                type="button"
                onClick={() => setUploadError(null)}
                className="p-0.5 hover:text-white cursor-pointer"
                aria-label="Fermer l'erreur"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Attached screenshot preview */}
          {attachedImage && (
            <div className="mb-2.5 flex items-center gap-3 rounded-lg bg-[#181E29] border border-white/[0.08] p-2 w-fit max-w-full">
              <img
                src={attachedImage.previewUrl}
                alt="Aperçu de la capture"
                className="h-12 w-12 rounded object-cover shrink-0 border border-white/[0.08]"
              />
              <div className="min-w-0 pr-1">
                <p className="text-xs font-medium text-[#F1F5F9] truncate max-w-[200px]">
                  {attachedImage.name}
                </p>
                <p className="text-xs text-[#94A3B8]">Prête pour l'analyse</p>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                className="p-1 text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                aria-label="Retirer la capture"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={
              activeGame.trim()
                ? `Demande une strat, un build ou colle une capture (${activeGame.trim()})…`
                : "Quel jeu et quel blocage ? (Colle aussi une capture avec Ctrl+V)"
            }
            className="w-full resize-none bg-transparent px-2 py-1.5 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none max-h-40"
          />

          <div className="mt-2 flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
            <div className="flex items-center gap-1.5">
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
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] hover:bg-white/[0.06] hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ImagePlus className="h-4 w-4 text-[#94A3B8]" />
                <span>Capture</span>
              </button>

              <button
                type="button"
                onClick={onToggleWebSearch}
                disabled={mode === "meta"}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  effectiveWebSearch
                    ? "bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/35"
                    : "text-[#94A3B8] hover:bg-white/[0.06] hover:text-[#F8FAFC] border border-transparent"
                } ${mode === "meta" ? "cursor-default" : "cursor-pointer"}`}
                title={
                  mode === "meta"
                    ? "Toujours active en mode Patch & Méta"
                    : "Rechercher les infos de patch et guides récents sur le web"
                }
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Web</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={isLoading || (!input.trim() && !attachedImage)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] disabled:bg-[#242B37] disabled:text-[#64748B] text-[#0B0D11] transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
              aria-label="Envoyer le message"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ArrowUp className="h-4 w-4" />
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
