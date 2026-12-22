import React from "react";

export type Entrada = { resultado: "ok" | "codigo-errado" | "sem-conexao" | "erro"; mensagem?: string };
type Fase = "digitar" | "conferindo" | "errado" | "falhou" | "certo" | "entra";
type Props = {
  region: string;
  /** Outra região que abre com o mesmo código. */
  shared?: string;
  /** A pasta clicada, para onde o cartão vai quando o código está certo. */
  folder: () => Element | null;
  /** Avisa se a região já estava liberada neste aparelho e só faltava ler. */
  unlocked: Promise<boolean>;
  enter: (code: string) => Promise<Entrada>;
  onDone: () => void;
  onGiveUp: () => void;
};

const SIZE = 6;
// Tempos de region-code em styles.css.
const CERTO = 480, ENTRA = 260;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const MESSAGES: Partial<Record<Fase, string>> = {
  conferindo: "Conferindo…",
  errado: "Código errado. Digite de novo.",
  certo: "Código certo.",
  entra: "Código certo.",
};

export function RegionCode({ region, shared, folder, unlocked, enter, onDone, onGiveUp }: Props) {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const card = React.useRef<HTMLFormElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const alive = React.useRef(true);
  const busy = React.useRef(false);
  const done = React.useRef(false);
  const [code, setCode] = React.useState("");
  const [fase, setFase] = React.useState<Fase>("digitar");
  const [failure, setFailure] = React.useState("");

  React.useLayoutEffect(() => {
    alive.current = true;
    dialog.current!.showModal();
    input.current!.focus({ preventScroll: true });
    // Com o teclado do celular aberto, o cartão fica na parte que continua à vista.
    const view = window.visualViewport;
    const fit = () => {
      const zoomed = !view || view.scale > 1.01;
      dialog.current?.style.setProperty("--altura", zoomed ? "100dvh" : `${view.height}px`);
      dialog.current?.style.setProperty("--topo", zoomed ? "0px" : `${view.offsetTop}px`);
    };
    fit();
    view?.addEventListener("resize", fit);
    view?.addEventListener("scroll", fit);
    void unlocked.then(free => { if (free && alive.current && !busy.current) { busy.current = true; void pass(); } });
    return () => {
      alive.current = false;
      view?.removeEventListener("resize", fit);
      view?.removeEventListener("scroll", fit);
    };
  }, []);

  async function pass() {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setFase("certo");
    await wait(CERTO);
    if (!alive.current) return;
    if (!still) {
      const to = folder()?.getBoundingClientRect(), from = card.current!.getBoundingClientRect();
      if (to) {
        card.current!.style.setProperty("--ate-x", `${to.left + to.width / 2 - from.left - from.width / 2}px`);
        card.current!.style.setProperty("--ate-y", `${to.top + to.height / 2 - from.top - from.height / 2}px`);
      }
      setFase("entra");
      await wait(ENTRA);
      if (!alive.current) return;
    }
    done.current = true;
    dialog.current!.close();
    onDone();
  }

  async function check(value: string) {
    if (busy.current) return;
    input.current!.focus({ preventScroll: true });
    if (value.length < SIZE) { setFailure("Digite os seis números."); setFase("falhou"); return; }
    busy.current = true;
    setFase("conferindo");
    const { resultado } = await enter(value).catch((): Entrada => ({ resultado: "erro" }));
    if (!alive.current) return;
    if (resultado === "ok") { void pass(); return; }
    busy.current = false;
    if (resultado === "codigo-errado") { setCode(""); setFase("errado"); return; }
    setFailure(resultado === "sem-conexao"
      ? "Sem conexão. Código não conferido."
      : "Não deu para conferir agora. Espere um pouco e tente de novo.");
    setFase("falhou");
  }

  function type(event: React.ChangeEvent<HTMLInputElement>) {
    if (busy.current) return;
    const next = event.target.value.replace(/\D/g, "").slice(0, SIZE);
    // Depois de uma falha de conexão, colar o mesmo código tenta outra vez.
    if (next === code && fase !== "falhou") return;
    setCode(next);
    setFase("digitar");
    if (next.length === SIZE) void check(next);
  }

  return (
    <dialog
      ref={dialog}
      className="region-code"
      data-fase={fase}
      aria-labelledby="region-code-title"
      // Clique fora do campo (ou o segundo de um clique duplo na pasta) não tira o cursor do código.
      onMouseDown={event => { if (!(event.target as Element).closest("input,button")) event.preventDefault(); }}
      onClose={() => { if (!done.current) onGiveUp(); }}
    >
      <form ref={card} className="region-code-card" autoComplete="off" onSubmit={event => { event.preventDefault(); void check(code); }}>
        <div className="region-code-tab">
          <h1 id="region-code-title"><span className="sr-only">Código da regional </span>{region}</h1>
          <svg aria-hidden="true" viewBox="0 0 54 44"><path d="M0 0C26 0 28 44 54 44L0 44Z" /></svg>
        </div>
        <div className="region-code-sheet">
          <label htmlFor="region-code-input">Digite o código de seis números</label>
          {shared && <p className="region-code-note" id="region-code-note">O mesmo código vale para {region} e {shared}.</p>}
          {/* Um campo só, com seis casas desenhadas: colar, apagar e o leitor de tela funcionam como em qualquer campo. */}
          <div className="region-code-field">
            <input
              ref={input}
              id="region-code-input"
              name="region-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              spellCheck={false}
              value={code}
              aria-invalid={fase === "errado" || undefined}
              aria-describedby={shared ? "region-code-note region-code-message" : "region-code-message"}
              onChange={type}
              onSelect={event => {
                const field = event.currentTarget, end = field.value.length;
                if (field.selectionStart === field.selectionEnd && field.selectionEnd !== end) field.setSelectionRange(end, end);
              }}
            />
            <div className="region-code-digits" aria-hidden="true">
              {Array.from({ length: SIZE }, (_, index) => (
                <span key={index} data-atual={index === code.length || undefined} style={{ "--casa": index } as React.CSSProperties}>
                  {code[index] && <b>{code[index]}</b>}
                </span>
              ))}
            </div>
          </div>
          <p className="region-code-message" id="region-code-message" role="status" aria-live="assertive">
            {fase === "falhou" ? failure : MESSAGES[fase]}
          </p>
          <div className="region-code-actions">
            <button type="button" onClick={() => dialog.current!.close()}>Voltar</button>
            {fase === "falhou" && code.length === SIZE && <button type="submit" className="region-code-retry">Tentar de novo</button>}
          </div>
        </div>
      </form>
    </dialog>
  );
}
