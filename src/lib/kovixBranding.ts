export interface PublicEngineBranding {
  shortName: string;
  name: string;
  category: string;
}

export const PUBLIC_ENGINE_BRANDING: Record<string, PublicEngineBranding> = {
  dixon_coles: {
    shortName: 'Indice KOVIX07',
    name: 'Indice KOVIX07',
    category: 'Équilibre & Scores',
  },
  glicko_elo: {
    shortName: 'Force Relative',
    name: 'Score de Puissance',
    category: 'Niveau global',
  },
  momentum_form: {
    shortName: 'Dynamique',
    name: 'Dynamique Récente',
    category: 'Forme actuelle',
  },
  bayesian_xg: {
    shortName: 'Projection Off.',
    name: 'Projection Offensive',
    category: 'Efficacité d’attaque',
  },
  monte_carlo: {
    shortName: 'Simulations',
    name: 'Simulations KOVIX07',
    category: 'Scénarios probables',
  },
  market_shin: {
    shortName: 'Signal Cotes',
    name: 'Lecture du Marché',
    category: 'Tendance des cotes',
  },
  fatigue_context: {
    shortName: 'Contexte',
    name: 'Contexte & Calendrier',
    category: 'Repos & enjeu',
  },
  negative_binomial_h2h: {
    shortName: 'Historique',
    name: 'Confrontations & Effectif',
    category: 'Duels & absents',
  },
  ensemble: {
    shortName: 'KOVIX07 AI',
    name: 'Synthèse KOVIX07 AI',
    category: 'Verdict consolidé',
  },
};

export const PUBLIC_PILLARS: { label: string; color: string }[] = [
  { label: 'Puissance', color: 'text-emerald-700 dark:text-[#4ADE80]' },
  { label: 'Dynamique', color: 'text-sky-700 dark:text-sky-300' },
  { label: 'Attaque', color: 'text-violet-700 dark:text-violet-300' },
  { label: 'Défense', color: 'text-cyan-700 dark:text-cyan-300' },
  { label: 'Simulations', color: 'text-amber-700 dark:text-[#FACC15]' },
  { label: 'Marché', color: 'text-emerald-800 dark:text-emerald-300' },
  { label: 'Contexte', color: 'text-rose-700 dark:text-rose-300' },
  { label: 'Synthèse IA', color: 'text-sky-800 dark:text-cyan-200' },
];

export function getPublicEngineInfo(modelId: string, fallbackName: string, fallbackCategory: string, isAdmin: boolean): PublicEngineBranding {
  if (isAdmin) {
    return { shortName: fallbackName, name: fallbackName, category: fallbackCategory };
  }
  return (
    PUBLIC_ENGINE_BRANDING[modelId] ?? {
      shortName: 'Analyse KOVIX07',
      name: 'Analyse KOVIX07',
      category: 'Indicateur propriétaire',
    }
  );
}

export function getPublicModelName(rawName: string | null | undefined, isAdmin: boolean): string {
  const clean = String(rawName || '').trim();
  if (isAdmin) return clean || 'KOVIX07 Engine';
  return 'KOVIX07 AI';
}

export function getPublicOddsProvider(raw: string | null | undefined, isAdmin: boolean): string {
  const clean = String(raw || '').trim();
  if (isAdmin) return clean || 'Marché';
  return 'Marché officiel';
}

export function getPublicSourceLabel(raw: string | null | undefined, isAdmin: boolean): string {
  const clean = String(raw || '').trim();
  if (isAdmin) return clean || 'Flux live';
  return 'Données officielles';
}

