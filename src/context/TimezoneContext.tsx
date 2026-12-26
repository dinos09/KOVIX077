import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type MatchTimezone = 'benin' | 'togo';

export interface TimezoneConfig {
  id: MatchTimezone;
  country: string;
  iana: string;
  offsetHours: number;
  offsetLabel: string;
  shortLabel: string;
  fullLabel: string;
}

export const TIMEZONE_CONFIGS: Record<MatchTimezone, TimezoneConfig> = {
  benin: {
    id: 'benin',
    country: 'Bénin',
    iana: 'Africa/Porto-Novo',
    offsetHours: 1,
    offsetLabel: 'UTC+1',
    shortLabel: 'Bénin',
    fullLabel: 'Bénin (UTC+1)',
  },
  togo: {
    id: 'togo',
    country: 'Togo',
    iana: 'Africa/Lome',
    offsetHours: 0,
    offsetLabel: 'GMT',
    shortLabel: 'Togo',
    fullLabel: 'Togo (GMT)',
  },
};

export interface FormattedMatchDateTime {
  date: string; // YYYY-MM-DD
  shortDate: string; // MM-DD
  time: string; // HH:mm
  zoneShort: string; // Bénin / Togo
  zoneFull: string; // Bénin (UTC+1) / Togo (GMT)
}

interface TimezoneContextValue {
  timezone: MatchTimezone;
  config: TimezoneConfig;
  setTimezone: (tz: MatchTimezone) => void;
  toggleTimezone: () => void;
  formatMatchDateTime: (dateYmd: string, kickoffUtc: string) => FormattedMatchDateTime;
  formatKickoffLabel: (rawKickoff: string) => string;
}

const STORAGE_KEY = 'kovix_timezone';

const TimezoneContext = createContext<TimezoneContextValue | null>(null);

function readInitialTimezone(): MatchTimezone {
  if (typeof window === 'undefined') return 'benin';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'benin' || saved === 'togo') {
      return saved;
    }
  } catch {
    // ignore storage access issues
  }
  return 'benin';
}

export function convertUtcMatchDateTime(
  dateYmd: string,
  kickoffUtc: string,
  timezone: MatchTimezone
): FormattedMatchDateTime {
  const cfg = TIMEZONE_CONFIGS[timezone];
  const cleanDate = String(dateYmd || '').trim();
  const cleanTime = String(kickoffUtc || '').trim().slice(0, 5);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(cleanDate);
  const timeOk = /^\d{2}:\d{2}$/.test(cleanTime);

  if (!dateOk || !timeOk) {
    return {
      date: cleanDate,
      shortDate: cleanDate.length >= 10 ? cleanDate.slice(5, 10) : cleanDate,
      time: cleanTime || '00:00',
      zoneShort: cfg.shortLabel,
      zoneFull: cfg.fullLabel,
    };
  }

  const utcMs = Date.parse(`${cleanDate}T${cleanTime}:00Z`);
  if (Number.isNaN(utcMs)) {
    return {
      date: cleanDate,
      shortDate: cleanDate.slice(5, 10),
      time: cleanTime,
      zoneShort: cfg.shortLabel,
      zoneFull: cfg.fullLabel,
    };
  }

  const shifted = new Date(utcMs + cfg.offsetHours * 3600 * 1000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  const nextDate = `${y}-${m}-${d}`;

  return {
    date: nextDate,
    shortDate: `${m}-${d}`,
    time: `${hh}:${mm}`,
    zoneShort: cfg.shortLabel,
    zoneFull: cfg.fullLabel,
  };
}

export function formatUtcKickoffString(rawKickoff: string, timezone: MatchTimezone): string {
  const raw = String(rawKickoff || '').trim();
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})\s*[·•-]\s*(\d{2}:\d{2})(?:\s*(?:UTC|GMT))?$/i);
  if (!match) return raw;
  const converted = convertUtcMatchDateTime(match[1], match[2], timezone);
  return `${converted.date} · ${converted.time} ${converted.zoneFull}`;
}

export const TimezoneProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [timezone, setTimezoneState] = useState<MatchTimezone>(() => readInitialTimezone());

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, timezone);
    } catch {
      // ignore storage quota errors
    }
  }, [timezone]);

  const setTimezone = useCallback((tz: MatchTimezone) => {
    setTimezoneState(tz);
  }, []);

  const toggleTimezone = useCallback(() => {
    setTimezoneState((prev) => (prev === 'benin' ? 'togo' : 'benin'));
  }, []);

  const value = useMemo<TimezoneContextValue>(() => {
    const config = TIMEZONE_CONFIGS[timezone];
    return {
      timezone,
      config,
      setTimezone,
      toggleTimezone,
      formatMatchDateTime: (dateYmd: string, kickoffUtc: string) =>
        convertUtcMatchDateTime(dateYmd, kickoffUtc, timezone),
      formatKickoffLabel: (rawKickoff: string) => formatUtcKickoffString(rawKickoff, timezone),
    };
  }, [timezone, setTimezone, toggleTimezone]);

  return <TimezoneContext.Provider value={value}>{children}</TimezoneContext.Provider>;
};

export function useTimezone() {
  const ctx = useContext(TimezoneContext);
  if (!ctx) {
    throw new Error('useTimezone must be used inside TimezoneProvider');
  }
  return ctx;
}
