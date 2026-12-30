import type { ChecklistCategory, CopilotMode, SpoilerLevel } from "../types";

export const POPULAR_GAMES: string[] = [
  "Elden Ring",
  "Clair Obscur: Expedition 33",
  "League of Legends",
  "Valorant",
  "Zelda: Tears of the Kingdom",
  "Baldur's Gate 3",
  "Hollow Knight: Silksong",
  "Monster Hunter Wilds",
  "Counter-Strike 2",
  "Minecraft",
  "Cyberpunk 2077",
  "Hades II",
];

export interface ModeDefinition {
  id: CopilotMode;
  label: string;
  shortDesc: string;
}

export const COPILOT_MODES: ModeDefinition[] = [
  {
    id: "boss",
    label: "Stratégie & Boss",
    shortDesc: "Patterns, faiblesses et ouvertures",
  },
  {
    id: "build",
    label: "Build & Équipement",
    shortDesc: "Synergies, stats et équipement",
  },
  {
    id: "quest",
    label: "Quête & Énigme",
    shortDesc: "Progression étape par étape",
  },
  {
    id: "coaching",
    label: "Coaching Compétitif",
    shortDesc: "Macro, placement et erreurs clés",
  },
  {
    id: "meta",
    label: "Patch & Méta",
    shortDesc: "Équilibrage récent avec recherche web",
  },
];

export interface SpoilerOption {
  id: SpoilerLevel;
  label: string;
}

export const SPOILER_OPTIONS: SpoilerOption[] = [
  { id: "none", label: "Sans spoil" },
  { id: "hints", label: "Indices" },
  { id: "full", label: "Complet" },
];

export const CHECKLIST_CATEGORIES: Array<{
  id: ChecklistCategory;
  label: string;
}> = [
  { id: "boss", label: "Boss" },
  { id: "quete", label: "Quête" },
  { id: "build", label: "Build" },
  { id: "collectible", label: "Collectible" },
];

export interface StarterPrompt {
  title: string;
  prompt: string;
  mode: CopilotMode;
}

