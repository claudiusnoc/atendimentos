(() => {
  const STORAGE_KEY = 'tempest.theme.v1';
  const button = document.getElementById('theme-toggle');
  if (!button) return;

  const colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const srLabel = button.querySelector('.sr-only');

  const readSavedTheme = () => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch { /* Storage may be blocked; keep current DOM theme. */ }
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  };

  const applyTheme = (theme, { persist = false } = {}) => {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    const dark = resolved === 'dark';
    document.documentElement.dataset.theme = resolved;
    if (colorSchemeMeta) colorSchemeMeta.content = resolved;
    if (themeColorMeta) themeColorMeta.content = dark ? '#16212b' : '#dfe5e9';
    if (persist) {
      try { localStorage.setItem(STORAGE_KEY, resolved); } catch { /* Theme still applies in memory. */ }
    }
    const label = dark ? 'Ativar modo claro' : 'Ativar modo escuro';
    button.setAttribute('aria-pressed', String(dark));
    button.setAttribute('aria-label', label);
    button.title = label;
    if (srLabel) srLabel.textContent = label;
  };

  applyTheme(readSavedTheme());

  button.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(next, { persist: true });
  });

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    if (event.newValue === 'dark' || event.newValue === 'light') {
      applyTheme(event.newValue);
    }
  });
})();
