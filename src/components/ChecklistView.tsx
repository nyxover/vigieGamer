import { useState } from "react";
import type { FormEvent } from "react";
import { Check, Loader2, Plus, Trash2, Wand2 } from "lucide-react";
import type { ChecklistCategory, ChecklistItem } from "../types";
import { CHECKLIST_CATEGORIES, getCategoryLabel } from "../data/presets";

interface ChecklistViewProps {
  activeGame: string;
  items: ChecklistItem[];
  onAddItems: (
    entries: Array<{ text: string; category: ChecklistCategory; game: string }>
  ) => void;
  onToggleItem: (id: string) => void;
  onDeleteItem: (id: string) => void;
}

const BANNER_IMG = "/src/assets/images/game_guide_banner_1798642470592.jpg";

export default function ChecklistView({
  activeGame,
  items,
  onAddItems,
  onToggleItem,
  onDeleteItem,
}: ChecklistViewProps) {
  const [newTask, setNewTask] = useState("");
  const [newCategory, setNewCategory] = useState<ChecklistCategory>("quete");
  const [filterCat, setFilterCat] = useState<ChecklistCategory | "all">("all");
  const [aiObjective, setAiObjective] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const normalizedGame = activeGame.trim().toLowerCase();

  const scopedItems = normalizedGame
    ? items.filter((item) => item.game.trim().toLowerCase() === normalizedGame)
    : items;

  const visibleItems =
    filterCat === "all"
      ? scopedItems
      : scopedItems.filter((item) => item.category === filterCat);

  const completedCount = scopedItems.filter((i) => i.done).length;
  const totalCount = scopedItems.length;
  const progressPct =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const handleManualAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!newTask.trim()) return;
    onAddItems([
      {
        text: newTask.trim(),
        category: newCategory,
        game: activeGame.trim() || "Général",
      },
    ]);
    setNewTask("");
  };

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (isGenerating) return;
    if (!activeGame.trim() && !aiObjective.trim()) {
      setGenError("Choisis un jeu actif ou décris ton objectif.");
      return;
    }

    setIsGenerating(true);
    setGenError(null);
    try {
      const response = await fetch("/api/copilot/checklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          game: activeGame.trim(),
          objective: aiObjective.trim() || "Progression principale et équipement clé",
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || "Impossible de générer la checklist.");
      }
      if (Array.isArray(data.items) && data.items.length > 0) {
        onAddItems(
          data.items.map((it: { text: string; category: ChecklistCategory }) => ({
            text: it.text,
            category: it.category,
            game: activeGame.trim() || "Général",
          }))
        );
        setAiObjective("");
      } else {
        setGenError("Aucune étape retournée. Essaie un objectif plus précis.");
      }
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : "Erreur lors de la génération."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 sm:px-8 py-6">
      <div className="mx-auto max-w-3xl space-y-6">
        {/* Header split with minimal visual */}
        <div className="flex items-center justify-between gap-6 rounded-xl border border-white/[0.08] bg-[#12161D] p-5">
          <div className="min-w-0">
            <p className="text-xs text-[#94A3B8]">
              Checklist · {activeGame.trim() || "Tous les jeux"}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#F8FAFC] mt-1">
              Suivi de progression
            </h1>
            <div className="mt-3 flex items-center gap-4 text-xs text-[#94A3B8] tabular-nums">
              <span>
                <strong className="text-[#F8FAFC] font-mono">
                  {completedCount}/{totalCount}
                </strong>{" "}
                terminées
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[#FBBF24]">{progressPct}%</span>
            </div>
            <div className="mt-2.5 h-1.5 w-full max-w-xs rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-[#F59E0B] transition-transform duration-300 origin-left"
                style={{ transform: `scaleX(${progressPct / 100})` }}
              />
            </div>
          </div>

          {!imgFailed && (
            <img
              src={BANNER_IMG}
              alt="Boussole tactique sur pierre noire"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="hidden sm:block h-24 w-24 rounded-lg object-cover border border-white/[0.08] shrink-0"
            />
          )}
        </div>

        {/* AI Plan Generator */}
        <form
          onSubmit={handleGenerate}
          className="rounded-xl border border-white/[0.08] bg-[#12161D] p-4 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="vigie-ai-objective"
              className="text-sm font-medium text-[#F8FAFC]"
            >
              Générer un plan d'étapes avec Vigie
            </label>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="vigie-ai-objective"
              type="text"
              value={aiObjective}
              onChange={(e) => setAiObjective(e.target.value)}
              placeholder={
                activeGame.trim()
                  ? `Ex. Préparer un build fin de jeu sur ${activeGame.trim()}`
                  : "Ex. Elden Ring — Préparer le combat contre Radahn"
              }
              className="flex-1 rounded-lg bg-[#0B0D11] border border-white/[0.08] px-3 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]/70"
            />
            <button
              type="submit"
              disabled={isGenerating}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#F59E0B] hover:bg-[#FBBF24] disabled:bg-[#242B37] disabled:text-[#64748B] px-4 py-2 text-sm font-semibold text-[#0B0D11] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isGenerating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="h-4 w-4" />
              )}
              <span>Générer</span>
            </button>
          </div>
          {genError && <p className="text-xs text-[#FCA5A5]">{genError}</p>}
        </form>

        {/* Manual task add */}
        <form
          onSubmit={handleManualAdd}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            placeholder="Ajouter un objectif manuel…"
            className="flex-1 rounded-lg bg-[#12161D] border border-white/[0.08] px-3.5 py-2 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-[#F59E0B]/70"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as ChecklistCategory)}
            className="rounded-lg bg-[#12161D] border border-white/[0.08] px-3 py-2 text-sm text-[#E2E8F0] focus:outline-none focus:border-[#F59E0B]/70"
            aria-label="Catégorie"
          >
            {CHECKLIST_CATEGORIES.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!newTask.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#181E29] hover:bg-[#202836] disabled:opacity-40 px-4 py-2 text-sm font-medium text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Ajouter</span>
          </button>
        </form>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setFilterCat("all")}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filterCat === "all"
                ? "bg-[#1B222E] text-[#F8FAFC]"
                : "text-[#94A3B8] hover:text-[#E2E8F0]"
            }`}
          >
            Tout
          </button>
          {CHECKLIST_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilterCat(cat.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterCat === cat.id
                  ? "bg-[#1B222E] text-[#F8FAFC]"
                  : "text-[#94A3B8] hover:text-[#E2E8F0]"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Task List */}
        {visibleItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#E2E8F0]">
              Aucune tâche pour le moment
            </p>
            <p className="text-xs text-[#94A3B8] mt-1">
              Ajoute un objectif à la main ou laisse Vigie découper ta session
              en étapes.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#12161D]">
            {visibleItems.map((item) => (
              <div
                key={item.id}
                className="group flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onToggleItem(item.id)}
                  className={`flex h-5 w-5 items-center justify-center rounded border transition-colors shrink-0 cursor-pointer ${
                    item.done
                      ? "bg-[#F59E0B] border-[#F59E0B] text-[#0B0D11]"
                      : "border-white/[0.22] hover:border-[#F59E0B]"
                  }`}
                  aria-label={
                    item.done ? "Marquer non terminé" : "Marquer terminé"
                  }
                >
                  {item.done && <Check className="h-3.5 w-3.5 stroke-[2.5]" />}
                </button>

                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm leading-snug ${
                      item.done
                        ? "text-[#64748B] line-through"
                        : "text-[#F1F5F9]"
                    }`}
                  >
                    {item.text}
                  </p>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {getCategoryLabel(item.category)} · {item.game}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onDeleteItem(item.id)}
                  className="p-1.5 text-[#64748B] hover:text-[#F87171] opacity-60 group-hover:opacity-100 transition-opacity shrink-0 cursor-pointer"
                  aria-label="Supprimer l'étape"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
