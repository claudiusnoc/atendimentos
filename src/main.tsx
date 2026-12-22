import { RowRemovalDialog } from "@/components/ui/base-alert-dialog";
import React from "react";
import { createPortal } from "react-dom";
import './dropdowns';
import { createRoot } from "react-dom/client";
import { EyeTracker } from "@/components/ui/EyeTracker";
import GlassFolder from "@/components/ui/glass-folder-cards";
import { TextScanner } from "@/components/ui/animated-text-10";
import { InstallApp } from "@/components/ui/install-app";
import { RegionCode, type Entrada } from "@/components/ui/region-code";

const REGIONS = ["BH", "METRO", "OESTE", "NORTE/LESTE", "SUL", "ZONA DA MATA"] as const;
type Region = (typeof REGIONS)[number];
type Attendance = { site: string; status?: string; priority?: string };
type RegionalReports = Partial<Record<Region, Attendance[]>>;
// Movimento da pasta (folha.js).
type Folha = { tirar(region: Region): void; soltar(): void; quieta(): Promise<void> };
// Códigos por região (app.js).
type AcessoRegional = {
  readonly pronto: Promise<void>;
  liberada(region: Region): boolean;
  entrar(region: Region, code: string): Promise<Entrada>;
  abrir(region: Region): boolean;
};
declare global { interface Window { regionalReports?: () => Promise<RegionalReports>; folha?: Folha; acessoRegional?: AcessoRegional } }
const SAME_CODE: Partial<Record<Region, Region>> = { BH: "METRO", METRO: "BH" };
const folderOf = (region: Region) => document.querySelector<HTMLElement>(`.regional-option[data-region="${region}"]`);

// Imagens prontas (scripts/generate-folder-art.mjs): a pasta pinta junto com a tela.
const REGION_VISUALS: Record<Region, { image: string }> = {
  BH: { image: "/public/folder-art/bh.webp" },
  METRO: { image: "/public/folder-art/metro.webp" },
  OESTE: { image: "/public/folder-art/oeste.webp" },
  "NORTE/LESTE": { image: "/public/folder-art/norte-leste.webp" },
  SUL: { image: "/public/folder-art/sul.webp" },
  "ZONA DA MATA": { image: "/public/folder-art/zona-da-mata.webp" },
};

function computeFolderWidth(vw: number, vh: number): number {
  if (vw <= 600) {
    return Math.round(Math.max(126, Math.min(176, vw * 0.4)));
  }
  if (vw < 960) {
    const usable = Math.min(vw - 64, 620) - 36;
    return Math.round(Math.max(176, Math.min(240, usable / 2)));
  }
  const byWidth = (Math.min(vw - 96, 980) - 88) / 3;
  const byHeight = (vh - 230) / 2.15;
  return Math.round(Math.max(196, Math.min(252, byWidth, byHeight)));
}