export function sanitizePublicText(raw: string | null | undefined, isAdmin: boolean): string {
  const input = String(raw || '');
  if (isAdmin || !input) return input;

  let out = input;

  // Remove technical engine/version parentheticals & calibration coefficients
  out = out.replace(/Calibration ligue\s*:[^.]*\.?/gi, 'Calibrage interne KOVIX07 appliqué.');
  out = out.replace(/Vrais xG\/xA\s*&\s*blessures clés FPL injectés dans le moteur Binomiale Négative\.?/gi, 'Forme offensive et absences clés intégrées à l’analyse.');
  out = out.replace(/\(déconjugaison Shin appliquée\)/gi, '(corrigée par KOVIX07)');
  out = out.replace(/déconjugaison Shin/gi, 'lecture corrigée du marché');
  out = out.replace(/algorithme de Shin/gi, 'calibrage du marché KOVIX07');
  out = out.replace(/\(\s*8\s*moteurs\s*·\s*/gi, '(');
  out = out.replace(/\(\s*6\s*moteurs\s*·\s*/gi, '(');
  out = out.replace(/\bKOVIX07\s+v\d+(?:\.\d+)*\b/gi, 'KOVIX07 AI');
  out = out.replace(/\bMéta-Ensemble KOVIX07(?:\s+v\d+(?:\.\d+)*)?\b/gi, 'Synthèse KOVIX07 AI');
  out = out.replace(/\bMéta-Ensemble\b/gi, 'analyse KOVIX07');
  out = out.replace(/\bDixon-Coles\b/gi, 'KOVIX07');
  out = out.replace(/\bGlicko-2\b/gi, 'indice de puissance');
  out = out.replace(/\bBinomiale Négative\b/gi, 'moteur contextuel');
  out = out.replace(/\bNegBin\s*\/?\s*H2H\b/gi, 'Historique & effectif');
  out = out.replace(/\bGamma-Poisson\b/gi, 'modèle exclusif');
  out = out.replace(/\bPoisson bivarié\b/gi, 'modèle exclusif');
  out = out.replace(/\bPoisson\b/gi, 'projection');
  out = out.replace(/\bBayésien(?:\s+Proxy\s+xG)?\b/gi, 'projection offensive');
  out = out.replace(/\bMonte Carlo(?:\s*\(\s*10[\s\u00a0]?000\s*tirages\s*\)|\s*10k)?\b/gi, 'Simulations KOVIX07');
  out = out.replace(/\bQuarter-Kelly\b/gi, 'Mise conseillée');
  out = out.replace(/¼ de Kelly/gi, 'gestion prudente de mise');
  out = out.replace(/\bKelly\b/gi, 'mise conseillée');
  out = out.replace(/\bProxy\s+xG\b/gi, 'potentiel offensif');
  out = out.replace(/\bxG\/xA\b/gi, 'impact offensif');
  out = out.replace(/\bxGI\b/gi, 'impact offensif');
  out = out.replace(/\bxG\s*FPL\b/gi, 'données offensives');
  out = out.replace(/\bFPL\b/gi, 'effectif');
  out = out.replace(/\bElo\s+(\d+)\s*vs\s*(\d+)/gi, 'Indice $1 vs $2');
  out = out.replace(/\bElo\b/gi, 'indice de puissance');
  out = out.replace(/\bShin\b/gi, 'marché');
  out = out.replace(/\b(ESPN|DraftKings|The Odds API|Pinnacle|Bet365|Betclic|Winamax|OpenLigaDB|Understat|FBref)\b/gi, 'données officielles');
  out = out.replace(/ρ\s*=\s*-?\d+(?:[.,]\d+)?/g, 'calibrage actif');
  out = out.replace(/λ\s*(\d+(?:[.,]\d+)?)\s*[–-]\s*(\d+(?:[.,]\d+)?)/g, 'moyenne $1–$2');
  out = out.replace(/λ\s*(?:domicile|extérieur|1MT)?\s*/gi, 'moyenne ');
  out = out.replace(/\b(\d+)\s*moteurs\b/gi, 'moteur KOVIX07');
  out = out.replace(/\b(\d+)\s*modèles\b/gi, 'indicateurs KOVIX07');
  out = out.replace(/Cote réelle données officielles/gi, 'Cote réelle du marché');
  out = out.replace(/données officielles\s*·\s*Consensus/gi, 'Marché · Accord');
  out = out.replace(/Consensus\s+inter-indicateurs KOVIX07/gi, 'Accord global KOVIX07');
  out = out.replace(/\s{2,}/g, ' ');

  return out.trim();
}
