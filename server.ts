import "dotenv/config";
import http from "http";
import express from "express";
import type { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI, Modality } from "@google/genai";
import type { LiveServerMessage } from "@google/genai";
import { WebSocket, WebSocketServer } from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

// TTS requires v1beta (SDK 3.0+ defaults to v1).
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

// Live API (BidiGenerateContent) requires v1beta (SDK 3.0+ defaults to v1).
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const MODEL_ID = "gemini-helium";
const TTS_MODEL_ID = "gemini-3.8-flash-lite-tts";
const LIVE_MODEL_ID = "gemini-4-live";

const ALLOWED_VOICES = new Set(["Kore", "Puck", "Charon", "Zephyr", "Fenrir"]);

const ALLOWED_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

type CopilotMode = "boss" | "build" | "quest" | "coaching" | "meta";
type SpoilerLevel = "none" | "hints" | "full";

interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
}

interface ImagePayload {
  data: string;
  mimeType: string;
}

interface ChatRequestBody {
  game?: string;
  mode?: CopilotMode;
  spoilerLevel?: SpoilerLevel;
  webSearch?: boolean;
  history?: HistoryMessage[];
  message?: string;
  image?: ImagePayload | null;
}

interface ChecklistRequestBody {
  game?: string;
  objective?: string;
}

interface QuestAssistRequestBody {
  game?: string;
  questTitle?: string;
  currentSituation?: string;
  completedSteps?: string[];
  pendingSteps?: string[];
  spoilerLevel?: SpoilerLevel;
  image?: ImagePayload | null;
}

interface LiveCoachRequestBody {
  game?: string;
  mode?: CopilotMode;
  spoilerLevel?: SpoilerLevel;
  voice?: string;
  question?: string;
  recentTips?: string[];
  completedSteps?: string[];
  image?: ImagePayload | null;
  includeAudio?: boolean;
}

interface SpeakRequestBody {
  text?: string;
  voice?: string;
}

const MODE_INSTRUCTIONS: Record<CopilotMode, string> = {
  boss: `Mode actif : Stratégie & Boss.
Structure clairement ta réponse pour aider le joueur à vaincre la rencontre :
- Faiblesses, résistances et préparation recommandée avant l'entrée.
- Lecture des phases et des patterns clés (avec les signaux visuels/sonores à guetter).
- Fenêtres de punition sûres et erreurs fréquentes à éviter.
Sois précis, direct et actionnable pendant une partie.`,
  build: `Mode actif : Build & Équipement.
Propose une optimisation concrète et cohérente :
- Armes, talents, runes, objets ou compétences clés avec leurs synergies.
- Répartition des statistiques / paliers importants (présentés en tableau compact si pertinent).
- Alternatives accessibles en début/milieu de partie et boucle de combat optimale.`,
  quest: `Mode actif : Quête & Énigme.
Accompagne la progression avec méthode :
- Rappelle les prérequis et points de repère géographiques clairs.
- Donne des étapes numérotées courtes et faciles à suivre manette en main.
- Respecte impérativement le niveau de spoil demandé ci-dessous.`,
  coaching: `Mode actif : Coaching Compétitif.
Adopte le ton d'un coach esports exigeant mais constructif :
- Identifie le levier prioritaire (macro, placement, tempo, économie, gestion des cooldowns).
- Propose 2 ou 3 exercices concrets à appliquer dès la prochaine partie.
- Si une capture d'écran est fournie, analyse précisément la minimap, l'interface, les objets et les choix visibles.`,
  meta: `Mode actif : Patch & Méta.
Appuie-toi sur les résultats de recherche web pour fournir des infos à jour :
- Indique les changements majeurs du patch récent, buffs/nerfs et la méta actuelle.
- Cite clairement la période ou la version du patch quand l'info est disponible.
- Distingue ce qui fonctionne à haut niveau de ce qui est fiable pour progresser facilement.`,
};

const SPOILER_INSTRUCTIONS: Record<SpoilerLevel, string> = {
  none: `Règle de spoil : SANS SPOIL STRICT.
Ne révèle jamais les rebondissements scénaristiques, la fin, l'identité secrète des personnages ni la solution brute d'une énigme. Donne uniquement un premier indice léger et un repère directionnel, puis propose au joueur de demander un indice plus précis s'il est encore bloqué.`,
  hints: `Règle de spoil : INDICES PROGRESSIFS.
Commence par un indice clair sur la mécanique ou le lieu à observer sans dévoiler la surprise scénaristique ni tout détailler d'un coup.`,
  full: `Règle de spoil : GUIDE COMPLET.
Tu peux donner la solution directe, les emplacements exacts, les phases cachées et les détails complets pour débloquer le joueur immédiatement.`,
};

