import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Layers,
  Lock,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LiveMatchAiAnalysis } from '../context/FootballDataContext';
import { getPublicEngineInfo } from '../lib/kovixBranding';
import { ColoredProse } from './ColoredProse';
import { ComparisonViewMode, GroupedBarComparison, ViewModeToggle } from './ComparisonVisuals';

interface MultiModelBreakdownCardProps {
  homeShortName: string;
  awayShortName: string;
  analysis: LiveMatchAiAnalysis;
}

export const MultiModelBreakdownCard: React.FC<MultiModelBreakdownCardProps> = ({
  homeShortName,
  awayShortName,
  analysis,
}) => {
  const { session } = useAuth();
  const isAdmin = Boolean(session?.isAdmin);
  const [viewMode, setViewMode] = useState<ComparisonViewMode>('chart');
  const [showExplanation, setShowExplanation] = useState<boolean>(true);
  const [showAdminTech, setShowAdminTech] = useState<boolean>(false);
  const models = analysis.modelsBreakdown || [];
  const mc = analysis.monteCarloSummary;

  if (models.length === 0) {
    return null;
  }

  const chartData = [
    ...models.map((m) => {
      const info = getPublicEngineInfo(m.id, m.shortName, m.category, isAdmin);
      return {
        name: info.shortName.length > 13 ? `${info.shortName.slice(0, 12)}…` : info.shortName,
        home: Number(m.probHome.toFixed(1)),
        draw: Number(m.probDraw.toFixed(1)),
        away: Number(m.probAway.toFixed(1)),
      };
    }),
    {
      name: isAdmin ? 'Ensemble' : 'KOVIX07 AI',
      home: Number(analysis.probabilities.homeWin.toFixed(1)),
      draw: Number(analysis.probabilities.draw.toFixed(1)),
      away: Number(analysis.probabilities.awayWin.toFixed(1)),
    },
  ];

  return (
    <div className="bg-white dark:bg-gradient-to-b dark:from-[#0A1426] dark:to-[#070C17] border border-slate-200 dark:border-sky-300/25 rounded-xl p-4 sm:p-6 space-y-6 card-3d shadow-sm dark:shadow-none">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-emerald-200/12">
        <div>
          <div className="typo-badge inline-flex items-center gap-2 rounded-md bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85]">
            <Layers className="w-4 h-4" />
            <span>{isAdmin ? `${models.length} moteurs actifs (Admin)` : 'Moteur KOVIX07 AI'}</span>
          </div>
          <h3 className="typo-h3 text-[var(--text-primary)] mt-2">
            {isAdmin
              ? `Décomposition des ${models.length} modèles & Consensus`
              : 'Synthèse des piliers KOVIX07 & Verdict'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-[15px]">
          <div>
            <span className="text-secondary-ink">Consensus : </span>
            <strong
              className={`typo-table-num font-bold ${
                analysis.consensusScore >= 82
                  ? 'text-neon-green'
                  : analysis.consensusScore >= 70
                  ? 'text-accent-gold'
                  : 'text-rose-700 dark:text-rose-300'
              }`}
            >
              {analysis.consensusScore.toFixed(1)}%
            </strong>
          </div>
          <div>
            <span className="text-secondary-ink">Volatilité : </span>
            <strong className="typo-table-num font-bold text-[var(--text-primary)]">
              {analysis.volatilityIndex.toFixed(1)}%
            </strong>
          </div>
          {analysis.kellyEdgePercent !== null && (
            <div>
              <span className="text-secondary-ink">Edge max : </span>
              <strong
                className={`typo-table-num font-bold ${
                  analysis.kellyEdgePercent > 0 ? 'text-neon-green' : 'text-[var(--text-primary)]'
                }`}
              >
                {analysis.kellyEdgePercent > 0 ? '+' : ''}
                {analysis.kellyEdgePercent.toFixed(1)}%
              </strong>
            </div>
          )}
          {isAdmin && <ViewModeToggle mode={viewMode} onChange={setViewMode} />}
        </div>
      </div>

      {/* Pro Syndicate Signal Strip (v3.0) */}
      {mc && (mc.verdict || mc.disagreementStd !== undefined || mc.marketMarginPct !== undefined) && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 text-sm">
          <div
            className={`rounded-xl border px-3.5 py-2.5 ${
              mc.verdict === 'VALUE BET'
                ? 'bg-emerald-50 border-emerald-300 dark:bg-[#00FF85]/12 dark:border-[#00FF85]/45'
                : mc.verdict === 'NO BET'
                ? 'bg-rose-50 border-rose-300 dark:bg-rose-500/12 dark:border-rose-400/40'
                : 'bg-amber-50 border-amber-300 dark:bg-[#D4AF37]/12 dark:border-[#D4AF37]/40'
            }`}
          >
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted-ink font-bold">Verdict Pro</div>
            <div
              className={`font-mono font-extrabold text-[15px] mt-0.5 ${
                mc.verdict === 'VALUE BET'
                  ? 'text-neon-green'
                  : mc.verdict === 'NO BET'
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-accent-gold'
              }`}
            >
              {mc.verdict ?? 'PRUDENT'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-emerald-200/15 bg-slate-50 dark:bg-[#0B1220] px-3.5 py-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted-ink font-bold">
              {isAdmin ? 'Quarter-Kelly' : 'Mise conseillée'}
            </div>
            <div className="font-mono font-extrabold text-[15px] text-[var(--text-primary)] mt-0.5">
              {mc.kellyFractionPct !== null && mc.kellyFractionPct !== undefined
                ? `${mc.kellyFractionPct.toFixed(2)}% BR`
                : 'Cote requise'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-emerald-200/15 bg-slate-50 dark:bg-[#0B1220] px-3.5 py-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted-ink font-bold">
              {isAdmin ? 'Désaccord' : 'Stabilité'}
            </div>
            <div className="font-mono font-extrabold text-[15px] text-[var(--text-primary)] mt-0.5">
              {mc.disagreementStd !== undefined
                ? isAdmin
                  ? `±${mc.disagreementStd.toFixed(1)} pts`
                  : mc.disagreementStd <= 4
                  ? 'Forte'
                  : mc.disagreementStd <= 7.5
                  ? 'Moyenne'
                  : 'Faible'
                : '—'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-emerald-200/15 bg-slate-50 dark:bg-[#0B1220] px-3.5 py-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted-ink font-bold">Repos (D/E)</div>
            <div className="font-mono font-extrabold text-[15px] text-[var(--text-primary)] mt-0.5">
              {mc.restDaysHome !== null && mc.restDaysHome !== undefined ? `${mc.restDaysHome}j` : 'N/D'} /{' '}
              {mc.restDaysAway !== null && mc.restDaysAway !== undefined ? `${mc.restDaysAway}j` : 'N/D'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-emerald-200/15 bg-slate-50 dark:bg-[#0B1220] px-3.5 py-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted-ink font-bold">Marge Book</div>
            <div className="font-mono font-extrabold text-[15px] text-[var(--text-primary)] mt-0.5">
              {mc.marketMarginPct !== null && mc.marketMarginPct !== undefined
                ? `${mc.marketMarginPct.toFixed(1)}%`
                : 'N/D'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-emerald-200/15 bg-slate-50 dark:bg-[#0B1220] px-3.5 py-2.5">
            <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted-ink font-bold">
              {isAdmin ? (
                mc.fplXgApplied ? 'xG FPL Actif' : (<>Calibration <span className="normal-case">ρ</span></>)
              ) : (
                'Indice IA'
              )}
            </div>
            <div className="font-mono font-extrabold text-[15px] text-neon-green mt-0.5">
              {isAdmin
                ? `ρ ${mc.leagueRho !== undefined ? mc.leagueRho.toFixed(3) : '-0.085'}`
                : analysis.confidenceScore !== null && analysis.confidenceScore !== undefined
                ? `${analysis.confidenceScore}/100`
                : 'Actif'}
            </div>
          </div>
        </div>
      )}

      {/* Dynamic Plain-French Explanation of THIS Match's Table */}
      {(() => {
        const verdict = mc?.verdict ?? (analysis.consensusScore >= 76 ? 'PRUDENT' : 'NO BET');
        const disagreement = mc?.disagreementStd;
        const margin = mc?.marketMarginPct ?? null;
        const kelly = mc?.kellyFractionPct ?? null;
        const ev = mc?.expectedValuePct ?? null;
        const restH = mc?.restDaysHome ?? null;
        const restA = mc?.restDaysAway ?? null;
        const rhoVal = mc?.leagueRho !== undefined ? mc.leagueRho.toFixed(3) : '-0.085';
        const vol = analysis.volatilityIndex;
        const cons = analysis.consensusScore;
        const edgeMax = analysis.kellyEdgePercent;

        const reasons: string[] = [];
        if (disagreement !== undefined && disagreement > 8.5) {
          reasons.push(`Les indicateurs KOVIX07 divergent trop sur cette affiche, ce qui augmente le risque d’erreur.`);
        } else if (cons < 66) {
          reasons.push(`L’indice d’accord KOVIX07 est faible (${cons.toFixed(1)}%) : aucun favori net ne se dégage.`);
        }
        if (vol >= 85) {
          reasons.push(`La volatilité est très élevée (${vol.toFixed(1)}%) : le match est très serré et incertain entre victoire, nul et défaite.`);
        }
        if (margin !== null && margin >= 7.5) {
          reasons.push(`La marge du bookmaker est lourde (${margin.toFixed(1)}% contre 3 à 5% habituellement) : les cotes sont nettement écrasées.`);
        }
        if (ev !== null && ev < -1.5) {
          reasons.push(`Sur la sélection principale (${analysis.recommendedSelection || '1X2'}), la cote actuelle est trop basse par rapport à la probabilité estimée (${ev.toFixed(1)}%).`);
        } else if (ev !== null && ev >= 2.5 && verdict === 'VALUE BET') {
          reasons.push(`La cote actuelle rémunère mieux que le risque estimé par KOVIX07 (avantage positif de +${ev.toFixed(1)}% sur ${analysis.recommendedSelection || 'la sélection'}).`);
        }
        if (verdict === 'NO BET' && edgeMax !== null && edgeMax >= 5) {
          reasons.push(`Attention au « Edge max +${edgeMax.toFixed(1)}% » : il vient d’un marché secondaire plus risqué (ou d’une cote extrême) et ne rend pas ce match sûr à lui seul.`);
        }
        if (reasons.length === 0) {
          if (verdict === 'PRUDENT') {
            reasons.push(`L’analyse est cohérente (${cons.toFixed(1)}%) mais l’avantage sur la cote n’est pas assez grand pour classer ce match en Value Bet.`);
          } else if (verdict === 'NO BET') {
            reasons.push(`Les garanties (accord, incertitude ou valeur des cotes) ne sont pas réunies pour recommander une mise.`);
          } else {
            reasons.push(`Les signaux principaux (accord KOVIX07 et valeur des cotes) sont alignés favorablement.`);
          }
        }

        const consensusNote =
          cons >= 80
            ? `Bon accord : l’analyse KOVIX07 va globalement dans le même sens.`
            : cons >= 68
            ? `Accord moyen : une tendance se dégage mais avec une marge de doute.`
            : `Désaccord marqué : les scénarios restent très partagés.`;

        const volatilityNote =
          vol >= 85
            ? `Très élevée — issue très incertaine (match très équilibré, presque imprévisible).`
            : vol >= 65
            ? `Modérée — un favori se dégage mais une surprise reste possible.`
            : `Maîtrisée — un scénario nettement plus clair ressort des données.`;

        const marginNote =
          margin === null
            ? `Aucune cote 1X2 bookmaker active (lecture basée sur les probabilités estimées).`
            : margin >= 7.5
            ? `Commission très élevée du bookmaker (normal : 3% à 5%) — rend les gains plus difficiles.`
            : margin >= 5.2
            ? `Commission standard à un peu élevée — comparez les cotes avant de jouer.`
            : `Bonne marge bookmaker (équitable pour le parieur).`;

        const kellyNote =
          kelly === null
            ? `Cote bookmaker requise pour calculer un pourcentage de mise exact.`
            : kelly <= 0
            ? `0% de votre budget conseillé : KOVIX07 protège votre capital en recommandant de ne rien miser.`
            : isAdmin
            ? `Mise maximale théorique prudente (¼ de Kelly) : ${kelly.toFixed(2)}% de votre budget total.`
            : `Mise maximale prudente recommandée : ${kelly.toFixed(2)}% de votre budget total.`;

        const restNote =
          restH !== null && restA !== null
            ? restH === restA
              ? `Récupération équilibrée (${restH} jours chacun).`
              : restH > restA
              ? `${homeShortName} a plus récupéré (${restH}j contre ${restA}j pour ${awayShortName}).`
              : `${awayShortName} a plus récupéré (${restA}j contre ${restH}j pour ${homeShortName}).`
            : `Dates du dernier match non disponibles — aucune pénalité de fatigue appliquée.`;

        const verdictTone =
          verdict === 'VALUE BET'
            ? {
                box: 'bg-emerald-50/80 border-emerald-300 dark:bg-[#062216]/75 dark:border-[#00FF85]/35',
                title: 'text-emerald-800 dark:text-[#00FF85]',
                heading: 'Pourquoi vous pouvez envisager de parier sur ce match',
                action: `Ce match remplit les critères de valeur : si vous pariez, respectez strictement la mise plafonnée à ${kelly !== null && kelly > 0 ? `${kelly.toFixed(2)}%` : '1% max'} de votre budget, sans jamais tout miser sur un seul ticket.`,
                Icon: CheckCircle2,
              }
            : verdict === 'PRUDENT'
            ? {
                box: 'bg-amber-50/80 border-amber-300 dark:bg-[#1E190C]/75 dark:border-[#D4AF37]/40',
                title: 'text-amber-800 dark:text-[#FACC15]',
                heading: 'Pourquoi il faut rester prudent sur ce match',
                action: `Ne forcez pas la mise sur ce match : attendez la composition officielle ou une meilleure cote. Si vous jouez malgré tout, misez petit${kelly !== null && kelly > 0 ? ` (max ${kelly.toFixed(2)}% BR)` : ''} ou explorez un marché plus sécurisé dans « Top Marchés ».`,
                Icon: AlertTriangle,
              }
            : {
                box: 'bg-rose-50/80 border-rose-300 dark:bg-[#231018]/75 dark:border-rose-400/35',
                title: 'text-rose-800 dark:text-rose-300',
                heading: 'Pourquoi il vaut mieux NE PAS parier sur ce match',
                action: `Le plus sage est de passer ce match et de chercher une affiche notée VALUE BET avec une volatilité et une marge bookmaker plus basses. Ne vous laissez pas tenter par un seul chiffre vert isolé (comme Edge max).`,
                Icon: ShieldAlert,
              };

        const VerdictIcon = verdictTone.Icon;

        return (
          <div className={`rounded-xl border p-4 sm:p-5 space-y-4 ${verdictTone.box}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <VerdictIcon className={`w-5 h-5 shrink-0 mt-0.5 ${verdictTone.title}`} />
                <div className="space-y-1 min-w-0">
                  <div className={`text-[12px] font-mono uppercase tracking-[0.08em] font-extrabold ${verdictTone.title}`}>
                    Lecture du verdict : {verdict}
                  </div>
                  <h4 className="text-[16px] sm:text-[17px] font-bold text-slate-900 dark:text-white leading-snug">
                    {verdictTone.heading}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExplanation((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-lg bg-white/80 dark:bg-white/[0.06] border border-slate-200 dark:border-white/15 text-[13px] font-bold text-slate-800 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <HelpCircle className="w-4 h-4 shrink-0" />
                <span>{showExplanation ? 'Masquer' : 'Explication'}</span>
                {showExplanation ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>

            {showExplanation && (
              <div className="space-y-4 pt-1">
                <ul className="space-y-1.5 text-[14px] sm:text-[15px] text-slate-800 dark:text-slate-100 list-disc list-inside leading-relaxed">
                  {reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px] sm:text-[14px]">
                  <div className="rounded-lg bg-white/75 dark:bg-[#070C17]/75 border border-slate-200/80 dark:border-white/10 p-3 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Consensus ({cons.toFixed(1)}%){disagreement !== undefined ? ` · Désaccord ±${disagreement.toFixed(1)} pts` : ''}
                    </div>
                    <p className="text-slate-600 dark:text-[#C8D9D1] leading-snug">{consensusNote}</p>
                  </div>

                  <div className="rounded-lg bg-white/75 dark:bg-[#070C17]/75 border border-slate-200/80 dark:border-white/10 p-3 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">Volatilité ({vol.toFixed(1)}%)</div>
                    <p className="text-slate-600 dark:text-[#C8D9D1] leading-snug">{volatilityNote}</p>
                  </div>

                  <div className="rounded-lg bg-white/75 dark:bg-[#070C17]/75 border border-slate-200/80 dark:border-white/10 p-3 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Marge Bookmaker {margin !== null ? `(${margin.toFixed(1)}%)` : '(Non cotée)'}
                    </div>
                    <p className="text-slate-600 dark:text-[#C8D9D1] leading-snug">{marginNote}</p>
                  </div>

                  <div className="rounded-lg bg-white/75 dark:bg-[#070C17]/75 border border-slate-200/80 dark:border-white/10 p-3 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {isAdmin ? 'Quarter-Kelly' : 'Mise conseillée'} {kelly !== null ? `(${kelly.toFixed(2)}% BR)` : '(—)'}
                    </div>
                    <p className="text-slate-600 dark:text-[#C8D9D1] leading-snug">{kellyNote}</p>
                  </div>

                  <div className="rounded-lg bg-white/75 dark:bg-[#070C17]/75 border border-slate-200/80 dark:border-white/10 p-3 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Repos ({restH !== null ? `${restH}j` : 'N/D'} / {restA !== null ? `${restA}j` : 'N/D'})
                    </div>
                    <p className="text-slate-600 dark:text-[#C8D9D1] leading-snug">{restNote}</p>
                  </div>

                  <div className="rounded-lg bg-white/75 dark:bg-[#070C17]/75 border border-slate-200/80 dark:border-white/10 p-3 space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {isAdmin ? `Calibration ρ (${rhoVal})` : 'Fiabilité KOVIX07'}
                    </div>
                    <p className="text-slate-600 dark:text-[#C8D9D1] leading-snug">
                      {isAdmin
                        ? 'Réglage mathématique interne qui affine la probabilité des petits scores (0-0, 1-0, 1-1).'
                        : 'Ajustement propriétaire KOVIX07 qui affine les probabilités sur les scores serrés.'}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg bg-white/90 dark:bg-[#070C17]/90 border border-slate-200 dark:border-white/15 px-4 py-3 text-[14px] leading-relaxed">
                  <strong className={`mr-1.5 ${verdictTone.title}`}>Que faire concrètement :</strong>
                  <span className="text-slate-800 dark:text-slate-100">{verdictTone.action}</span>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Proprietary KOVIX07 Public View vs Admin-only Technical Detail */}
      {!isAdmin ? (
        <div className="space-y-4">
          <div className="space-y-2.5">
            {models.slice(0, 4).map((m) => {
              const info = getPublicEngineInfo(m.id, m.shortName, m.category, false);
              return (
                <div
                  key={m.id}
                  className="rounded-xl border border-slate-200 dark:border-emerald-200/12 bg-slate-50 dark:bg-[#070C17] px-3.5 py-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] sm:text-[14px]">
                    <span className="font-bold text-slate-900 dark:text-white">{info.name}</span>
                    <div className="flex items-center gap-3 font-mono tabular-nums text-[12px] sm:text-[13px]">
                      <span className="text-emerald-700 dark:text-[#00FF85] font-bold">1: {m.probHome.toFixed(0)}%</span>
                      <span className="text-amber-700 dark:text-[#FACC15] font-bold">X: {m.probDraw.toFixed(0)}%</span>
                      <span className="text-sky-700 dark:text-sky-300 font-bold">2: {m.probAway.toFixed(0)}%</span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/[0.08]">
                    <div className="h-full bg-[#16A34A] dark:bg-[#00FF85]" style={{ width: `${Math.max(2, m.probHome)}%` }} />
                    <div className="h-full bg-[#D97706] dark:bg-[#D4AF37]" style={{ width: `${Math.max(2, m.probDraw)}%` }} />
                    <div className="h-full bg-[#0284C7] dark:bg-[#38BDF8]" style={{ width: `${Math.max(2, m.probAway)}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-ink">
            Propulsé par le moteur propriétaire <strong className="text-neon-green">KOVIX07 AI</strong> — algorithmes internes confidentiels.
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-amber-300/70 dark:border-[#D4AF37]/35 bg-amber-50/40 dark:bg-[#17140A]/50 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-[#FACC15]">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Détail technique des {models.length} moteurs (visible Admin uniquement)</span>
            </div>
            <button
              type="button"
              onClick={() => setShowAdminTech((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#0B1220] border border-amber-300 dark:border-[#D4AF37]/40 text-xs font-bold text-slate-900 dark:text-white cursor-pointer"
            >
              <span>{showAdminTech ? 'Masquer le détail' : 'Afficher le détail'}</span>
              {showAdminTech ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          {showAdminTech && (
            <div className="space-y-5 pt-2">
              {viewMode === 'chart' ? (
                <div className="space-y-5">
                  <GroupedBarComparison
                    data={chartData}
                    xKey="name"
                    yUnit="%"
                    maxDomain={100}
                    height={300}
                    bars={[
                      { key: 'home', name: `${homeShortName} (1)`, colorLight: '#16A34A', colorDark: '#00FF85' },
                      { key: 'draw', name: 'Nul (X)', colorLight: '#D97706', colorDark: '#D4AF37' },
                      { key: 'away', name: `${awayShortName} (2)`, colorLight: '#0284C7', colorDark: '#38BDF8' },
                    ]}
                  />

                  <div className="space-y-2.5 pt-1">
                    {models.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-xl border border-slate-200 dark:border-emerald-200/12 bg-slate-50 dark:bg-[#070C17] px-3.5 py-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] sm:text-[14px]">
                          <span className="font-bold text-slate-900 dark:text-white">{m.shortName}</span>
                          <div className="flex items-center gap-3 font-mono tabular-nums text-[12px] sm:text-[13px]">
                            <span className="text-slate-500 dark:text-[#8FA69B]">Poids {m.weight}%</span>
                            <span className="text-emerald-700 dark:text-[#00FF85] font-bold">1: {m.probHome.toFixed(0)}%</span>
                            <span className="text-amber-700 dark:text-[#FACC15] font-bold">X: {m.probDraw.toFixed(0)}%</span>
                            <span className="text-sky-700 dark:text-sky-300 font-bold">2: {m.probAway.toFixed(0)}%</span>
                          </div>
                        </div>
                        <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-white/[0.08]">
                          <div className="h-full bg-[#16A34A] dark:bg-[#00FF85]" style={{ width: `${Math.max(2, m.probHome)}%` }} />
                          <div className="h-full bg-[#D97706] dark:bg-[#D4AF37]" style={{ width: `${Math.max(2, m.probDraw)}%` }} />
                          <div className="h-full bg-[#0284C7] dark:bg-[#38BDF8]" style={{ width: `${Math.max(2, m.probAway)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-[#0B1220] border-b border-slate-200 dark:border-emerald-200/12 text-[13px] font-mono uppercase tracking-[0.06em] text-secondary-ink font-bold">
                        <th className="py-3.5 px-3">Modèle mathématique</th>
                        <th className="py-3.5 px-2 text-right">Poids</th>
                        <th className="py-3.5 px-2 text-right">λ Dom/Ext</th>
                        <th className="py-3.5 px-2 text-right">{homeShortName} (1)</th>
                        <th className="py-3.5 px-2 text-right">Nul (X)</th>
                        <th className="py-3.5 px-2 text-right">{awayShortName} (2)</th>
                        <th className="py-3.5 px-2 text-right">+2,5</th>
                        <th className="py-3.5 px-2 text-right">BTTS</th>
                        <th className="py-3.5 px-3 text-center">Signal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-emerald-200/10">
                      {models.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
                          <td className="py-3.5 px-3 min-w-[210px]">
                            <div className="text-[16px] font-bold text-[var(--text-primary)]">{m.name}</div>
                            <div className="text-[14px] text-muted-ink mt-0.5">{m.dataNote}</div>
                          </td>
                          <td className="py-3.5 px-2 text-right typo-table-num text-[var(--text-primary)]">
                            {m.weight}%
                          </td>
                          <td className="py-3.5 px-2 text-right typo-table-num text-secondary-ink">
                            {m.lambdaHome.toFixed(2)} – {m.lambdaAway.toFixed(2)}
                          </td>
                          <td
                            className={`py-3.5 px-2 text-right font-mono tabular-nums ${
                              m.favoredOutcome === '1' ? 'text-emerald-700 dark:text-[#4ADE80] font-bold' : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {m.probHome.toFixed(1)}%
                          </td>
                          <td
                            className={`py-3.5 px-2 text-right font-mono tabular-nums ${
                              m.favoredOutcome === 'X' ? 'text-amber-700 dark:text-[#FACC15] font-bold' : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {m.probDraw.toFixed(1)}%
                          </td>
                          <td
                            className={`py-3.5 px-2 text-right font-mono tabular-nums ${
                              m.favoredOutcome === '2' ? 'text-emerald-700 dark:text-[#4ADE80] font-bold' : 'text-slate-900 dark:text-white'
                            }`}
                          >
                            {m.probAway.toFixed(1)}%
                          </td>
                          <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {m.probOver25.toFixed(1)}%
                          </td>
                          <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                            {m.probBtts.toFixed(1)}%
                          </td>
                          <td className="py-3.5 px-3 text-center font-mono font-bold text-slate-900 dark:text-white">
                            {m.favoredOutcome}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-emerald-50 dark:bg-[#16A34A]/15 border-t border-emerald-300 dark:border-[#22C55E]/40">
                        <td className="py-3.5 px-3">
                          <div className="font-bold text-emerald-700 dark:text-[#4ADE80]">Méta-Ensemble KOVIX07 v3.0</div>
                          <div className="text-xs sm:text-[13px] text-slate-700 dark:text-white mt-0.5">
                            Agrégation adaptative des {models.length} modèles
                          </div>
                        </td>
                        <td className="py-3.5 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-[#4ADE80] font-bold">100%</td>
                        <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-white font-bold">
                          {analysis.lambdaHome.toFixed(2)} – {analysis.lambdaAway.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-white font-bold">
                          {analysis.probabilities.homeWin.toFixed(1)}%
                        </td>
                        <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-white font-bold">
                          {analysis.probabilities.draw.toFixed(1)}%
                        </td>
                        <td className="py-3.5 px-2 text-right font-mono tabular-nums text-slate-900 dark:text-white font-bold">
                          {analysis.probabilities.awayWin.toFixed(1)}%
                        </td>
                        <td className="py-3.5 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-[#4ADE80] font-bold">
                          {analysis.probabilities.over25.toFixed(1)}%
                        </td>
                        <td className="py-3.5 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-[#4ADE80] font-bold">
                          {analysis.probabilities.btts.toFixed(1)}%
                        </td>
                        <td className="py-3.5 px-3 text-center font-mono font-bold text-emerald-700 dark:text-[#4ADE80]">
                          {analysis.probabilities.homeWin >= analysis.probabilities.draw &&
                          analysis.probabilities.homeWin >= analysis.probabilities.awayWin
                            ? '1'
                            : analysis.probabilities.draw >= analysis.probabilities.homeWin &&
                              analysis.probabilities.draw >= analysis.probabilities.awayWin
                            ? 'X'
                            : '2'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              <div className="pt-2 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {models.map((m) => (
                  <div key={m.id} className="bg-slate-50 dark:bg-gradient-to-br dark:from-[#0D182D] dark:to-[#08101E] border border-slate-200 dark:border-emerald-200/15 rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-[var(--text-primary)] text-[17px]">{m.shortName}</span>
                      <span className="text-[13px] font-mono uppercase tracking-[0.06em] font-bold text-neon-green flex items-center gap-1">
                        <BarChart2 className="w-4 h-4" />
                        {m.category}
                      </span>
                    </div>
                    <p className="typo-body">
                      <ColoredProse text={m.description} compact />
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Simulations KOVIX07 Telemetry Strip */}
      {mc && (
        <div className="pt-4 border-t border-slate-200 dark:border-sky-200/10 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Activity className="w-4 h-4 text-amber-600 dark:text-[#FACC15]" />
            <span>
              {isAdmin
                ? `Projections Monte Carlo (${mc.iterations.toLocaleString('fr-FR')} simulations stochastiques)`
                : 'Projections & scénarios probables KOVIX07'}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/50 dark:to-[#0B1220] border border-amber-300 dark:border-amber-400/30 rounded-lg p-3.5">
              <div className="text-amber-800 dark:text-amber-200 text-xs sm:text-sm font-bold">Buts totaux (IC 90%)</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-1">
                {mc.avgTotalGoals.toFixed(2)} ({mc.ci90GoalsLow}–{mc.ci90GoalsHigh})
              </div>
            </div>
            <div className="bg-gradient-to-br from-sky-50 to-white dark:from-sky-950/55 dark:to-[#0B1220] border border-sky-300 dark:border-sky-400/30 rounded-lg p-3.5">
              <div className="text-sky-800 dark:text-sky-200 text-xs sm:text-sm font-bold">Clean sheet {homeShortName}</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-1">
                {mc.cleanSheetHomeProb.toFixed(1)}%
              </div>
            </div>
            <div className="bg-gradient-to-br from-violet-50 to-white dark:from-violet-950/55 dark:to-[#0B1220] border border-violet-300 dark:border-violet-400/30 rounded-lg p-3.5">
              <div className="text-violet-800 dark:text-violet-200 text-xs sm:text-sm font-bold">Clean sheet {awayShortName}</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-1">
                {mc.cleanSheetAwayProb.toFixed(1)}%
              </div>
            </div>
            <div className="bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/55 dark:to-[#0B1220] border border-emerald-300 dark:border-emerald-400/35 rounded-lg p-3.5">
              <div className="text-emerald-800 dark:text-[#4ADE80] text-xs sm:text-sm font-bold">Victoire +2 buts ({homeShortName} / {awayShortName})</div>
              <div className="font-mono tabular-nums text-base sm:text-lg font-extrabold text-emerald-700 dark:text-[#4ADE80] mt-1">
                {mc.winBy2PlusHomeProb.toFixed(0)}% / {mc.winBy2PlusAwayProb.toFixed(0)}%
              </div>
            </div>
          </div>
          <p className="text-[13px] sm:text-[14px] text-slate-600 dark:text-[#C8D9D1] leading-relaxed">
            Selon nos projections, le total attendu tourne autour de{' '}
            <strong className="text-slate-900 dark:text-white">{mc.avgTotalGoals.toFixed(2)} buts</strong> (dans 9 cas sur 10 entre{' '}
            <strong className="text-slate-900 dark:text-white">{mc.ci90GoalsLow} et {mc.ci90GoalsHigh} buts</strong>).{' '}
            {homeShortName} garde sa cage inviolée dans{' '}
            <strong className="text-slate-900 dark:text-white">{mc.cleanSheetHomeProb.toFixed(0)}%</strong> des cas contre{' '}
            <strong className="text-slate-900 dark:text-white">{mc.cleanSheetAwayProb.toFixed(0)}%</strong> pour {awayShortName}.
          </p>
        </div>
      )}
    </div>
  );
};
