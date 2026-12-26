import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'sidebar' }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [guideTab, setGuideTab] = useState<'android' | 'ios'>('android');
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (isIOS) {
      setGuideTab('ios');
    } else if (isAndroid) {
      setGuideTab('android');
    }
  }, [isIOS, isAndroid]);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  const handleInstallClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await install();
        if (!accepted) {
          return;
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setGuideTab(isIOS ? 'ios' : 'android');
    setShowGuide(true);
  };

  if (variant === 'sidebar') {
    if (isInstalled) {
      return null;
    }

    return (
      <>
        <button
          type="button"
          onClick={() => void handleInstallClick()}
          disabled={installing}
          className="btn-3d btn-3d-emerald btn-3d-sm w-full flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-xl text-[15px] font-bold cursor-pointer disabled:opacity-60"
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>{installing ? 'Installation...' : 'Installer l’application'}</span>
        </button>

        {showGuide && (
          <InstallGuideModal
            tab={guideTab}
            onTabChange={setGuideTab}
            onClose={() => setShowGuide(false)}
          />
        )}
      </>
    );
  }

  // Settings card variant
  return (
    <>
      <div className="bg-white dark:bg-[#0B1220] border border-slate-200 dark:border-emerald-200/15 rounded-xl p-5 sm:p-6 space-y-4 shadow-sm dark:shadow-none">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <img
              src="/pwa-192x192.png"
              alt="Icône KOVIX07"
              width={48}
              height={48}
              className="w-12 h-12 rounded-xl border border-emerald-400/30 shrink-0"
            />
            <div className="space-y-1">
              <h2 className="typo-h3 text-[var(--text-primary)] flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-neon-green shrink-0" />
                <span>Installer KOVIX07 sur téléphone</span>
              </h2>
              <p className="text-[15px] text-secondary-ink">
                Ajoutez KOVIX07 à votre écran d’accueil Android ou iPhone pour un lancement instantané en plein écran.
              </p>
            </div>
          </div>

          {isInstalled ? (
            <span className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85] text-[15px] font-bold shrink-0">
              <CheckCircle2 className="w-5 h-5" />
              <span>Application installée</span>
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                disabled={installing}
                className="btn-3d btn-3d-emerald btn-3d-sm typo-btn inline-flex items-center gap-2 px-5 py-3 rounded-xl cursor-pointer disabled:opacity-60"
              >
                <Download className="w-5 h-5" />
                <span>
                  {isInstallable
                    ? installing
                      ? 'Installation...'
                      : 'Installer maintenant'
                    : isIOS
                    ? 'Guide iPhone'
                    : 'Installer / Guide'}
                </span>
              </button>
            </div>
          )}
        </div>

        {!isInstalled && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-emerald-200/10">
            <button
              type="button"
              onClick={() => {
                setGuideTab('android');
                setShowGuide(true);
              }}
              className="px-3.5 py-2 rounded-lg text-sm font-semibold bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.1] cursor-pointer"
            >
              Instructions Android
            </button>
            <button
              type="button"
              onClick={() => {
                setGuideTab('ios');
                setShowGuide(true);
              }}
              className="px-3.5 py-2 rounded-lg text-sm font-semibold bg-slate-100 text-slate-800 hover:bg-slate-200 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.1] cursor-pointer"
            >
              Instructions iPhone / iPad
            </button>
          </div>
        )}
      </div>

      {showGuide && (
        <InstallGuideModal
          tab={guideTab}
          onTabChange={setGuideTab}
          onClose={() => setShowGuide(false)}
        />
      )}
    </>
  );
};

interface InstallGuideModalProps {
  tab: 'android' | 'ios';
  onTabChange: (tab: 'android' | 'ios') => void;
  onClose: () => void;
}

const InstallGuideModal: React.FC<InstallGuideModalProps> = ({ tab, onTabChange, onClose }) => {
  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/75 dark:bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-guide-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0B1220] border border-slate-200 dark:border-emerald-200/20 p-6 space-y-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="Logo KOVIX07"
              width={44}
              height={44}
              className="w-11 h-11 rounded-xl border border-emerald-400/30 shrink-0"
            />
            <div>
              <h3 id="pwa-guide-title" className="text-lg font-display font-bold text-[var(--text-primary)]">
                Installer KOVIX07
              </h3>
              <p className="text-sm text-secondary-ink">Accès direct depuis l’écran d’accueil</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1.5 rounded-lg text-secondary-ink hover:bg-slate-100 dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#070C17] border border-slate-200 dark:border-emerald-200/12">
          <button
            type="button"
            onClick={() => onTabChange('android')}
            className={`py-2 px-3 rounded-lg text-sm font-bold cursor-pointer transition-colors ${
              tab === 'android'
                ? 'bg-[#00A859] text-white dark:bg-[#00FF85] dark:text-[#07120D]'
                : 'text-secondary-ink hover:text-[var(--text-primary)]'
            }`}
          >
            Android
          </button>
          <button
            type="button"
            onClick={() => onTabChange('ios')}
            className={`py-2 px-3 rounded-lg text-sm font-bold cursor-pointer transition-colors ${
              tab === 'ios'
                ? 'bg-[#00A859] text-white dark:bg-[#00FF85] dark:text-[#07120D]'
                : 'text-secondary-ink hover:text-[var(--text-primary)]'
            }`}
          >
            iPhone / iPad
          </button>
        </div>

        {tab === 'ios' ? (
          <ol className="space-y-3 text-[15px] text-[var(--text-primary)]">
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85] font-mono text-sm font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <span>
                Ouvrez KOVIX07 dans <strong>Safari</strong> (requis sur iPhone/iPad).
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85] font-mono text-sm font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Appuyez sur le bouton <strong>Partager</strong>
                <Share className="w-4 h-4 text-neon-green inline" aria-hidden="true" />
                en bas de l’écran.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85] font-mono text-sm font-bold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Faites défiler et choisissez <strong>Sur l’écran d’accueil</strong>
                <PlusSquare className="w-4 h-4 text-accent-gold inline" aria-hidden="true" />
                puis <strong>Ajouter</strong>.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="space-y-3 text-[15px] text-[var(--text-primary)]">
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85] font-mono text-sm font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <span>
                Ouvrez KOVIX07 dans <strong>Google Chrome</strong> (hors fenêtre d’aperçu).
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85] font-mono text-sm font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <span>
                Appuyez sur le menu <strong>⋮</strong> en haut à droite du navigateur.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <span className="w-6 h-6 rounded-full bg-emerald-100 text-[#007A40] dark:bg-[#00FF85]/15 dark:text-[#00FF85] font-mono text-sm font-bold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <span>
                Sélectionnez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.
              </span>
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="btn-3d btn-3d-navy btn-3d-sm w-full py-2.5 px-4 rounded-xl text-[15px] font-bold cursor-pointer"
        >
          Fermer
        </button>
      </div>
    </div>
  );
};