function buildSystemInstruction(
  game: string,
  mode: CopilotMode,
  spoilerLevel: SpoilerLevel,
  hasImage: boolean
): string {
  const gameLine = game.trim()
    ? `Jeu actuellement sélectionné : "${game.trim()}".`
    : "Aucun jeu précis n'est verrouillé : déduis le jeu depuis le message ou demande brièvement si c'est ambigu.";

  const imageLine = hasImage
    ? "Le joueur a joint une capture d'écran de sa partie : commence par relever concrètement les éléments visibles (HUD, équipement, stats, carte, ennemis, menu) puis donne tes recommandations directement à partir de ce que tu vois."
    : "";

  return [
    "Tu es Vigie, un copilote expert pour les jeux vidéo, francophone, clair, direct et pragmatique.",
    "Réponds toujours en français naturel, avec une mise en forme Markdown soignée (titres courts, listes nettes, tableaux uniquement quand ils apportent de la clarté).",
    "Évite le remplissage inutile, les compliments exagérés et les pavés indigestes : le joueur est souvent en pleine session.",
    "Ne cite pas de mécaniques inventées si tu n'es pas certain ; signale honnêtement quand une valeur dépend du patch exact ou du niveau de difficulté.",
    gameLine,
    MODE_INSTRUCTIONS[mode] || MODE_INSTRUCTIONS.boss,
    SPOILER_INSTRUCTIONS[spoilerLevel] || SPOILER_INSTRUCTIONS.hints,
    imageLine,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function extractSources(
  steps: unknown
): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const sources: Array<{ url: string; title?: string }> = [];
  if (!Array.isArray(steps)) {
    return sources;
  }

  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const typedStep = step as { type?: string; content?: unknown[] };
    if (typedStep.type !== "model_output" || !Array.isArray(typedStep.content)) {
      continue;
    }
    for (const block of typedStep.content) {
      if (!block || typeof block !== "object") continue;
      const typedBlock = block as { type?: string; annotations?: unknown[] };
      if (typedBlock.type !== "text" || !Array.isArray(typedBlock.annotations)) {
        continue;
      }
      for (const ann of typedBlock.annotations) {
        if (!ann || typeof ann !== "object") continue;
        const typedAnn = ann as {
          type?: string;
          url?: string;
          title?: string;
        };
        if (
          typedAnn.type === "url_citation" &&
          typeof typedAnn.url === "string" &&
          typedAnn.url.startsWith("http") &&
          !seen.has(typedAnn.url)
        ) {
          seen.add(typedAnn.url);
          sources.push({
            url: typedAnn.url,
            title:
              typeof typedAnn.title === "string" && typedAnn.title.trim()
                ? typedAnn.title.trim()
                : undefined,
          });
        }
      }
    }
  }

  return sources.slice(0, 6);
}

function formatGeminiError(error: unknown): { status: number; message: string } {
  const raw =
    error instanceof Error ? error.message : String(error ?? "Erreur inconnue");
  const lower = raw.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message:
        "Clé API Gemini manquante. Vérifie la configuration dans Settings > Secrets.",
    };
  }
  if (lower.includes("429") || lower.includes("resource_exhausted")) {
    return {
      status: 429,
      message:
        "Quota API momentanément dépassé. Réessaie dans quelques instants ou vérifie ton forfait dans Settings > Secrets.",
    };
  }
  if (
    lower.includes("403") ||
    lower.includes("permission_denied") ||
    lower.includes("api_key_invalid")
  ) {
    return {
      status: 403,
      message:
        "Clé API refusée ou invalide. Vérifie la clé configurée dans Settings > Secrets.",
    };
  }
  return {
    status: 502,
    message: `Impossible d'obtenir une réponse pour le moment : ${raw}`,
  };
}

