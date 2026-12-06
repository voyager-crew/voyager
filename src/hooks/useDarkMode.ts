import React, { useCallback, useEffect, useState } from 'react';

/** Resolve the initial dark mode preference without mutating storage. */
export function resolveInitialDarkMode(): boolean {
  const saved = localStorage.getItem('darkMode');
  if (saved !== null) {
    return saved === 'true';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Synchronously apply `.dark` before async entry bootstrap (e.g. language load)
 * so dark-mode users never see a light-background flash on open.
 */
export function applyInitialDarkMode(): boolean {
  const dark = resolveInitialDarkMode();
  document.documentElement.classList.toggle('dark', dark);
  return dark;
}

export function useDarkMode() {
  const [isDark, setIsDark] = useState(resolveInitialDarkMode);

  useEffect(() => {
    // Apply dark class to document. Only an explicit pick is saved, or the system
    // preference would stop applying after the first render.
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  // Listen for system preference changes
  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      // Only auto-switch if user hasn't set a preference
      const saved = localStorage.getItem('darkMode');
      if (saved === null) {
        setIsDark(e.matches);
      }
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  const toggleDarkMode = useCallback(
    (event?: React.MouseEvent) => {
      const newIsDark = !isDark;

      const applyTheme = () => {
        document.documentElement.classList.toggle('dark', newIsDark);
        localStorage.setItem('darkMode', String(newIsDark));
        setIsDark(newIsDark);
      };

      // Skip animation if no event, no View Transition API, or user prefers reduced motion
      const startViewTransition = (
        document as { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }
      ).startViewTransition;
      if (
        !event ||
        !startViewTransition ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        applyTheme();
        return;
      }

      // Keyboard activation reports (0, 0); originate from the button center instead of the top-left corner.
      let x = event.clientX;
      let y = event.clientY;
      if (x === 0 && y === 0 && event.currentTarget instanceof Element) {
        const rect = event.currentTarget.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      }
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y),
      );

      const transition = startViewTransition.call(document, applyTheme);

      transition.ready.then(() => {
        document.documentElement.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${endRadius}px at ${x}px ${y}px)`],
          },
          {
            duration: 500,
            easing: 'ease-in-out',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      });
    },
    [isDark],
  );

  return { isDark, toggleDarkMode };
}
