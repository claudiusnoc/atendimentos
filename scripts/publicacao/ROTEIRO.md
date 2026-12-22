# Publicar a versão nova sem perder atendimento

## 0. Onde estão os dados?
- **Preenchido no site publicado (com login):** está no banco (Supabase). Trocar o site não mexe nele.
- **Preenchido em `127.0.0.1:4173`:** é demonstração. Fica só naquele navegador e **não vai para o site**. Antes de tudo, abra no mesmo navegador `http://127.0.0.1:4173/tests/modo-local/exportar.html`, confira a lista e baixe o arquivo. Não limpe os dados do navegador.

## 1. Melhor momento
Horário calmo, com o supervisor avisado, e **todas as telas** mostrando "Alterações salvas no Supabase." ou "Relatório sincronizado", sem botão de conflito.

## 2. O que o supervisor faz
1. Termina o que está digitando e espera o aviso de salvo.
2. Linha nova digitada sem internet **não vai sozinha**: clicar na sigla e confirmar de novo.
3. Não fecha aba com alteração pendente. Para atualizar, usa **F5 na mesma aba**. Fechou sem querer: **Ctrl+Shift+T**.
4. Não mantém a mesma aba duplicada.
5. Na versão nova, editar uma falha ou um status com mais de 40 letras corta em 40. Editar outros campos não corta.

## 3. Antes (10 min)
1. SQL Editor: rodar `1-conferir-e-copiar.sql`, consultas **A** (anotar), **B** e **C** (baixar e guardar como `antes`, fora do repositório).
2. **B já lista as 6 regionais nas duas regras?** Então não rode SQL. O histórico deste agente indica que foi aplicado em 22/12, mas confirme no banco.
3. Se faltar: rodar `set lock_timeout = '3s';` seguido de `supabase/claro-readonly.sql`, **antes do site**. Se der erro, nada muda (transação única). Depois repetir A e B.

## 4. Publicar o site
1. Rodar de novo a simulação com o código final (o servidor copia os arquivos ao subir):
   `node tests/upgrade-sim/server.mjs` e abrir `http://127.0.0.1:4311/__test/`. Esperado: `FIM 15/15`.
2. No commit, incluir os arquivos novos (`export-report.js`, `export-report.css`, `folha.css`, `folha.js`, `public/fonts`, `public/img`, `public/folder-art`).
3. Enviar para a `main` e esperar a Vercel terminar. Anotar qual era a publicação anterior.
4. Lembrete: o mesmo envio também publica no GitHub Pages enquanto ele estiver ligado.

## 5. Depois (10 min)
1. Supervisor aperta F5 nas abas abertas.
2. Rodar A e C de novo, guardar como `depois`.
3. `node scripts/publicacao/comparar-copias.mjs antes.json depois.json`
4. Editar **um** atendimento combinado com o supervisor, ver "salvas", recarregar e conferir.

## 6. Quando parar
- O comparador responde **PARAR** (linha sumiu, ou mudou sem avançar `updated_at`). Linha apagada de propósito pelo supervisor não conta: confirme uma a uma.
- Contagem de alguma regional menor sem explicação.
- Login não entra, tela em branco, ou "Falha ao salvar na nuvem" que não passa.

## 7. Como voltar
1. **Site:** na Vercel, Deployments, publicação anterior, "Promote to Production" (ou "Instant Rollback"). Todos apertam F5.
2. **Banco:** não precisa voltar. A versão antiga funciona com as 6 regionais. Linhas de regionais novas continuam no banco, só não aparecem na antiga.
3. **Linha sumida:** `comparar-copias.mjs antes.json depois.json --restaurar faltantes.sql`, revisar e rodar. Só insere o que falta, nunca sobrescreve.
4. `9-voltar-regionais.sql` só se quiser o banco de volta a BH/METRO. Aborta se houver atendimento nas regionais novas.

## Pendências que não travam a publicação
- **Aba fechada com rascunho:** correção proposta em `tests/recuperar-rascunhos/PROPOSTA.md`, ainda não aplicada.
- **GitHub público + Pages ligado:** ver abaixo.
- **Conferir no painel:** Authentication, "Allow new users to sign up" desligado. Se estiver ligado, qualquer pessoa pode criar conta e mexer nos atendimentos.

## GitHub Pages (recomendação)
Conferido em 22/12: o repositório é **público** e o Pages está no ar, entregando o repositório inteiro (SQL com nomes de supervisores, `server.py`, `dev-server.mjs`, lista de técnicos e bases, chave publicável). O app no Pages está quebrado (CSS e JS dão 404), então desligar não atrapalha ninguém. Recomendo: desligar o Pages (Settings, Pages, e remover `.github/workflows/deploy-pages.yml`) **e** deixar o repositório privado, que a Vercel continua publicando. Só desligar o Pages não esconde os arquivos. O que já foi copiado por alguém não volta. Busca no histórico por chave secreta, token JWT e senha de banco: nada encontrado.