export function getStarterPrompts(game: string): StarterPrompt[] {
  const g = game.toLowerCase();

  if (g.includes("elden ring")) {
    return [
      {
        title: "Passer Malenia en phase 2",
        prompt: "Comment esquiver la Danse de l'oiseau d'eau et gérer la phase 2 de Malenia avec une arme lourde ?",
        mode: "boss",
      },
      {
        title: "Build Saignement équilibré",
        prompt: "Propose un build Saignement solide niveau 125 avec stats, talismans et ordre de progression.",
        mode: "build",
      },
      {
        title: "Préparer Shadow of the Erdtree",
        prompt: "Quelles esquilles de l'Arbre-Occulte et talismans récupérer en priorité au début du DLC ?",
        mode: "quest",
      },
      {
        title: "Analyser mes stats (capture)",
        prompt: "Quelles erreurs classiques de répartition de stats dois-je vérifier avant d'affronter les boss de fin ?",
        mode: "build",
      },
    ];
  }

  if (g.includes("league of legends")) {
    return [
      {
        title: "Tier list & méta actuelle",
        prompt: "Quels sont les champions les plus fiables pour grimper en classée sur le patch actuel ?",
        mode: "meta",
      },
      {
        title: "Gestion des vagues de sbires",
        prompt: "Explique quand freeze, slow push ou crash une vague en mid/top lane avec des repères simples.",
        mode: "coaching",
      },
      {
        title: "Mieux jouer les objectifs",
        prompt: "Comment préparer la vision 45 secondes avant un Drake ou un Nashor en soloQ ?",
        mode: "coaching",
      },
      {
        title: "Adapter mon build selon la draft",
        prompt: "Comment choisir mes bottes et mes objets défensifs face à une équipe à gros burst AP ?",
        mode: "build",
      },
    ];
  }

  if (g.includes("valorant")) {
    return [
      {
        title: "Améliorer mon crosshair placement",
        prompt: "Donne-moi une routine d'échauffement de 10 minutes efficace avant mes ranked.",
        mode: "coaching",
      },
      {
        title: "Agents méta en attaque",
        prompt: "Quels duos d'agents fonctionnent le mieux sur le map pool actuel ?",
        mode: "meta",
      },
      {
        title: "Économie et force buy",
        prompt: "Dans quels rounds précis vaut-il mieux éco, bonus ou force buy en équipe ?",
        mode: "coaching",
      },
      {
        title: "Corriger mes erreurs en défense",
        prompt: "Comment mieux tenir un site seul sans mourir dès le premier contact ?",
        mode: "coaching",
      },
    ];
  }

  if (g.includes("expedition 33") || g.includes("clair obscur")) {
    return [
      {
        title: "Mieux maîtriser les parades",
        prompt: "Comment repérer le bon timing de parade vs esquive et construire mon équipe autour ?",
        mode: "boss",
      },
      {
        title: "Synergies Pictos & Luminas",
        prompt: "Quelles combinaisons de Pictos et Luminas privilégier pour maximiser les dégâts de rupture ?",
        mode: "build",
      },
      {
        title: "Préparer un boss optionnel",
        prompt: "Quels rôles attribuer à mon trio pour tenir sur un long combat contre un boss optionnel ?",
        mode: "boss",
      },
      {
        title: "Exploration sans rien manquer",
        prompt: "Donne-moi des repères sans spoil pour repérer les zones secondaires rentables tôt dans l'aventure.",
        mode: "quest",
      },
    ];
  }

  if (g.includes("baldur")) {
    return [
      {
        title: "Build multiclasse efficace",
        prompt: "Propose un build multiclasse fun et puissant dès l'acte 1 sans casser l'équilibre du groupe.",
        mode: "build",
      },
      {
        title: "Gagner les combats en Honneur",
        prompt: "Quelles actions bonus, élixirs et sorts de contrôle changent vraiment les combats difficiles ?",
        mode: "boss",
      },
      {
        title: "Ordre des zones Acte 1",
        prompt: "Quel ordre de progression suivre dans l'Acte 1 sans spoil majeur ?",
        mode: "quest",
      },
      {
        title: "Composer un groupe équilibré",
        prompt: "Quelle équipe de 4 compagnons assure à la fois contrôle, soin et dégâts constants ?",
        mode: "build",
      },
    ];
  }

  if (game.trim()) {
    return [
      {
        title: `Débloquer un boss sur ${game}`,
        prompt: `Quelles stratégies, faiblesses et préparations conseilles-tu pour les boss difficiles dans ${game} ?`,
        mode: "boss",
      },
      {
        title: "Optimiser mon build",
        prompt: `Quel build ou style de jeu est le plus efficace pour progresser confortablement dans ${game} ?`,
        mode: "build",
      },
      {
        title: "Guide sans spoil",
        prompt: `Quels conseils de départ sans spoil me donnerais-tu pour bien démarrer ou reprendre ${game} ?`,
        mode: "quest",
      },
      {
        title: "Derniers patchs & méta",
        prompt: `Quelles sont les dernières mises à jour et tendances méta importantes pour ${game} ?`,
        mode: "meta",
      },
    ];
  }

  return [
    {
      title: "Stratégie contre un boss",
      prompt: "J'ai du mal sur Malenia phase 2 dans Elden Ring : comment lire ses ouvertures sans me faire punir ?",
      mode: "boss",
    },
    {
      title: "Optimiser un build",
      prompt: "Aide-moi à construire un build efficace et fun sur Baldur's Gate 3 pour le mode Tacticien.",
      mode: "build",
    },
    {
      title: "Progresser en classée",
      prompt: "Quelles sont les 3 erreurs macro les plus fréquentes qui bloquent en Platine sur League of Legends ?",
      mode: "coaching",
    },
    {
      title: "Rechercher la méta du moment",
      prompt: "Quels builds ou armes dominent actuellement dans Monster Hunter Wilds ?",
      mode: "meta",
    },
  ];
}

export function getModeLabel(mode: CopilotMode): string {
  return COPILOT_MODES.find((m) => m.id === mode)?.label ?? "Stratégie & Boss";
}

export function getCategoryLabel(category: ChecklistCategory): string {
  return CHECKLIST_CATEGORIES.find((c) => c.id === category)?.label ?? "Quête";
}
