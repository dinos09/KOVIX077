import React from 'react';
import { Check, Clock } from 'lucide-react';
import { MatchTimezone, TIMEZONE_CONFIGS, useTimezone } from '../context/TimezoneContext';

interface TimezoneControlProps {
  compact?: boolean;
  inline?: boolean;
}

export const TimezoneControl: React.FC<TimezoneControlProps> = ({
  compact = false,
  inline = false,
}) => {
  const { timezone, setTimezone, formatMatchDateTime } = useTimezone();
  const isBenin = timezone === 'benin';

  if (inline) {
    return (
      <div
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-[#0D1628] border border-slate-300 dark:border-emerald-200/15"
        role="group"
        aria-label="Fuseau horaire des matchs"
      >
        <Clock className="w-4 h-4 text-neon-green ml-2 mr-1 shrink-0 hidden sm:inline" aria-hidden="true" />
        {(['benin', 'togo'] as MatchTimezone[]).map((id) => {
          const cfg = TIMEZONE_CONFIGS[id];
          const active = timezone === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTimezone(id)}
              aria-pressed={active}
              className={`px-3 py-1.5 rounded-lg text-[13px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#00A859] dark:bg-[#00FF85] text-white dark:text-[#07120D] shadow-sm'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cfg.country} ({cfg.offsetLabel})
            </button>
          );
        })}
      </div>
    );
  }

  if (compact) {
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-mono font-bold uppercase tracking-[0.08em] text-muted-ink">
          <Clock className="w-3.5 h-3.5 text-neon-green shrink-0" aria-hidden="true" />
          <span>Heure des matchs</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/80 dark:bg-[#0D1628] border border-slate-300 dark:border-emerald-200/15">
          {(['benin', 'togo'] as MatchTimezone[]).map((id) => {
            const cfg = TIMEZONE_CONFIGS[id];
            const active = timezone === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTimezone(id)}
                aria-pressed={active}
                className={`inline-flex flex-col items-center justify-center py-1.5 px-2 rounded-lg text-[13px] leading-tight font-bold transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#00A859] dark:bg-[#00FF85] text-white dark:text-[#07120D] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span>{cfg.country}</span>
                <span className={`text-[10px] font-mono ${active ? 'opacity-90' : 'text-muted-ink'}`}>
                  {cfg.offsetLabel}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const exampleUtcDate = '2026-12-26';
  const exampleUtcTime = '15:00';
  const preview = formatMatchDateTime(exampleUtcDate, exampleUtcTime);

  return (
    <div className="bg-white dark:bg-[#0B1220] border border-slate-200 dark:border-sky-200/15 rounded-xl p-5 sm:p-6 space-y-5 card-3d">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-[14px] font-mono uppercase tracking-[0.06em] font-bold text-neon-green">
            <Clock className="w-4 h-4" aria-hidden="true" />
            <span>Fuseau horaire des matchs</span>
          </div>
          <h2 className="typo-h2 text-heading-gradient">
            Heure du Bénin &amp; Heure du Togo
          </h2>
          <p className="typo-body max-w-xl">
            Les matchs arrivent en <strong>UTC / GMT</strong> (même heure que le <strong>Togo</strong>).
            Le <strong>Bénin</strong> est à <strong>UTC+1</strong> (+1 heure). Choisissez votre pays pour convertir
            automatiquement toutes les heures de matchs du site.
          </p>
        </div>

        <div className="rounded-xl bg-slate-100 dark:bg-[#070C17] border border-slate-200 dark:border-emerald-200/15 px-4 py-3 shrink-0 text-center">
          <div className="text-[11px] font-mono uppercase tracking-[0.08em] text-muted-ink">
            Exemple 15:00 GMT
          </div>
          <div className="font-mono text-lg font-extrabold text-neon-green tabular-nums mt-0.5">
            {preview.time} {preview.zoneShort}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {(['benin', 'togo'] as MatchTimezone[]).map((id) => {
          const cfg = TIMEZONE_CONFIGS[id];
          const active = timezone === id;
          const exampleTime = id === 'benin' ? '16:00' : '15:00';
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTimezone(id)}
              aria-pressed={active}
              className={`text-left rounded-xl p-4 border-2 transition-all cursor-pointer space-y-2.5 ${
                active
                  ? 'border-[#16A34A] dark:border-[#00FF85] bg-emerald-50/70 dark:bg-[#082218]/70 shadow-sm'
                  : 'border-slate-200 dark:border-sky-200/15 bg-slate-50 dark:bg-[#080E1B] hover:border-emerald-400/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-display text-base font-extrabold text-[var(--text-primary)]">
                  Heure du {cfg.country}{' '}
                  <span className="font-mono text-sm text-neon-green">({cfg.offsetLabel})</span>
                </div>
                {active && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#16A34A] dark:bg-[#00FF85] text-white dark:text-[#07120D] text-xs font-extrabold">
                    <Check className="w-3.5 h-3.5" />
                    Actif
                  </span>
                )}
              </div>
              <p className="text-xs sm:text-sm text-secondary-ink">
                {id === 'benin'
                  ? 'Africa/Porto-Novo · +1 h par rapport au Togo et à l’heure GMT.'
                  : 'Africa/Lomé · Heure GMT / UTC universelle.'}
              </p>
              <div className="font-mono text-sm font-bold text-[var(--text-primary)]">
                Un match à 15:00 GMT s’affiche à{' '}
                <span className="text-accent-gold">{exampleTime}</span>
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-xs text-muted-ink">
        Affichage actuel : <strong className="text-[var(--text-primary)]">{isBenin ? 'Bénin (UTC+1)' : 'Togo (GMT)'}</strong> ·
        Les matchs joués tard le soir (ex. 23:30 GMT) passent automatiquement au lendemain (00:30) en heure du Bénin.
      </p>
    </div>
  );
};
