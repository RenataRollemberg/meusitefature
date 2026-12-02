# Regras do projeto (guiaxmltiss.com.br / Guias TISS)

## Versões e publicação
- **Novidades** saem em lote, só no **dia de lançamento da semana** (dia ainda a definir pela Renata).
  Até lá, ficam prontas mas não vão para os clientes.
- **Correções urgentes** (ex.: guias trocando dados entre si) são aplicadas **na hora para o cliente
  afetado**; os **demais clientes recebem a correção no lançamento semanal**.
- Cada lançamento troca `VERSAO_APP` em `guias-tiss/js/versao.js` (e o `?v=` nos HTML); os aparelhos
  se atualizam sozinhos (`guias-tiss/js/atualizar.js`) e o painel mostra quem está desatualizado.
