import { useCallback, useEffect, useState } from 'react';

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(navigator.userAgent);
  return coarse || mobileUa;
}

export function useMobileLandscape() {
  const [isMobile] = useState<boolean>(() => detectMobileDevice());
  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : false
  );
  // Default mobile devices to horizontal landscape orientation automatically
  const [forceVirtualLandscape, setForceVirtualLandscape] = useState<boolean>(() => detectMobileDevice());

  useEffect(() => {
    const updateOrientation = () => {
      setIsPortrait(window.innerHeight > window.innerWidth);
    };

    updateOrientation();
    window.addEventListener('resize', updateOrientation);
    window.addEventListener('orientationchange', updateOrientation);
    screen.orientation?.addEventListener?.('change', updateOrientation);

    return () => {
      window.removeEventListener('resize', updateOrientation);
      window.removeEventListener('orientationchange', updateOrientation);
      screen.orientation?.removeEventListener?.('change', updateOrientation);
    };
  }, []);

  const requestNativeLandscape = useCallback(async () => {
    if (!isMobile) return;
    setForceVirtualLandscape(true);
    try {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      if (!document.fullscreenElement) {
        if (typeof docEl.requestFullscreen === 'function') {
          await docEl.requestFullscreen().catch(() => {});
        } else if (typeof docEl.webkitRequestFullscreen === 'function') {
          await docEl.webkitRequestFullscreen().catch(() => {});
        }
      }
      const orientation = screen.orientation as ScreenOrientation & {
        lock?: (type: string) => Promise<void>;
      };
      if (orientation && typeof orientation.lock === 'function') {
        await orientation.lock('landscape').catch(() => {});
      }
    } catch {
      // iOS Safari / embedded webviews fall back seamlessly to virtualLandscape CSS rotation
    }
  }, [isMobile]);

  const toggleVirtualLandscape = useCallback(async () => {
    if (!isPortrait) {
      await requestNativeLandscape();
      return;
    }
    setForceVirtualLandscape((prev) => {
      const next = !prev;
      if (next) {
        void requestNativeLandscape();
      }
      return next;
    });
  }, [isPortrait, requestNativeLandscape]);

  const virtualLandscapeActive = isMobile && isPortrait && forceVirtualLandscape;

  return {
    isMobile,
    isPortrait,
    virtualLandscapeActive,
    forceVirtualLandscape,
    requestNativeLandscape,
    toggleVirtualLandscape,
  };
}
