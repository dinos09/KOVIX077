import React from 'react';
import { BarChart3, Radar, Table2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar as RechartsRadar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../context/ThemeContext';

export type ComparisonViewMode = 'chart' | 'table';
export type DuelViewMode = 'bars' | 'radar' | 'table';

interface ViewModeToggleProps {
  mode: ComparisonViewMode;
  onChange: (mode: ComparisonViewMode) => void;
  chartLabel?: string;
  tableLabel?: string;
}

export const ViewModeToggle: React.FC<ViewModeToggleProps> = ({
  mode,
  onChange,
  chartLabel = 'Graphique',
  tableLabel = 'Tableau',
}) => (
  <div
    role="tablist"
    aria-label="Mode d’affichage de la comparaison"
    className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#070C17] border border-slate-200 dark:border-sky-200/15 shrink-0"
  >
    <button
      type="button"
      role="tab"
      aria-selected={mode === 'chart'}
      onClick={() => onChange('chart')}
      className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
        mode === 'chart'
          ? 'bg-[#16A34A] text-white shadow-sm dark:bg-[#00FF85] dark:text-[#04140D]'
          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
      }`}
    >
      <BarChart3 className="w-4 h-4 shrink-0" />
      <span>{chartLabel}</span>
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={mode === 'table'}
      onClick={() => onChange('table')}
      className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
        mode === 'table'
          ? 'bg-[#16A34A] text-white shadow-sm dark:bg-[#00FF85] dark:text-[#04140D]'
          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
      }`}
    >
      <Table2 className="w-4 h-4 shrink-0" />
      <span>{tableLabel}</span>
    </button>
  </div>
);

interface DuelViewModeToggleProps {
  mode: DuelViewMode;
  onChange: (mode: DuelViewMode) => void;
}

