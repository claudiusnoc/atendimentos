import { RowRemovalDialog } from "@/components/ui/base-alert-dialog";
import React from "react";
import './dropdowns';
import { createRoot } from "react-dom/client";
import { EyeTracker } from "@/components/ui/EyeTracker";
import GlassFolder from "@/components/ui/glass-folder-cards";
import { TextScanner } from "@/components/ui/animated-text-10";
import { InstallApp } from "@/components/ui/install-app";
type Region = "BH" | "METRO";
type Attendance = { site: string; status?: string; priority?: string };
type RegionalReports = Record<Region, Attendance[]>;
declare global { interface Window { regionalReports?: () => Promise<RegionalReports> } }
function RegionalSelection() {
  const [folderWidth, setFolderWidth] = React.useState(300);
  React.useEffect(() => {
    const fit = () => setFolderWidth(window.innerWidth <= 600
      ? Math.min(260, window.innerWidth - 56, Math.max(130, (window.innerHeight - 290) * 340 / 652))
      : 300);
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  const choosing = React.useRef(false);
  const folderClickAudio = React.useRef<HTMLAudioElement | null>(null);
  const [transitioning, setTransitioning] = React.useState(false);
  const [reports, setReports] = React.useState<RegionalReports | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [opened, setOpened] = React.useState<string | null>(null);
  const [entering, setEntering] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState("Carregando estações…");
  const isClaro = document.body.dataset.viewerMode === "claro";
  React.useEffect(() => {
    const audio = new Audio("/public/folder-click.mp3");
    audio.preload = "auto";
    audio.volume = 0.4;
    folderClickAudio.current = audio;
    return () => { audio.pause(); folderClickAudio.current = null; };
  }, []);
  React.useEffect(() => {
    let active = true;
    let requestId = 0;
    const dialog = document.getElementById("region-setup-dialog")!;
    async function load() {
      const id = ++requestId;
      if (!dialog.hasAttribute("open")) { choosing.current = false; setEntering(null); setTransitioning(false); setOpened(null); return; }
      setReports(null);
      setFailed(false);
      try {
        if (!window.regionalReports) throw new Error("Consulta indisponível");
        const result = await window.regionalReports();
        if(active && id === requestId) { setReports(result); setStatus("Relatórios regionais atualizados."); }
      } catch { if(active && id === requestId) { setFailed(true); setStatus("Não foi possível consultar os relatórios. Você ainda pode acessar a regional."); } }
    }
    const observer = new MutationObserver(load);
    observer.observe(dialog,{attributes:true,attributeFilter:["open"]});
    void load();
    return () => {active=false;observer.disconnect();};
  }, []);
  async function choose(region: string) {
    if(choosing.current) return;
    choosing.current = true;
    if (folderClickAudio.current) {
      folderClickAudio.current.currentTime = 0;
      void folderClickAudio.current.play().catch(() => {});
    }
    setOpened(region);
    setEntering(region);
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    await new Promise(resolve => setTimeout(resolve, reducedMotion ? 0 : 450));
    if (!document.querySelector("#region-setup-dialog[open]")) return;
    setTransitioning(true);
    await new Promise(resolve => setTimeout(resolve, reducedMotion ? 0 : 350));
    if (!document.querySelector("#region-setup-dialog[open]")) return;
    const radio = document.querySelector<HTMLInputElement>(`input[name="account-region"][value="${region}"]`);
    if (radio) radio.checked = true;
    document.querySelector<HTMLButtonElement>("#confirm-account-region")?.click();
    setTimeout(() => { if(document.querySelector("#region-setup-dialog[open]")) { choosing.current = false; setEntering(null); setTransitioning(false); } },1800);
  }
  return <div className="regional-content" data-entering={transitioning ? entering || undefined : undefined} aria-busy={!!entering}><div className="regional-logos"><img className="regional-logo" src="/eqs_engenharia_logo.jpg" alt="EQS Engenharia"/>{isClaro && <><span className="regional-logo-divider" aria-hidden="true"/><img className="regional-logo regional-logo--claro" src="/public/claro-logo.png" alt="Claro"/></>}</div><h1 className="regional-title"><TextScanner text="Tempest Vision" inkColor="var(--regional-title-ink, #39444f)" accentColor="#b42331" /></h1><h2 id="region-setup-title" className="sr-only">Selecione a regional</h2><div className="regional-folders">{(["BH", "METRO"] as const).map((region, index) => <div key={region} className="regional-option" data-selected={entering===region || undefined}><GlassFolder className="regional-folder" key={region + JSON.stringify(reports?.[region] || [])} open={opened===region} label={region} meta={reports ? `${reports[region].length} ${reports[region].length === 1 ? "atendimento" : "atendimentos"}` : failed ? "Consulta indisponível" : "Carregando…"} art={index ? "ember" : "aurora"} seed={index ? 11 : 3} action="none" width={folderWidth} appear={false} files={(reports?.[region] || []).map(row => ({name:row.site,meta:row.priority || "Sem prioridade",description:row.status || "Atendimento registrado",className:`gf-sheet--${(row.priority || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/(^-|-$)/g,"")}`}))} onOpenChange={open => { if(open) void choose(region); else if(!choosing.current) setOpened(null); }} onFileSelect={() => void choose(region)}/></div>)}</div><InstallApp/><p className="sr-only" role="status">{entering ? "Preparando relatório…" : status}</p></div>;
}
createRoot(document.getElementById("regional-react-root")!).render(<RegionalSelection/>);

const isClaroViewer = document.body.dataset.viewerMode === "claro";
const avatar = document.getElementById("supervisor-eyes");
if (avatar) createRoot(avatar).render(<EyeTracker/>);

const removalRoot = document.getElementById("row-removal-root");
if (!isClaroViewer && removalRoot) createRoot(removalRoot).render(<RowRemovalDialog/>);
