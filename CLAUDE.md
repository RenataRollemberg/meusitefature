# Regras do projeto (guiaxmltiss.com.br / Guias TISS)

## Versões e publicação
- **Novidades** saem em lote, só no **lançamento semanal: madrugada de sexta-feira**.
  Até lá, ficam prontas mas não vão para os clientes.
- **Correções urgentes** (ex.: guias trocando dados entre si) são aplicadas **na hora para o cliente
  afetado**; os **demais clientes recebem a correção no lançamento semanal**.
- Cada lançamento troca `VERSAO_APP` em `guias-tiss/js/versao.js` (e o `?v=` nos HTML); os aparelhos
  se atualizam sozinhos (`guias-tiss/js/atualizar.js`) e o painel mostra quem está desatualizado.
- Primeiro lançamento: sexta 04/12/2026 (madrugada) — montar junto os dois canais: **estável** (todos os
  clientes, atualizado só no lançamento) e **correção** (cópia com a correção urgente, ligada por cliente no painel).