function RegionalSelection() {
  const [folderWidth, setFolderWidth] = React.useState(() =>
    typeof window === "undefined" ? 240 : computeFolderWidth(window.innerWidth, window.innerHeight)
  );
  React.useEffect(() => {
    const fit = () => setFolderWidth(computeFolderWidth(window.innerWidth, window.innerHeight));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const choosing = React.useRef(false);
  const folderClickAudio = React.useRef<HTMLAudioElement | null>(null);
  const [reports, setReports] = React.useState<RegionalReports | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [opened, setOpened] = React.useState<string | null>(null);
  const [entering, setEntering] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState("Carregando estações…");
  // O código que falta: pedido na pasta ou, com o relatório aberto, no seletor de região.
  const [asking, setAsking] = React.useState<{ region: Region; onFolders: boolean } | null>(null);
  const sessionsRead = React.useRef(false);
  const isClaro = document.body.dataset.viewerMode === "claro";
  React.useEffect(() => {
    const audio = new Audio("/public/folder-click.mp3");
    audio.preload = "auto";
    audio.volume = 0.2;
    folderClickAudio.current = audio;
    return () => { audio.pause(); folderClickAudio.current = null; };
  }, []);
  React.useEffect(() => {
    let active = true;
    let requestId = 0;
    const dialog = document.getElementById("region-setup-dialog")!;
    async function load() {
      const id = ++requestId;
      // As pastas voltaram por outro motivo (sessão encerrada): o pedido feito no relatório não vale mais.
      setAsking(current => current && !current.onFolders ? null : current);
      void window.acessoRegional?.pronto.then(() => { sessionsRead.current = true; });
      if (!dialog.hasAttribute("open")) { choosing.current = false; setEntering(null); setOpened(null); return; }
      setFailed(false);
      try {
        if (!window.regionalReports) throw new Error("Consulta indisponível");
        const result = await window.regionalReports();
        // Redesenhar as pastas no meio do movimento cortaria a animação.
        await window.folha?.quieta();
        if (active && id === requestId) { setReports(result); setStatus("Relatórios regionais atualizados."); }
      } catch {
        if (active && id === requestId) { setFailed(true); setStatus("Não foi possível consultar os relatórios. Você ainda pode acessar a regional."); }
      }
    }
    const observer = new MutationObserver(load);
    observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
    void load();
    const ask = (event: Event) => {
      const region = (event as CustomEvent<{ region: Region }>).detail?.region;
      if (!REGIONS.includes(region)) return;
      event.preventDefault();
      const message = document.getElementById("region-setup-message");
      if (message) message.textContent = "";
      setAsking({ region, onFolders: dialog.hasAttribute("open") });
    };
    window.addEventListener("tempest:pedir-codigo", ask);
    return () => { active = false; observer.disconnect(); window.removeEventListener("tempest:pedir-codigo", ask); };
  }, []);
  async function pick(region: Region) {
    if (choosing.current) return;
    const access = window.acessoRegional;
    if (access && !access.liberada(region) && !sessionsRead.current) {
      // Primeiro instante do app: o código pode já estar guardado e ainda não ter sido lido.
      choosing.current = true;
      await Promise.race([access.pronto, new Promise(resolve => setTimeout(resolve, 600))]);
      choosing.current = false;
    }
    if (access && !access.liberada(region)) setAsking({ region, onFolders: true });
    else choose(region);
  }
  function giveUp() {
    if (!asking) return;
    setAsking(null);
    const back = asking.onFolders ? folderOf(asking.region)?.querySelector<HTMLElement>("button[aria-expanded]") : document.getElementById("region-trigger");
    back?.focus({ preventScroll: true });
  }
  function enterRegion() {
    if (!asking) return;
    setAsking(null);
    if (asking.onFolders) choose(asking.region);
    else window.acessoRegional?.abrir(asking.region);
  }
  function choose(region: Region) {
    if (choosing.current) return;
    choosing.current = true;
    if (folderClickAudio.current) {
      folderClickAudio.current.currentTime = 0;
      void folderClickAudio.current.play().catch(() => {});
    }
    setOpened(region);
    setEntering(region);
    // Os atendimentos saem da pasta já no clique, enquanto os dados carregam; a folha cresce deles.
    window.folha?.tirar(region);
    const radio = document.querySelector<HTMLInputElement>(`input[name="account-region"][value="${region}"]`);
    if (radio) radio.checked = true;
    document.querySelector<HTMLButtonElement>("#confirm-account-region")?.click();
    setTimeout(() => {
      if (document.querySelector("#region-setup-dialog[open]")) {
        choosing.current = false;
        setEntering(null);
        // Escolha recusada (há um aviso na tela): a pasta se fecha.
        if (document.querySelector("#region-setup-message")?.textContent) { setOpened(null); window.folha?.soltar(); }
      }
    }, 1800);
  }
  return (
    <div className="regional-content" aria-busy={!!entering}>
      <div className="regional-logos">
        <img className="regional-logo" src="/eqs_engenharia_logo.jpg" alt="EQS Engenharia" />
        {isClaro && (
          <>
            <span className="regional-logo-divider" aria-hidden="true" />
            <img className="regional-logo regional-logo--claro" src="/public/claro-logo.png" alt="Claro" />
          </>
        )}
      </div>
      <h1 className="regional-title">
        <TextScanner text="Tempest Vision" inkColor="var(--regional-title-ink, #39444f)" accentColor="#b42331" />
      </h1>
      <h2 id="region-setup-title" className="sr-only">Selecione a regional</h2>
      <div className="regional-folders">
        {REGIONS.map((region) => {
          const rows = reports?.[region] || [];
          const visual = REGION_VISUALS[region];
          return (
            <div key={region} className="regional-option" data-region={region} data-selected={entering === region || undefined}>
              <GlassFolder
                className="regional-folder"
                // o componente guarda os arquivos na montagem: remonta quando os atendimentos chegam ou mudam
                key={region + JSON.stringify(rows)}
                open={opened === region}
                label={region}
                meta={reports ? `${rows.length} ${rows.length === 1 ? "atendimento" : "atendimentos"}` : failed ? "Consulta indisponível" : "Carregando…"}
                image={visual.image}
                action="none"
                width={folderWidth}
                appear={false}
                files={rows.map(row => ({
                  name: row.site,
                  meta: row.priority || "Sem prioridade",
                  description: row.status || "Atendimento registrado",
                  className: `gf-sheet--${(row.priority || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")}`,
                }))}
                onOpenChange={open => { if (open) void pick(region); else if (!choosing.current) setOpened(null); }}
                onFileSelect={() => void pick(region)}
              />
            </div>
          );
        })}
      </div>
      <InstallApp />
      <p className="sr-only" role="status">{entering ? "Preparando relatório…" : status}</p>
      {asking && createPortal(
        <RegionCode
          key={asking.region}
          region={asking.region}
          shared={SAME_CODE[asking.region]}
          folder={() => asking.onFolders ? folderOf(asking.region) : null}
          unlocked={window.acessoRegional!.pronto.then(() => window.acessoRegional!.liberada(asking.region))}
          enter={code => window.acessoRegional!.entrar(asking.region, code)}
          onDone={enterRegion}
          onGiveUp={giveUp}
        />, document.body)}
    </div>
  );
}
createRoot(document.getElementById("regional-react-root")!).render(<RegionalSelection />);

const isClaroViewer = document.body.dataset.viewerMode === "claro";
const avatar = document.getElementById("supervisor-eyes");
if (avatar) createRoot(avatar).render(<EyeTracker />);

const removalRoot = document.getElementById("row-removal-root");
if (!isClaroViewer && removalRoot) createRoot(removalRoot).render(<RowRemovalDialog />);
