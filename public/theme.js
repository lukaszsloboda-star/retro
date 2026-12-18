'use strict';
// light / dark mode: remembered in this browser; until chosen it follows the system setting
(() => {
  const root = document.documentElement;
  const get = () => { try { return localStorage.getItem('retro:theme'); } catch { return null; } };
  const saved = get();
  if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
  const current = () => root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const label = (b) => { const d = current() === 'dark'; b.textContent = d ? '☀' : '☾'; b.title = d ? 'Tryb jasny' : 'Tryb ciemny'; b.setAttribute('aria-label', b.title); };
  window.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
      label(b);
      b.addEventListener('click', () => {
        root.dataset.theme = current() === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('retro:theme', root.dataset.theme); } catch {}
        document.querySelectorAll('[data-theme-toggle]').forEach(label);
      });
    });
  });
})();
