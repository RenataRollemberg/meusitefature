// Dados na nuvem: guias, beneficiários, convênios, prestadores e lotes de cada conta ficam no
// Firestore (coleção "dados", documento = e-mail do login), e o navegador guarda uma cópia.
// - Só o dono do login lê e grava os próprios dados (regras em firestore.rules).
// - Cada gravação no app é enviada em seguida, numa transação: se outra pessoa (outro computador)
//   gravou antes, as duas versões são juntadas registro por registro (js/mesclar.js), sem perder nada.
// - Mudanças de outro computador chegam sozinhas. Sem internet, ficam marcadas e saem quando a conexão volta.
// - Dados antigos, gravados só no navegador, sobem sozinhos no primeiro acesso de cada conta.
'use strict'

window.Nuvem = typeof loginAtivo === 'function' && loginAtivo() ? (function () {
  const TAMANHO_PARTE = 300000 // caracteres por documento (o Firestore aceita até 1 MB por documento)
  const ESPERA_ENVIO = 800
  const dispositivo = Math.random().toString(36).slice(2) + Date.now().toString(36)

  let db = null
  let email = ''
  // base = versão da nuvem em que os dados deste navegador se baseiam; pendente = há mudança não enviada.
  let meta = { base: null, pendente: false }
  let baseTexto = '' // conteúdo daquela versão (ponto de partida para juntar)
  let pronto = false
  let envio = null // promessa do envio em andamento
  let reenviar = false
  let timer = null
  let retry = null
  let situacao = 'carregando' // carregando | salvo | salvando | offline | erro
  const ouvintes = []

  function chaveDados() { return Db.chavePadrao + ':' + email }
  function chaveMeta() { return 'guias-tiss:nuvem:' + email }
  function chaveBase() { return 'guias-tiss:base:' + email }
  function chaveMigrado() { return Db.chavePadrao + ':migrado' }

  function lerMeta() {
    try {
      const m = JSON.parse(localStorage.getItem(chaveMeta()) || '{}')
      // Formato anterior: { versao, pendente } — a versão era a mesma da nuvem.
      if (!('base' in m) && 'versao' in m) return { base: m.versao || null, pendente: !!m.pendente }
      return { base: m.base || null, pendente: !!m.pendente }
    } catch (e) { return { base: null, pendente: false } }
  }
  function gravarMeta() {
    try { localStorage.setItem(chaveMeta(), JSON.stringify(meta)) } catch (e) { /* sem espaço */ }
  }
  function gravarBase(texto) {
    baseTexto = texto
    try { localStorage.setItem(chaveBase(), texto) } catch (e) { /* sem espaço: fica só na memória */ }
  }

  function mudar(nova) {
    situacao = nova
    ouvintes.forEach(function (fn) { try { fn(situacao) } catch (e) { /* ok */ } })
  }

  function docDados() { return db.collection('dados').doc(email) }
  function docParte(i) { return docDados().collection('partes').doc(String(i)) }

  // Tem algo cadastrado? (não sobe um navegador vazio por cima de nada)
  function temConteudo(texto) {
    try {
      const d = JSON.parse(texto)
      return ['contractors', 'doctors', 'operators', 'patients', 'guides', 'lotes'].some(function (k) { return Array.isArray(d[k]) && d[k].length })
    } catch (e) { return false }
  }

  function juntarPartes(snaps, versao) {
    const textos = snaps.map(function (s) { return s.exists ? s.data() : null })
    const ok = textos.every(function (t) { return t && t.versao === versao })
    if (!ok) throw Object.assign(new Error('Dados da nuvem mudando agora; tentando de novo.'), { code: 'mudando' })
    return textos.map(function (t) { return t.texto }).join('')
  }

  function baixar(m) {
    const partes = []
    for (let i = 0; i < m.partes; i++) partes.push(docParte(i).get())
    return comTempo(Promise.all(partes), 20000).then(function (snaps) { return juntarPartes(snaps, m.versao) })
  }

  function avisarTela() { window.dispatchEvent(new CustomEvent('guias-tiss:dados-atualizados')) }

  function aplicarDaNuvem(m, texto, avisar) {
    Db.usar(chaveDados(), texto)
    gravarBase(texto)
    meta = { base: m.versao, pendente: false }
    gravarMeta()
    if (avisar) avisarTela()
  }

  // Compara a nuvem com o navegador e acerta os dois.
  function sincronizar(primeira) {
    return comTempo(docDados().get(), 12000).then(function (snap) {
      const m = snap.exists ? snap.data() : null
      if (meta.pendente || (!m && temConteudo(Db.texto()))) return enviar()
      if (!m) { mudar('salvo'); return }
      // O navegador já tem esta mesma versão: não precisa baixar de novo.
      if (m.versao === meta.base && temConteudo(Db.texto())) { mudar('salvo'); return }
      return baixar(m).then(function (texto) { aplicarDaNuvem(m, texto, !primeira); mudar('salvo') })
    })
  }

  // Envia numa transação: lê a nuvem; se mudou desde a base, junta; grava. Se outra pessoa gravar no
  // meio, o Firestore repete a transação com os dados novos.
  function enviar() {
    if (!db) return Promise.resolve()
    if (envio) { reenviar = true; return envio }
    mudar('salvando')
    const localTexto = Db.texto()
    let resultado = null
    envio = comTempo(db.runTransaction(function (tx) {
      resultado = null
      return tx.get(docDados()).then(function (snap) {
        const m = snap.exists ? snap.data() : null
        const leituras = []
        if (m && m.versao !== meta.base) for (let i = 0; i < m.partes; i++) leituras.push(tx.get(docParte(i)))
        return Promise.all(leituras).then(function (snaps) {
          let texto = localTexto
          let mescla = null
          if (snaps.length) {
            const remoto = juntarPartes(snaps, m.versao)
            mescla = Mesclar.juntar(baseTexto ? JSON.parse(baseTexto) : null, JSON.parse(localTexto), JSON.parse(remoto))
            texto = JSON.stringify(mescla.dados)
          }
          const versao = Date.now() + Math.floor(Math.random() * 1000)
          const partes = []
          for (let i = 0; i < texto.length; i += TAMANHO_PARTE) partes.push(texto.slice(i, i + TAMANHO_PARTE))
          if (!partes.length) partes.push('')
          partes.forEach(function (t, i) { tx.set(docParte(i), { texto: t, versao: versao }) })
          for (let i = partes.length; i < ((m && m.partes) || 0); i++) tx.delete(docParte(i))
          tx.set(docDados(), {
            versao: versao,
            partes: partes.length,
            dispositivo: dispositivo,
            atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
          })
          resultado = { texto: texto, versao: versao, mescla: mescla }
        })
      })
    }), 25000).then(function () {
      const r = resultado
      gravarBase(r.texto)
      if (Db.texto() === localTexto) {
        // Ninguém mexeu neste navegador durante o envio: fica com a versão juntada.
        if (r.mescla) {
          Db.usar(chaveDados(), r.texto)
          acertarLotes(r.mescla)
          avisarTela()
          avisarRenumeracao(r.mescla)
        }
        meta = { base: r.versao, pendente: false }
      } else {
        // Houve outra gravação aqui durante o envio: manda de novo (e junta com a versão que acabou de subir).
        // Sem junção: a nuvem tem exatamente o que este navegador tinha; basta mandar as mudanças novas.
        // Com junção: a nuvem tem coisas de outra pessoa que este navegador ainda não tem; o próximo envio
        // lê a nuvem e junta de novo, partindo do que este navegador tinha antes deste envio.
        meta = { base: r.mescla ? null : r.versao, pendente: true }
        if (r.mescla) gravarBase(localTexto)
        reenviar = true
      }
      gravarMeta()
      envio = null
      if (reenviar) { reenviar = false; return enviar() }
      mudar('salvo')
    }).catch(function (err) {
      envio = null
      reenviar = false
      console.warn('Guias TISS: envio para a nuvem —', err && (err.code || err.message))
      mudar(err && err.code === 'permission-denied' ? 'erro' : 'offline')
      tentarDepois()
    })
    return envio
  }

  // Lote que mudou de número na junção: recalcula o código (hash) do arquivo XML.
  function acertarLotes(mescla) {
    const lotes = mescla.renumerados.filter(function (x) { return x.tipo === 'lote' })
    if (!lotes.length || typeof Repo === 'undefined' || !Repo.loteXml) return
    lotes.forEach(function (x) {
      const lote = Db.byId(Db.state.lotes, x.id)
      try { if (lote) lote.hash = Repo.loteXml(lote).hash } catch (e) { /* ok */ }
    })
  }

  function avisarRenumeracao(mescla) {
    const guias = mescla.renumerados.filter(function (x) { return x.tipo === 'guia' })
    if (!guias.length) return
    window.dispatchEvent(new CustomEvent('guias-tiss:aviso', {
      detail: 'Outra pessoa salvou uma guia com o mesmo número ao mesmo tempo. ' + guias.map(function (x) {
        return 'A guia ' + x.de + ' daqui passou a ser a ' + x.para + '.'
      }).join(' ')
    }))
  }

  function tentarDepois() {
    clearTimeout(retry)
    retry = setTimeout(function () {
      sincronizar(false).catch(function () { mudar('offline'); tentarDepois() })
    }, 30000)
  }

  // Chamado pelo Db a cada gravação.
  function agendar() {
    meta.pendente = true
    gravarMeta()
    if (!pronto) { mudar('offline'); return }
    mudar('salvando')
    clearTimeout(timer)
    timer = setTimeout(enviar, ESPERA_ENVIO)
  }

  // Mudanças feitas em outro computador (ou outra aba) aparecem aqui.
  function ouvir() {
    docDados().onSnapshot(function (snap) {
      if (!snap.exists || snap.metadata.hasPendingWrites) return
      const m = snap.data()
      if (m.dispositivo === dispositivo || m.versao === meta.base) return
      // Há mudança daqui ainda não enviada: o envio junta as duas.
      if (meta.pendente || envio) { clearTimeout(timer); timer = setTimeout(enviar, 200); return }
      baixar(m).then(function (texto) {
        if (meta.pendente || envio) return
        aplicarDaNuvem(m, texto, true)
        mudar('salvo')
      }).catch(function () { /* a próxima mudança tenta de novo */ })
    }, function () { /* sem permissão ou sem internet: segue com o navegador */ })
  }

  return {
    // Chamado pelo acesso.js depois do login, antes de mostrar o app.
    iniciar: function (user) {
      email = String(user.email || '').trim().toLowerCase()
      if (!email) return Promise.resolve()
      meta = lerMeta()
      baseTexto = Db.lerLocal(chaveBase())
      // Primeiro acesso desta conta neste navegador: aproveita os dados antigos (gravados antes da nuvem),
      // se nenhuma outra conta já tiver levado.
      if (!Db.lerLocal(chaveDados())) {
        const antigo = Db.lerLocal(Db.chavePadrao)
        if (antigo && !Db.lerLocal(chaveMigrado()) && temConteudo(antigo)) {
          try { localStorage.setItem(chaveDados(), antigo); localStorage.setItem(chaveMigrado(), email) } catch (e) { /* sem espaço */ }
          meta = { base: null, pendente: true }
          gravarMeta()
        }
      }
      Db.usar(chaveDados(), Db.lerLocal(chaveDados()))
      Db.aoSalvar(agendar)
      return obterDb().then(function (banco) {
        db = banco
        return sincronizar(true)
      }).then(function () {
        pronto = true
        ouvir()
      }).catch(function () {
        // Sem internet ou sem resposta: usa a cópia do navegador e tenta de novo depois.
        pronto = !!db
        mudar('offline')
        if (db) { ouvir(); tentarDepois() }
      })
    },
    situacao: function () { return situacao },
    // Envia já o que estiver pendente (ex.: antes de imprimir). Sem internet, resolve do mesmo jeito.
    enviarAgora: function () {
      clearTimeout(timer)
      if (!pronto || !db) return Promise.resolve()
      if (!meta.pendente && !envio) return Promise.resolve()
      return Promise.resolve(envio || enviar()).then(function () {
        return meta.pendente && situacao !== 'offline' && situacao !== 'erro' ? enviar() : null
      }).catch(function () { /* segue com a cópia do navegador */ })
    },
    // A internet voltou: tenta enviar o que ficou pendente.
    tentar: function () { if (db) sincronizar(false).catch(function () { mudar('offline'); tentarDepois() }) },
    aoMudar: function (fn) { ouvintes.push(fn) },
    pendente: function () { return meta.pendente }
  }
})() : null

window.addEventListener('online', function () {
  if (window.Nuvem && Nuvem.pendente()) Nuvem.tentar()
})
window.addEventListener('beforeunload', function (e) {
  if (window.Nuvem && (Nuvem.situacao() === 'salvando' || Nuvem.pendente())) { e.preventDefault(); e.returnValue = '' }
})
