import React from 'react';
import { ArrowDownToLine } from 'lucide-react';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{outcome: string}> };
declare global { interface Window { __tempestInstallPrompt: Event | null } }

export function InstallApp() {
  const [prompt, setPrompt] = React.useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    const standalone = matchMedia('(display-mode: standalone)');
    const sync = () => setInstalled(standalone.matches || !!(navigator as Navigator & {standalone?: boolean}).standalone);
    const ready = (event: Event) => { event.preventDefault(); setPrompt(event as InstallPrompt); };
    const done = () => { setInstalled(true); setPrompt(null); };
    sync();
    // Captura o beforeinstallprompt disparado cedo (antes do React montar), se houver.
    if (!prompt && window.__tempestInstallPrompt) {
      const captured = window.__tempestInstallPrompt as InstallPrompt;
      try { captured.preventDefault(); } catch {}
      setPrompt(captured);
    }
    window.addEventListener('beforeinstallprompt', ready);
    window.addEventListener('appinstalled', done);
    standalone.addEventListener('change', sync);
    return () => { window.removeEventListener('beforeinstallprompt', ready); window.removeEventListener('appinstalled', done); standalone.removeEventListener('change', sync); };
  }, []);
  async function install() {
    if (!prompt || busy) return;
    setBusy(true);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') setInstalled(true);
    } catch { /* The browser may withdraw an installation offer. Wait for a new one. */ }
    finally { setPrompt(null); setBusy(false); }
  }
  if (installed) return null;
  return <div className="install-app">
    <button className="install-app-shortcut" disabled={!prompt || busy} title={!prompt ? 'Instalação direta indisponível neste navegador' : 'Instalar Tempest Vision'} onClick={() => void install()} type="button"><ArrowDownToLine size={15} strokeWidth={1.5}/><span>Tempest Vision app</span><span className="install-app-action">{busy ? 'Instalando…' : 'Instalar'}</span></button>
  </div>;
}
