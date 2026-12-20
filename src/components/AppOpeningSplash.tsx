import React, { useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { AppLanguage } from '../types';
import { FalconLogo } from './FalconLogo';
import { createFalconLogo3DScene } from './falconLogo3DScene';

interface AppOpeningSplashProps {
  onComplete: () => void;
  companyName?: string;
  companyTagline?: string;
  language?: AppLanguage;
}

export const AppOpeningSplash: React.FC<AppOpeningSplashProps> = ({
  onComplete,
  companyName = 'Falcon Rod Maker',
  companyTagline = 'Fan Accessories • Gujrat',
  language = 'en'
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const onCompleteRef = useRef(onComplete);
  const exitingRef = useRef(false);

  const [exiting, setExiting] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const triggerExit = () => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setExiting(true);
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 360);
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let controller: { dispose: () => void } | null = null;
    let fallbackTimer: number | null = null;

    try {
      controller = createFalconLogo3DScene({
        container,
        reducedMotion: prefersReduced,
        onProgress: (p) => {
          if (progressBarRef.current) {
            progressBarRef.current.style.transform = `scaleX(${Math.max(0.02, p)})`;
          }
        },
        onTimelineComplete: () => {
          triggerExit();
        }
      });
    } catch {
      setWebglFailed(true);
      fallbackTimer = window.setTimeout(() => {
        triggerExit();
      }, prefersReduced ? 650 : 1200);
    }

    // Hard safety cap so login screen is never blocked on slow devices
    const safetyTimer = window.setTimeout(() => {
      triggerExit();
    }, prefersReduced ? 1500 : 3800);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerExit();
      }
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      window.removeEventListener('keydown', handleKey);
      window.clearTimeout(safetyTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      if (controller) controller.dispose();
    };
  }, []);

  return (
    <div
      id="app-opening-splash"
      role="button"
      tabIndex={0}
      aria-label={language === 'ur' ? 'لاگ ان پر جانے کے لیے ٹچ کریں' : 'Tap to skip intro and open login'}
      onClick={triggerExit}
      className={`fixed inset-0 z-[9999] overflow-hidden bg-[#070b14] text-white select-none cursor-pointer transition-opacity duration-300 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Dedicated Isolated Full-Viewport WebGL Mount */}
      <div
        ref={mountRef}
        aria-hidden="true"
        className="absolute inset-0 w-full h-full"
      />

      {/* Graceful Static 2D Fallback only if WebGL is unavailable */}
      {webglFailed && (
        <div className="absolute inset-0 flex items-center justify-center pb-20">
          <FalconLogo variant="emblem" size={140} />
        </div>
      )}

      {/* Clean Minimal Bottom Brand Overlay (unobstructed 3D center, zero backdrop-blur) */}
      <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center justify-end px-6 pb-8 sm:pb-10 pointer-events-none">
        <h1 className="font-serif font-black text-2xl sm:text-4xl tracking-tight text-white text-center leading-tight">
          {companyName}
        </h1>
        <p className="mt-1 font-mono text-[11px] sm:text-xs font-bold uppercase tracking-[0.22em] text-amber-400 text-center">
          {companyTagline}
        </p>

        {/* Smooth Linear Intro Progress Rail */}
        <div className="mt-5 w-48 sm:w-56 h-[2px] rounded-full bg-slate-800 overflow-hidden">
          <div
            ref={progressBarRef}
            className="h-full w-full origin-left scale-x-0 rounded-full bg-gradient-to-r from-amber-600 via-amber-400 to-yellow-200 transition-transform duration-75"
          />
        </div>

        <div className="mt-3 flex items-center gap-3 text-[11px] font-mono text-slate-400 tracking-wider uppercase">
          <span>
            {language === 'ur' ? 'لاگ ان کھل رہا ہے' : 'Industrial POS & ERP'}
          </span>
          <span className="text-slate-600">·</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerExit();
            }}
            className="pointer-events-auto inline-flex items-center gap-0.5 text-amber-300 hover:text-amber-200 font-bold cursor-pointer"
          >
            <span>{language === 'ur' ? 'آگے بڑھیں' : 'Skip'}</span>
            <ChevronRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};
