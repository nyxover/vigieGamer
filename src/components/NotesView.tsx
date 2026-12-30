import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Eye, PenLine, Plus, Search, Trash2 } from "lucide-react";
import type { GameNote } from "../types";

interface NotesViewProps {
  activeGame: string;
  notes: GameNote[];
  selectedNoteId: string | null;
  onSelectNote: (id: string | null) => void;
  onCreateNote: (title?: string, content?: string) => void;
  onUpdateNote: (id: string, patch: { title?: string; content?: string }) => void;
  onDeleteNote: (id: string) => void;
}

function formatDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

export default function NotesView({
  activeGame,
  notes,
  selectedNoteId,
  onSelectNote,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}: NotesViewProps) {
  const [query, setQuery] = useState("");
  const [previewMode, setPreviewMode] = useState(false);

  const normalizedGame = activeGame.trim().toLowerCase();
  const filteredNotes = notes.filter((note) => {
    const matchesGame =
      !normalizedGame || note.game.trim().toLowerCase() === normalizedGame;
    const matchesQuery =
      !query.trim() ||
      note.title.toLowerCase().includes(query.toLowerCase()) ||
      note.content.toLowerCase().includes(query.toLowerCase());
    return matchesGame && matchesQuery;
  });

  const activeNote =
    notes.find((n) => n.id === selectedNoteId) ?? filteredNotes[0] ?? null;

  return (
    <div className="h-full flex flex-col md:flex-row">
      {/* Left Note List */}
      <div className="w-full md:w-[290px] shrink-0 border-b md:border-b-0 md:border-r border-white/[0.07] bg-[#0E1117] flex flex-col max-h-[42%] md:max-h-full">
        <div className="p-4 space-y-3 border-b border-white/[0.07]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Carnet de jeu
            </h2>
            <button
              type="button"
              onClick={() => {
                onCreateNote();
                setPreviewMode(false);
              }}
              className="inline-flex items-center gap-1 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] px-2.5 py-1.5 text-xs font-semibold text-[#0B0D11] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Nouvelle</span>
            </button>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher une note…"
              className="w-full rounded-lg bg-[#161B24] border border-white/[0.08] pl-8 pr-3 py-1.5 text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]/60"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
          {filteredNotes.length === 0 ? (
            <p className="p-4 text-xs text-[#64748B] leading-relaxed">
              Aucune note pour {activeGame.trim() || "ce filtre"}. Sauvegarde une
              réponse de Vigie ou crée une fiche de build.
            </p>
          ) : (
            filteredNotes.map((note) => {
              const selected = activeNote?.id === note.id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => onSelectNote(note.id)}
                  className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#19202B] text-[#F8FAFC]"
                      : "text-[#CBD5E1] hover:bg-white/[0.03]"
                  }`}
                >
                  <p className="text-sm font-medium truncate">
                    {note.title || "Note sans titre"}
                  </p>
                  <p className="text-xs text-[#64748B] mt-1 truncate tabular-nums">
                    {note.game} · {formatDate(note.updatedAt)}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Right Note Editor */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#0B0D11]">
        {!activeNote ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <p className="font-display text-lg font-semibold text-[#F8FAFC]">
              Garde tes builds, codes et strats sous la main
            </p>
            <p className="mt-1.5 text-sm text-[#94A3B8] max-w-md">
              Tu peux enregistrer n'importe quelle réponse du copilote d'un clic
              ou rédiger tes propres mémos en Markdown.
            </p>
            <button
              type="button"
              onClick={() => onCreateNote()}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] px-4 py-2 text-sm font-semibold text-[#0B0D11] transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Créer une note</span>
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] px-6 py-3 shrink-0">
              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  value={activeNote.title}
                  onChange={(e) =>
                    onUpdateNote(activeNote.id, { title: e.target.value })
                  }
                  placeholder="Titre de la note"
                  className="w-full bg-transparent font-display text-lg font-semibold text-[#F8FAFC] placeholder-[#64748B] focus:outline-none truncate"
                />
                <p className="text-xs text-[#64748B] tabular-nums">
                  {activeNote.game} · Modifiée {formatDate(activeNote.updatedAt)}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewMode((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#161B24] hover:bg-[#1E2532] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {previewMode ? (
                    <>
                      <PenLine className="h-3.5 w-3.5" />
                      <span>Éditer</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" />
                      <span>Aperçu</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteNote(activeNote.id)}
                  className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#F87171] hover:bg-white/[0.05] transition-colors cursor-pointer"
                  aria-label="Supprimer la note"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {previewMode ? (
                <div className="vigie-prose max-w-3xl">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {activeNote.content || "*Note vide.*"}
                  </ReactMarkdown>
                </div>
              ) : (
                <textarea
                  value={activeNote.content}
                  onChange={(e) =>
                    onUpdateNote(activeNote.id, { content: e.target.value })
                  }
                  placeholder="Écris tes combos, paliers de stats, codes, timers de spawn…"
                  className="h-full w-full max-w-3xl resize-none bg-transparent text-sm leading-relaxed text-[#E2E8F0] placeholder-[#64748B] focus:outline-none min-h-[320px]"
                />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