export const DuelViewModeToggle: React.FC<DuelViewModeToggleProps> = ({ mode, onChange }) => (
  <div
    role="tablist"
    aria-label="Mode d’affichage des statistiques comparées"
    className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#070C17] border border-slate-200 dark:border-sky-200/15 shrink-0"
  >
    {[
      { id: 'bars' as const, label: 'Barres', Icon: BarChart3 },
      { id: 'radar' as const, label: 'Radar', Icon: Radar },
      { id: 'table' as const, label: 'Tableau', Icon: Table2 },
    ].map(({ id, label, Icon }) => {
      const active = mode === id;
      return (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(id)}
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] rounded-lg text-[13px] font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
            active
              ? 'bg-[#16A34A] text-white shadow-sm dark:bg-[#00FF85] dark:text-[#04140D]'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          }`}
        >
          <Icon className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </button>
      );
    })}
  </div>
);

export interface ComparisonBarItem {
  id: string;
  label: string;
  homeVal: number;
  awayVal: number;
  homeDisplay?: string;
  awayDisplay?: string;
  homeSub?: string;
  awaySub?: string;
  suffix?: string;
  higherIsBetter?: boolean;
}

interface DualComparisonBarListProps {
  items: ComparisonBarItem[];
  homeName: string;
  awayName: string;
}

export const DualComparisonBarList: React.FC<DualComparisonBarListProps> = ({
  items,
  homeName,
  awayName,
}) => (
  <div className="space-y-4">
    <div className="flex items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-sky-200/10 text-[13px] font-bold">
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-2.5 h-2.5 rounded-sm bg-[#16A34A] dark:bg-[#00FF85] shrink-0" aria-hidden="true" />
        <span className="text-slate-900 dark:text-white truncate">{homeName}</span>
      </div>
      <div className="flex items-center gap-2 min-w-0 justify-end">
        <span className="text-slate-900 dark:text-white truncate">{awayName}</span>
        <span className="w-2.5 h-2.5 rounded-sm bg-[#D97706] dark:bg-[#D4AF37] shrink-0" aria-hidden="true" />
      </div>
    </div>

    <div className="space-y-4">
      {items.map((item) => {
        const safeHome = Math.max(0, Number.isFinite(item.homeVal) ? item.homeVal : 0);
        const safeAway = Math.max(0, Number.isFinite(item.awayVal) ? item.awayVal : 0);
        const total = safeHome + safeAway;
        const leftPct = total > 0 ? Math.max(6, Math.min(94, (safeHome / total) * 100)) : 50;
        const rightPct = total > 0 ? 100 - leftPct : 50;

        const homeWins =
          item.higherIsBetter === false
            ? safeHome < safeAway
            : item.higherIsBetter !== undefined
            ? safeHome > safeAway
            : safeHome > safeAway;
        const awayWins =
          item.higherIsBetter === false
            ? safeAway < safeHome
            : item.higherIsBetter !== undefined
            ? safeAway > safeHome
            : safeAway > safeHome;

        return (
          <div key={item.id} className="space-y-1.5">
            <div className="grid grid-cols-[1fr_auto_1fr] items-baseline gap-2">
              <div className="text-left min-w-0">
                <span
                  className={`font-mono tabular-nums text-[17px] sm:text-[18px] font-extrabold ${
                    homeWins
                      ? 'text-emerald-700 dark:text-[#00FF85]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {item.homeDisplay ?? `${item.homeVal}${item.suffix ?? ''}`}
                </span>
                {item.homeSub && (
                  <span className="ml-1.5 font-mono text-[12px] text-slate-500 dark:text-[#8FA69B] whitespace-nowrap">
                    {item.homeSub}
                  </span>
                )}
              </div>

              <span className="text-center text-[13px] font-semibold text-slate-600 dark:text-[#C8D9D1] px-1">
                {item.label}
              </span>

              <div className="text-right min-w-0">
                {item.awaySub && (
                  <span className="mr-1.5 font-mono text-[12px] text-slate-500 dark:text-[#8FA69B] whitespace-nowrap">
                    {item.awaySub}
                  </span>
                )}
                <span
                  className={`font-mono tabular-nums text-[17px] sm:text-[18px] font-extrabold ${
                    awayWins
                      ? 'text-amber-700 dark:text-[#FACC15]'
                      : 'text-slate-900 dark:text-white'
                  }`}
                >
                  {item.awayDisplay ?? `${item.awayVal}${item.suffix ?? ''}`}
                </span>
              </div>
            </div>

            <div className="h-2.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden flex gap-[2px]">
              <div
                className="h-full rounded-l-full bg-gradient-to-r from-[#15803D] to-[#22C55E] dark:from-[#00A859] dark:to-[#00FF85] transition-all duration-500 ease-out"
                style={{ width: `${leftPct}%` }}
              />
              <div
                className="h-full rounded-r-full bg-gradient-to-r from-[#F59E0B] to-[#D97706] dark:from-[#D4AF37] dark:to-[#FACC15] transition-all duration-500 ease-out"
                style={{ width: `${rightPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  </div>
);

interface DualComparisonTableProps {
  items: ComparisonBarItem[];
  homeName: string;
  awayName: string;
}

export const DualComparisonTable: React.FC<DualComparisonTableProps> = ({
  items,
  homeName,
  awayName,
}) => (
  <div className="overflow-x-auto">
    <table className="w-full text-left border-collapse">
      <thead>
        <tr className="border-b border-slate-200 dark:border-sky-200/12 text-[12px] sm:text-[13px] font-mono uppercase tracking-[0.06em] font-bold text-slate-600 dark:text-[#C8D9D1]">
          <th className="py-2.5 pr-3 text-left text-emerald-700 dark:text-[#00FF85]">{homeName}</th>
          <th className="py-2.5 px-2 text-center">Indicateur</th>
          <th className="py-2.5 pl-3 text-right text-amber-700 dark:text-[#FACC15]">{awayName}</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 dark:divide-sky-200/10 text-[14px] sm:text-[15px]">
        {items.map((item) => {
          const homeBetter =
            item.higherIsBetter === false
              ? item.homeVal < item.awayVal
              : item.homeVal > item.awayVal;
          const awayBetter =
            item.higherIsBetter === false
              ? item.awayVal < item.homeVal
              : item.awayVal > item.homeVal;

          return (
            <tr key={item.id}>
              <td
                className={`py-3 pr-3 font-mono tabular-nums font-bold whitespace-nowrap ${
                  homeBetter ? 'text-emerald-700 dark:text-[#00FF85]' : 'text-slate-900 dark:text-white'
                }`}
              >
                <span>{item.homeDisplay ?? `${item.homeVal}${item.suffix ?? ''}`}</span>
                {item.homeSub && (
                  <span className="block sm:inline sm:ml-1.5 text-[12px] font-normal text-slate-500 dark:text-[#8FA69B]">
                    {item.homeSub}
                  </span>
                )}
              </td>
              <td className="py-3 px-2 text-center font-medium text-slate-600 dark:text-[#C8D9D1]">
                {item.label}
              </td>
              <td
                className={`py-3 pl-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                  awayBetter ? 'text-amber-700 dark:text-[#FACC15]' : 'text-slate-900 dark:text-white'
                }`}
              >
                <span>{item.awayDisplay ?? `${item.awayVal}${item.suffix ?? ''}`}</span>
                {item.awaySub && (
                  <span className="block sm:inline sm:ml-1.5 text-[12px] font-normal text-slate-500 dark:text-[#8FA69B]">
                    {item.awaySub}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

interface DuelRadarChartProps {
  items: ComparisonBarItem[];
  homeName: string;
  awayName: string;
}

export const DuelRadarChart: React.FC<DuelRadarChartProps> = ({
  items,
  homeName,
  awayName,
}) => {
  const { isDark } = useTheme();
  const radarData = items.slice(0, 7).map((item) => {
    const maxVal = Math.max(Math.abs(item.homeVal), Math.abs(item.awayVal), 0.01);
    return {
      metric: item.label.length > 14 ? `${item.label.slice(0, 13)}…` : item.label,
      fullLabel: item.label,
      home: Math.round((Math.max(0, item.homeVal) / maxVal) * 100),
      away: Math.round((Math.max(0, item.awayVal) / maxVal) * 100),
      homeRaw: item.homeDisplay ?? `${item.homeVal}${item.suffix ?? ''}`,
      awayRaw: item.awayDisplay ?? `${item.awayVal}${item.suffix ?? ''}`,
    };
  });

  if (radarData.length < 3) {
    return <DualComparisonBarList items={items} homeName={homeName} awayName={awayName} />;
  }

  return (
    <div className="space-y-3">
      <div className="h-[290px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={radarData} outerRadius="72%">
            <PolarGrid stroke={isDark ? 'rgba(200,217,209,0.18)' : 'rgba(15,23,42,0.14)'} />
            <PolarAngleAxis
              dataKey="metric"
              tick={{ fill: isDark ? '#C8D9D1' : '#334155', fontSize: 12, fontWeight: 600 }}
            />
            <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
            <RechartsRadar
              name={homeName}
              dataKey="home"
              stroke={isDark ? '#00FF85' : '#16A34A'}
              fill={isDark ? '#00FF85' : '#16A34A'}
              fillOpacity={0.28}
              strokeWidth={2.5}
            />
            <RechartsRadar
              name={awayName}
              dataKey="away"
              stroke={isDark ? '#D4AF37' : '#D97706'}
              fill={isDark ? '#D4AF37' : '#D97706'}
              fillOpacity={0.24}
              strokeWidth={2.5}
            />
            <Legend wrapperStyle={{ fontSize: '13px', fontWeight: 700, color: isDark ? '#FFFFFF' : '#0F172A' }} />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as (typeof radarData)[number];
                return (
                  <div className="rounded-lg border border-slate-200 dark:border-sky-200/20 bg-white dark:bg-[#070C17] px-3 py-2 shadow-lg text-[13px] space-y-1">
                    <div className="font-bold text-slate-900 dark:text-white">{d.fullLabel}</div>
                    <div className="flex items-center justify-between gap-4 font-mono">
                      <span className="text-emerald-700 dark:text-[#00FF85] font-bold">{homeName}</span>
                      <span className="font-extrabold text-slate-900 dark:text-white">{d.homeRaw}</span>
                    </div>
                    <div className="flex items-center justify-between gap-4 font-mono">
                      <span className="text-amber-700 dark:text-[#FACC15] font-bold">{awayName}</span>
                      <span className="font-extrabold text-slate-900 dark:text-white">{d.awayRaw}</span>
                    </div>
                  </div>
                );
              }}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-center text-[12px] text-slate-500 dark:text-[#8FA69B]">
        Échelle normalisée par indicateur · Touchez un axe pour lire les valeurs exactes.
      </p>
    </div>
  );
};

export interface MarketOddChipItem {
  label: string;
  sublabel?: string;
  odd: number | null;
  highlight?: 'green' | 'gold' | 'neutral';
}

interface MarketOddsVisualGridProps {
  title: string;
  provider?: string;
  items: MarketOddChipItem[];
  spreadLine?: number | null;
}

export const MarketOddsVisualGrid: React.FC<MarketOddsVisualGridProps> = ({
  title,
  provider,
  items,
  spreadLine,
}) => {
  const validItems = items.filter((it) => it.odd !== null && it.odd > 1);
  if (validItems.length === 0 && (spreadLine === null || spreadLine === undefined)) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-sky-200/12 bg-slate-50 dark:bg-[#070C17] px-4 py-3 text-[14px] text-slate-600 dark:text-[#C8D9D1]">
        {title} : non cotées pour le moment.
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[13px] font-bold text-slate-700 dark:text-[#C8D9D1]">{title}</span>
        {provider && (
          <span className="text-[12px] font-mono text-slate-500 dark:text-[#8FA69B]">{provider}</span>
        )}
      </div>
      <div className={`grid gap-2.5 ${validItems.length >= 3 ? 'grid-cols-3' : validItems.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {validItems.map((item) => {
          const impliedPct = Math.min(98, Math.max(2, (100 / item.odd!)));
          const barClass =
            item.highlight === 'green'
              ? 'bg-[#16A34A] dark:bg-[#00FF85]'
              : item.highlight === 'gold'
              ? 'bg-[#D97706] dark:bg-[#D4AF37]'
              : 'bg-sky-600 dark:bg-sky-400';

          return (
            <div
              key={item.label}
              className="rounded-xl border border-slate-200 dark:border-sky-200/15 bg-slate-50 dark:bg-[#070C17] p-3 flex flex-col justify-between gap-2 min-w-0"
            >
              <div className="flex items-center justify-between gap-1 text-[12px]">
                <span className="font-bold text-slate-600 dark:text-[#C8D9D1] truncate">{item.label}</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-[#8FA69B] shrink-0">
                  {impliedPct.toFixed(0)}%
                </span>
              </div>
              <div className="font-mono tabular-nums text-[20px] sm:text-[22px] leading-none font-extrabold text-amber-700 dark:text-[#FACC15]">
                {item.odd!.toFixed(2)}
              </div>
              <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                <div
                  className={`h-full rounded-full ${barClass} transition-all duration-500`}
                  style={{ width: `${impliedPct}%` }}
                />
              </div>
              {item.sublabel && (
                <div className="text-[11px] text-slate-500 dark:text-[#8FA69B] truncate">{item.sublabel}</div>
              )}
            </div>
          );
        })}
      </div>
      {spreadLine !== null && spreadLine !== undefined && (
        <div className="flex items-center justify-between rounded-lg bg-slate-100 dark:bg-white/[0.04] px-3 py-2 text-[13px]">
          <span className="text-slate-600 dark:text-[#C8D9D1] font-medium">Ligne Handicap (Spread)</span>
          <span className="font-mono font-extrabold text-slate-900 dark:text-white">
            {spreadLine > 0 ? `+${spreadLine}` : spreadLine}
          </span>
        </div>
      )}
    </div>
  );
};

interface GroupedBarComparisonProps {
  data: Record<string, string | number>[];
  xKey: string;
  bars: { key: string; name: string; colorLight: string; colorDark: string }[];
  yUnit?: string;
  height?: number;
  maxDomain?: number;
}

export const GroupedBarComparison: React.FC<GroupedBarComparisonProps> = ({
  data,
  xKey,
  bars,
  yUnit = '',
  height = 280,
  maxDomain,
}) => {
  const { isDark } = useTheme();
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 26 }}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke={isDark ? 'rgba(200,217,209,0.12)' : 'rgba(15,23,42,0.09)'}
          />
          <XAxis
            dataKey={xKey}
            stroke={isDark ? '#C8D9D1' : '#334155'}
            fontSize={12}
            angle={-18}
            textAnchor="end"
            height={58}
            interval={0}
          />
          <YAxis
            stroke={isDark ? '#C8D9D1' : '#334155'}
            fontSize={12}
            domain={maxDomain !== undefined ? [0, maxDomain] : undefined}
            unit={yUnit}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: isDark ? '#070C17' : '#FFFFFF',
              borderColor: isDark ? 'rgba(186,230,253,0.22)' : '#CBD5E1',
              borderRadius: '10px',
              fontSize: '13px',
              color: isDark ? '#FFFFFF' : '#0F172A',
            }}
          />
          <Legend wrapperStyle={{ fontSize: '13px', color: isDark ? '#FFFFFF' : '#0F172A' }} />
          {bars.map((bar) => (
            <Bar
              key={bar.key}
              dataKey={bar.key}
              name={bar.name}
              fill={isDark ? bar.colorDark : bar.colorLight}
              radius={[5, 5, 0, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