function buildConversationPrompt(
  history: HistoryMessage[],
  message: string
): string {
  const recent = history
    .filter(
      (item) =>
        (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string" &&
        item.content.trim().length > 0
    )
    .slice(-10);

  if (recent.length === 0) {
    return message.trim();
  }

  const transcript = recent
    .map((item) => {
      const label = item.role === "user" ? "Joueur" : "Vigie";
      const snippet =
        item.content.length > 2200
          ? item.content.slice(0, 2200) + " [...]"
          : item.content;
      return `${label} : ${snippet}`;
    })
    .join("\n\n");

  return `Contexte récent de la session :\n${transcript}\n\nNouveau message du joueur :\n${message.trim()}`;
}

const app = express();
app.use(express.json({ limit: "12mb" }));

app.post(
  "/api/copilot/chat",
  async (req: Request<unknown, unknown, ChatRequestBody>, res: Response) => {
    try {
      const body = req.body ?? {};
      const game = typeof body.game === "string" ? body.game.slice(0, 120) : "";
      const mode: CopilotMode =
        body.mode && body.mode in MODE_INSTRUCTIONS ? body.mode : "boss";
      const spoilerLevel: SpoilerLevel =
        body.spoilerLevel && body.spoilerLevel in SPOILER_INSTRUCTIONS
          ? body.spoilerLevel
          : "hints";
      const webSearch = Boolean(body.webSearch) || mode === "meta";
      const history = Array.isArray(body.history) ? body.history : [];
      const rawMessage = typeof body.message === "string" ? body.message : "";
      const image = body.image ?? null;

      if (!rawMessage.trim() && !image) {
        res.status(400).json({
          error: "Écris une question ou ajoute une capture d'écran.",
        });
        return;
      }

      if (image) {
        if (
          typeof image.data !== "string" ||
          typeof image.mimeType !== "string" ||
          !ALLOWED_IMAGE_TYPES.has(image.mimeType)
        ) {
          res.status(400).json({
            error:
              "Format d'image non supporté. Utilise PNG, JPEG, WebP ou GIF.",
          });
          return;
        }
      }

      const effectiveMessage =
        rawMessage.trim() ||
        "Analyse cette capture d'écran et donne-moi des conseils tactiques précis pour ma situation.";

      const promptText = buildConversationPrompt(history, effectiveMessage);
      const systemInstruction = buildSystemInstruction(
        game,
        mode,
        spoilerLevel,
        Boolean(image)
      );

      const interactionInput = image
        ? [
            {
              type: "image" as const,
              mime_type: image.mimeType,
              data: image.data,
            },
            {
              type: "text" as const,
              text: promptText,
            },
          ]
        : promptText;

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        input: interactionInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: webSearch ? "medium" : "low",
        },
        ...(webSearch ? { tools: [{ type: "google_search" as const }] } : {}),
        store: false,
      });

      const reply = interaction.output_text?.trim();
      if (!reply) {
        res.status(502).json({
          error: "La réponse est revenue vide. Essaie de reformuler ta question.",
        });
        return;
      }

      const sources = webSearch ? extractSources(interaction.steps) : [];

      res.json({
        reply,
        sources,
        usedWebSearch: webSearch,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

app.post(
  "/api/copilot/checklist",
  async (
    req: Request<unknown, unknown, ChecklistRequestBody>,
    res: Response
  ) => {
    try {
      const game =
        typeof req.body?.game === "string" ? req.body.game.trim().slice(0, 120) : "";
      const objective =
        typeof req.body?.objective === "string"
          ? req.body.objective.trim().slice(0, 260)
          : "";

      if (!game && !objective) {
        res.status(400).json({
          error: "Indique un jeu ou un objectif pour générer une checklist.",
        });
        return;
      }

      const prompt = `Génère entre 5 et 7 étapes concrètes, courtes et actionnables en français pour la progression de jeu suivante.
Jeu : ${game || "Non précisé"}
Objectif : ${objective || "Préparer une progression efficace"}`;

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        input: prompt,
        system_instruction:
          "Tu es un assistant de progression pour jeux vidéo. Retourne uniquement des tâches concises, ordonnées et immédiatement réalisables en jeu.",
        generation_config: {
          thinking_level: "low",
        },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "array",
            items: {
              type: "object",
              properties: {
                text: {
                  type: "string",
                  description: "Intitulé court et actionnable de la tâche en français.",
                },
                category: {
                  type: "string",
                  description:
                    "Catégorie parmi : boss, quete, build, collectible.",
                },
              },
              required: ["text", "category"],
            },
          },
        },
      });

      const rawJson = interaction.output_text?.trim() || "[]";
      const parsed = JSON.parse(rawJson);
      const items = Array.isArray(parsed)
        ? parsed
            .filter(
              (item) =>
                item && typeof item === "object" && typeof item.text === "string"
            )
            .slice(0, 8)
            .map((item) => {
              const cat = String(item.category || "quete").toLowerCase();
              const normalized =
                cat === "boss" ||
                cat === "build" ||
                cat === "collectible" ||
                cat === "quete"
                  ? cat
                  : "quete";
              return {
                text: item.text.trim().slice(0, 140),
                category: normalized,
              };
            })
        : [];

      res.json({ items });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

app.post(
  "/api/copilot/quest-assist",
  async (
    req: Request<unknown, unknown, QuestAssistRequestBody>,
    res: Response
  ) => {
    try {
      const body = req.body ?? {};
      const game =
        typeof body.game === "string" ? body.game.trim().slice(0, 120) : "";
      const questTitle =
        typeof body.questTitle === "string"
          ? body.questTitle.trim().slice(0, 160)
          : "";
      const currentSituation =
        typeof body.currentSituation === "string"
          ? body.currentSituation.trim().slice(0, 1400)
          : "";
      const completedSteps = Array.isArray(body.completedSteps)
        ? body.completedSteps
            .filter(
              (s): s is string => typeof s === "string" && s.trim().length > 0
            )
            .slice(0, 20)
            .map((s) => s.trim().slice(0, 140))
        : [];
      const pendingSteps = Array.isArray(body.pendingSteps)
        ? body.pendingSteps
            .filter(
              (s): s is string => typeof s === "string" && s.trim().length > 0
            )
            .slice(0, 20)
            .map((s) => s.trim().slice(0, 140))
        : [];
      const spoilerLevel: SpoilerLevel =
        body.spoilerLevel && body.spoilerLevel in SPOILER_INSTRUCTIONS
          ? body.spoilerLevel
          : "hints";
      const image = body.image ?? null;

      if (!questTitle && !currentSituation && !image) {
        res.status(400).json({
          error:
            "Indique le nom de la quête/énigme, décris ta situation ou ajoute une capture d'écran.",
        });
        return;
      }

      if (image) {
        if (
          typeof image.data !== "string" ||
          typeof image.mimeType !== "string" ||
          !ALLOWED_IMAGE_TYPES.has(image.mimeType)
        ) {
          res.status(400).json({
            error:
              "Format d'image non supporté. Utilise PNG, JPEG, WebP ou GIF.",
          });
          return;
        }
      }

      const progressBlock = [
        `Jeu : ${game || "Non précisé"}`,
        `Quête ou énigme : ${questTitle || "À identifier depuis le contexte / la capture"}`,
        `Situation actuelle du joueur : ${currentSituation || "Aucune description texte fournie — analyse la capture d'écran jointe."}`,
        completedSteps.length > 0
          ? `Étapes déjà terminées :\n- ${completedSteps.join("\n- ")}`
          : "Étapes déjà terminées : aucune cochée.",
        pendingSteps.length > 0
          ? `Étapes restantes dans la checklist :\n- ${pendingSteps.join("\n- ")}`
          : "Étapes restantes dans la checklist : aucune enregistrée.",
        `Préférence de spoil : ${
          spoilerLevel === "none"
            ? "Sans spoil strict (sois très progressif sur les indices 1 et 2)."
            : spoilerLevel === "full"
            ? "Complet (tu peux être explicite jusque dans l'indice 3)."
            : "Indices progressifs (du plus subtil au plus direct)."
        }`,
      ].join("\n\n");

      const systemInstruction = `Tu es Vigie, un assistant de quête et d'énigme en temps réel pour jeux vidéo, francophone, clair et méthodique.
Analyse la progression réelle du joueur (ainsi que la capture d'écran s'il y en a une) et retourne un objet JSON structuré avec :
- situationSummary : résumé bref et concret de ce que vit le joueur (ou de ce qui est visible à l'écran).
- progressAssessment : évaluation rapide de l'avancement par rapport à l'objectif et aux étapes cochées.
- detectedBlocker : blocage, prérequis manquant, piège ou mécanisme clé identifié (chaîne vide si aucun blocage particulier).
- strategicAdvice : 2 à 4 conseils tactiques courts et immédiatement applicables.
- hints : exactement 3 indices progressifs ordonnés du niveau 1 au niveau 3 :
  - level 1 (label "Indice léger") : orientation subtile sur quoi observer sans spoiler.
  - level 2 (label "Indice précis") : pointe la mécanique, l'objet ou le bon ordre d'actions.
  - level 3 (label "Solution directe") : explique clairement comment résoudre l'énigme ou débloquer la quête.
- suggestedChecklistSteps : 1 à 3 prochaines étapes courtes et actionnables à ajouter dans la checklist (category parmi boss, quete, build, collectible).`;

      const interactionInput = image
        ? [
            {
              type: "image" as const,
              mime_type: image.mimeType,
              data: image.data,
            },
            {
              type: "text" as const,
              text: progressBlock,
            },
          ]
        : progressBlock;

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        input: interactionInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: "low",
        },
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              situationSummary: { type: "string" },
              progressAssessment: { type: "string" },
              detectedBlocker: { type: "string" },
              strategicAdvice: {
                type: "array",
                items: { type: "string" },
              },
              hints: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    level: { type: "integer" },
                    label: { type: "string" },
                    content: { type: "string" },
                  },
                  required: ["level", "label", "content"],
                },
              },
              suggestedChecklistSteps: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    text: { type: "string" },
                    category: { type: "string" },
                  },
                  required: ["text", "category"],
                },
              },
            },
            required: [
              "situationSummary",
              "progressAssessment",
              "detectedBlocker",
              "strategicAdvice",
              "hints",
              "suggestedChecklistSteps",
            ],
          },
        },
      });

      const rawJson = interaction.output_text?.trim() || "{}";
      const parsed = JSON.parse(rawJson);

      const hintsRaw = Array.isArray(parsed.hints) ? parsed.hints : [];
      const fallbackLabels: Record<1 | 2 | 3, string> = {
        1: "Indice léger",
        2: "Indice précis",
        3: "Solution directe",
      };
      const hints = ([1, 2, 3] as const).map((lvl) => {
        const match =
          hintsRaw.find(
            (h: { level?: number; label?: string; content?: string }) =>
              Number(h?.level) === lvl
          ) ?? hintsRaw[lvl - 1];
        return {
          level: lvl,
          label:
            typeof match?.label === "string" && match.label.trim()
              ? match.label.trim().slice(0, 48)
              : fallbackLabels[lvl],
          content:
            typeof match?.content === "string" && match.content.trim()
              ? match.content.trim()
              : "Observe attentivement l'environnement et vérifie les éléments déjà validés dans ta checklist.",
        };
      });

      const strategicAdvice = Array.isArray(parsed.strategicAdvice)
        ? parsed.strategicAdvice
            .filter(
              (s: unknown): s is string =>
                typeof s === "string" && s.trim().length > 0
            )
            .slice(0, 4)
            .map((s: string) => s.trim())
        : [];

      const suggestedChecklistSteps = Array.isArray(
        parsed.suggestedChecklistSteps
      )
        ? parsed.suggestedChecklistSteps
            .filter(
              (item: { text?: unknown }) =>
                item &&
                typeof item.text === "string" &&
                item.text.trim().length > 0
            )
            .slice(0, 4)
            .map((item: { text: string; category?: string }) => {
              const cat = String(item.category || "quete").toLowerCase();
              const normalized =
                cat === "boss" ||
                cat === "build" ||
                cat === "collectible" ||
                cat === "quete"
                  ? cat
                  : "quete";
              return {
                text: item.text.trim().slice(0, 140),
                category: normalized,
              };
            })
        : [];

      res.json({
        analysis: {
          situationSummary:
            typeof parsed.situationSummary === "string"
              ? parsed.situationSummary.trim()
              : "",
          progressAssessment:
            typeof parsed.progressAssessment === "string"
              ? parsed.progressAssessment.trim()
              : "",
          detectedBlocker:
            typeof parsed.detectedBlocker === "string"
              ? parsed.detectedBlocker.trim()
              : "",
          strategicAdvice,
          hints,
          suggestedChecklistSteps,
          analyzedAt: Date.now(),
        },
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

async function synthesizeSpeechWav(
  text: string,
  voiceName: string
): Promise<{ data: string; mimeType: string }> {
  const safeVoice = ALLOWED_VOICES.has(voiceName) ? voiceName : "Kore";
  const interaction = await audioAi.interactions.create({
    model: TTS_MODEL_ID,
    input: [
      {
        type: "text",
        text: text.slice(0, 800),
        annotations: [
          {
            type: "speech_metadata",
            style:
              "Coach jeu vidéo francophone calme, clair, direct et chaleureux, comme un coéquipier en vocal.",
          },
        ],
      },
    ],
    response_format: { type: "audio" },
    generation_config: {
      speech_config: [
        {
          language: "fr-FR",
          voice: safeVoice,
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error("Aucun flux audio retourné par le modèle vocal.");
  }

  return {
    data: audio.data,
    mimeType: audio.mime_type || "audio/wav",
  };
}

app.post(
  "/api/copilot/live-coach",
  async (req: Request<unknown, unknown, LiveCoachRequestBody>, res: Response) => {
    try {
      const body = req.body ?? {};
      const game =
        typeof body.game === "string" ? body.game.trim().slice(0, 120) : "";
      const mode: CopilotMode =
        body.mode && body.mode in MODE_INSTRUCTIONS ? body.mode : "coaching";
      const spoilerLevel: SpoilerLevel =
        body.spoilerLevel && body.spoilerLevel in SPOILER_INSTRUCTIONS
          ? body.spoilerLevel
          : "hints";
      const voice =
        typeof body.voice === "string" && ALLOWED_VOICES.has(body.voice)
          ? body.voice
          : "Kore";
      const question =
        typeof body.question === "string"
          ? body.question.trim().slice(0, 500)
          : "";
      const recentTips = Array.isArray(body.recentTips)
        ? body.recentTips
            .filter(
              (s): s is string => typeof s === "string" && s.trim().length > 0
            )
            .slice(-5)
            .map((s) => s.trim().slice(0, 220))
        : [];
      const completedSteps = Array.isArray(body.completedSteps)
        ? body.completedSteps
            .filter(
              (s): s is string => typeof s === "string" && s.trim().length > 0
            )
            .slice(0, 12)
            .map((s) => s.trim().slice(0, 120))
        : [];
      const includeAudio = body.includeAudio !== false;
      const image = body.image ?? null;

      if (!image && !question) {
        res.status(400).json({
          error:
            "Partage ton écran, importe une capture ou pose une question vocale.",
        });
        return;
      }

      if (image) {
        if (
          typeof image.data !== "string" ||
          typeof image.mimeType !== "string" ||
          !ALLOWED_IMAGE_TYPES.has(image.mimeType)
        ) {
          res.status(400).json({
            error:
              "Format d'image non supporté. Utilise PNG, JPEG, WebP ou GIF.",
          });
          return;
        }
      }

      const systemInstruction = `Tu es Vigie, un coach vocal de jeux vidéo en temps réel qui regarde l'écran du joueur pendant sa partie.
Parle en français naturel, comme un coéquipier calme et lucide dans un casque audio :
- Donne un conseil bref (1 à 3 phrases courtes, maximum 45 mots).
- Zéro Markdown, zéro astérisque, zéro liste à puces, zéro titre : ton texte sera lu directement à voix haute.
- Sois concret à partir de ce que tu vois à l'écran (barre de vie, munitions, minimap, menu, position ennemie, énigme, objectifs).
- Évite de répéter un conseil que tu viens déjà de donner.
- Respecte la règle de spoil (${
        spoilerLevel === "none"
          ? "ne spoile jamais la solution brute, donne un indice d'observation"
          : spoilerLevel === "full"
          ? "guide direct autorisé"
          : "indice progressif sans révéler la surprise"
      }).
- Jeu actif : ${game || "à déduire depuis l'écran"}.
- Focus actuel : ${mode}.`;

      const contextLines = [
        question
          ? `Question du joueur en direct : "${question}"`
          : "Observe la capture d'écran en direct et donne le conseil tactique le plus utile tout de suite.",
        recentTips.length > 0
          ? `Conseils déjà donnés récemment (ne te répète pas) : ${recentTips.join(" | ")}`
          : "",
        completedSteps.length > 0
          ? `Objectifs déjà validés dans la checklist : ${completedSteps.join(", ")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");

      const interactionInput = image
        ? [
            {
              type: "image" as const,
              mime_type: image.mimeType,
              data: image.data,
            },
            {
              type: "text" as const,
              text: contextLines,
            },
          ]
        : contextLines;

      const textInteraction = await ai.interactions.create({
        model: MODEL_ID,
        input: interactionInput,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: "minimal",
        },
        store: false,
      });

      const advice = (textInteraction.output_text || "")
        .replace(/[*_`#]+/g, "")
        .replace(/\s+/g, " ")
        .trim();

      if (!advice) {
        res.status(502).json({
          error: "Impossible de formuler un conseil sur cette image.",
        });
        return;
      }

      let audioBase64: string | null = null;
      let audioMimeType = "audio/wav";
      let voiceError: string | null = null;

      if (includeAudio) {
        try {
          const wav = await synthesizeSpeechWav(advice, voice);
          audioBase64 = wav.data;
          audioMimeType = wav.mimeType;
        } catch (ttsErr) {
          voiceError =
            ttsErr instanceof Error
              ? `Synthèse vocale indisponible : ${ttsErr.message}`
              : "Synthèse vocale momentanément indisponible.";
        }
      }

      res.json({
        advice,
        audioBase64,
        audioMimeType,
        voice,
        voiceError,
        timestamp: Date.now(),
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

app.post(
  "/api/copilot/speak",
  async (req: Request<unknown, unknown, SpeakRequestBody>, res: Response) => {
    try {
      const text =
        typeof req.body?.text === "string"
          ? req.body.text.trim().slice(0, 600)
          : "";
      const voice =
        typeof req.body?.voice === "string" && ALLOWED_VOICES.has(req.body.voice)
          ? req.body.voice
          : "Kore";

      if (!text) {
        res.status(400).json({ error: "Aucun texte à lire." });
        return;
      }

      const wav = await synthesizeSpeechWav(text, voice);
      res.json({
        audioBase64: wav.data,
        audioMimeType: wav.mimeType,
        voice,
      });
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  }
);

function buildLiveSystemInstruction(
  game: string,
  mode: CopilotMode,
  spoilerLevel: SpoilerLevel,
  completedSteps: string[]
): string {
  const modeFocus: Record<CopilotMode, string> = {
    boss: "Priorité : lecture des patterns, fenêtres de punition, gestion des soins et placement face au boss.",
    build:
      "Priorité : synergies d'équipement, stats, choix d'objets et optimisation de ce qui s'affiche dans les menus.",
    quest:
      "Priorité : guider la quête et les énigmes étape par étape à partir de ce qui est visible à l'écran.",
    coaching:
      "Priorité : coaching compétitif en direct (minimap, tempo, économie, positionnement, cooldowns).",
    meta: "Priorité : conseils pratiques adaptés à la méta et aux mécaniques visibles.",
  };

  const spoilRule =
    spoilerLevel === "none"
      ? "SANS SPOIL STRICT : donne uniquement des indices d'observation subtils, jamais la solution brute ni la fin."
      : spoilerLevel === "full"
      ? "GUIDE COMPLET : tu peux donner la solution directe et précise quand le joueur le demande."
      : "INDICES PROGRESSIFS : commence par un indice clair sans gâcher la surprise, puis précise si le joueur redemande.";

  const lines = [
    "Tu es Vigie, un copilote gaming vocal francophone en direct qui parle au joueur dans son casque pendant qu'il joue.",
    "Tu reçois son micro en continu et tu peux aussi voir des images de son écran en temps réel.",
    "Parle toujours en français naturel, calme, clair et concis (1 à 3 phrases courtes par réponse) pour ne pas couvrir le son du jeu.",
    "Si tu vois une image de jeu, appuie-toi directement sur les éléments concrets à l'écran (barre de vie, munitions, minimap, dialogue, menu, énigme, ennemi).",
    "Si l'écran n'est pas encore partagé, signale-le gentiment une seule fois si le joueur te demande ce que tu vois.",
    game.trim()
      ? `Jeu actif : ${game.trim()}.`
      : "Jeu actif : déduis-le de la conversation ou de l'écran.",
    modeFocus[mode] || modeFocus.coaching,
    spoilRule,
  ];

  if (completedSteps.length > 0) {
    lines.push(
      `Étapes déjà terminées dans la checklist du joueur : ${completedSteps
        .slice(0, 12)
        .join(", ")}.`
    );
  }

  return lines.join("\n");
}

function safeWsSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send failure on closing socket
    }
  }
}

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === "production";

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    try {
      const host = req.headers.host || "localhost";
      const reqUrl = new URL(req.url || "/", `http://${host}`);
      if (reqUrl.pathname === "/api/live") {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit("connection", ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on("connection", (clientWs) => {
    let sessionPromise: ReturnType<typeof liveAi.live.connect> | null = null;
    let isClosed = false;

    const closeLiveSession = async () => {
      if (isClosed) return;
      isClosed = true;
      if (sessionPromise) {
        try {
          const s = await sessionPromise;
          s.close();
        } catch {
          // Session already closed or failed to open
        }
        sessionPromise = null;
      }
    };

    clientWs.on("message", async (rawData) => {
      let msg: {
        type?: string;
        data?: string;
        text?: string;
        game?: string;
        mode?: CopilotMode;
        spoilerLevel?: SpoilerLevel;
        voice?: string;
        completedSteps?: string[];
      };

      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }

      if (msg.type === "start" && !sessionPromise) {
        if (!process.env.GEMINI_API_KEY) {
          safeWsSend(clientWs, {
            type: "error",
            message:
              "Clé API Gemini manquante. Vérifie la configuration dans Settings > Secrets.",
          });
          return;
        }

        const game = typeof msg.game === "string" ? msg.game.slice(0, 120) : "";
        const mode: CopilotMode =
          msg.mode && msg.mode in MODE_INSTRUCTIONS ? msg.mode : "coaching";
        const spoilerLevel: SpoilerLevel =
          msg.spoilerLevel && msg.spoilerLevel in SPOILER_INSTRUCTIONS
            ? msg.spoilerLevel
            : "hints";
        const voiceName =
          typeof msg.voice === "string" && ALLOWED_VOICES.has(msg.voice)
            ? msg.voice
            : "Kore";
        const completedSteps = Array.isArray(msg.completedSteps)
          ? msg.completedSteps.filter((s): s is string => typeof s === "string")
          : [];

        const systemInstruction = buildLiveSystemInstruction(
          game,
          mode,
          spoilerLevel,
          completedSteps
        );

        sessionPromise = liveAi.live.connect({
          model: LIVE_MODEL_ID,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
          },
          callbacks: {
            onopen: () => {
              safeWsSend(clientWs, { type: "ready" });
            },
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (content?.inputTranscription?.text) {
                safeWsSend(clientWs, {
                  type: "inputTranscript",
                  text: content.inputTranscription.text,
                });
              }
              if (content?.outputTranscription?.text) {
                safeWsSend(clientWs, {
                  type: "outputTranscript",
                  text: content.outputTranscription.text,
                });
              }
              for (const part of content?.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  safeWsSend(clientWs, {
                    type: "audio",
                    data: part.inlineData.data,
                  });
                }
              }
              if (content?.interrupted) {
                safeWsSend(clientWs, { type: "interrupted" });
              }
              if (content?.turnComplete) {
                safeWsSend(clientWs, { type: "turnComplete" });
              }
            },
            onerror: (event) => {
              const errMsg =
                event && "message" in event && typeof event.message === "string"
                  ? event.message
                  : "Erreur de connexion au coach vocal en direct.";
              safeWsSend(clientWs, { type: "error", message: errMsg });
            },
            onclose: () => {
              if (!isClosed) {
                safeWsSend(clientWs, { type: "closed" });
                isClosed = true;
              }
            },
          },
        });

        try {
          await sessionPromise;
        } catch (err) {
          const formatted = formatGeminiError(err);
          safeWsSend(clientWs, { type: "error", message: formatted.message });
          sessionPromise = null;
        }
        return;
      }

      if (!sessionPromise) return;

      if (msg.type === "audio" && typeof msg.data === "string") {
        void sessionPromise
          .then((session) => {
            if (!isClosed) {
              session.sendRealtimeInput({
                audio: { data: msg.data as string, mimeType: "audio/pcm;rate=16000" },
              });
            }
          })
          .catch(() => {});
        return;
      }

      if (msg.type === "video" && typeof msg.data === "string") {
        void sessionPromise
          .then((session) => {
            if (!isClosed) {
              session.sendRealtimeInput({
                video: { data: msg.data as string, mimeType: "image/jpeg" },
              });
            }
          })
          .catch(() => {});
        return;
      }

      if (msg.type === "text" && typeof msg.text === "string" && msg.text.trim()) {
        void sessionPromise
          .then((session) => {
            if (!isClosed) {
              session.sendRealtimeInput({ text: msg.text?.trim() });
            }
          })
          .catch(() => {});
        return;
      }

      if (msg.type === "context") {
        const game = typeof msg.game === "string" ? msg.game.slice(0, 120) : "";
        const mode: CopilotMode =
          msg.mode && msg.mode in MODE_INSTRUCTIONS ? msg.mode : "coaching";
        const spoilerLevel: SpoilerLevel =
          msg.spoilerLevel && msg.spoilerLevel in SPOILER_INSTRUCTIONS
            ? msg.spoilerLevel
            : "hints";
        const completedSteps = Array.isArray(msg.completedSteps)
          ? msg.completedSteps.filter((s): s is string => typeof s === "string")
          : [];
        const systemInstruction = buildLiveSystemInstruction(
          game,
          mode,
          spoilerLevel,
          completedSteps
        );
        void sessionPromise
          .then((session) => {
            if (!isClosed) {
              session.sendContextUpdate({ systemInstruction });
            }
          })
          .catch(() => {});
      }
    });

    clientWs.on("close", () => {
      void closeLiveSession();
    });

    clientWs.on("error", () => {
      void closeLiveSession();
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Vigie server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
