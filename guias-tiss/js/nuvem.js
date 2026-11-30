// Dados na nuvem: guias, beneficiários, convênios, prestadores e lotes de cada conta ficam no
// Firestore (coleção "dados", documento = e-mail do login), e o navegador guarda uma cópia.
// - Só o dono do login lê e grava os próprios dados (regras em firestore.rules).
// - Ao entrar, vale a versão mais nova: a da nuvem ou a do navegador (mudanças feitas sem internet).
// - Cada gravação no app é enviada em seguida; sem internet, fica marcada e sai quando a conexão volta.
// - Dados antigos, gravados só no navegador, sobem sozinhos no primeiro acesso de cada conta.
'use strict'

window.Nuvem = typeof loginAtivo === 'function' && loginAtivo() ? (function () {
  const TAMANHO_PARTE = 300000 // caracteres por documento (o Firestore aceita até 1 MB por documento)
  const ESPERA_ENVIO = 1500
  const dispositivo = Math.random().toString(36).slice(2) + Date.now().toString(36)

  let db = null
  let email = ''
  let ref = null
  let meta = { versao: 0, pendente: false }
  let partesNaNuvem = 0
  let pronto = false
  let enviando = false
  let reenviar = false
  let timer = null
  let retry = null
  let situacao = 'carregando' // carregando | salvo | salvando | offline | erro
  const ouvintes = []

  function chaveDados() { return Db.chavePadrao + ':' + email }
  function chaveMeta() { return 'guias-tiss:nuvem:' + email }
  function chaveMigrado() { return Db.chavePadrao + ':migrado' }

  function lerMeta() {
    try { return Object.assign({ versao: 0, pendente: false }, JSON.parse(localStorage.getItem(chaveMeta()) || '{}')) } catch (e) { return { versao: 0, pendente: false } }
  }
  function gravarMeta() {
    try { localStorage.setItem(chaveMeta(), JSON.stringify(meta)) } catch (e) { /* sem espaço */ }
  }

  function mudar(nova) {
    situacao = nova
    ouvintes.forEach(function (fn) { try { fn(situacao) } catch (e) { /* ok */ } })
  }

  function docDados() { return db.collection('dados').doc(email) }

  // Tem algo cadastrado? (não sobe um navegador vazio por cima de nada)
  function temConteudo(texto) {
    try {
      const d = JSON.parse(texto)
      return ['contractors', 'doctors', 'operators', 'patients', 'guides', 'lotes'].some(function (k) { return Array.isArray(d[k]) && d[k].length })
    } catch (e) { return false }
  }

  function baixar(m) {
    const partes = []
    for (let i = 0; i < m.partes; i++) partes.push(docDados().collection('partes').doc(String(i)).get())
    return comTempo(Promise.all(partes), 20000).then(function (snaps) {
      const textos = snaps.map(function (s) { return s.exists ? s.data() : null })
      const ok = textos.every(function (t) { return t && t.versao === m.versao })
      if (!ok) throw Object.assign(new Error('Dados da nuvem mudando agora; tentando de novo.'), { code: 'mudando' })
      return textos.map(function (t) { return t.texto }).join('')
    })
  }

  function aplicarDaNuvem(m, texto, avisar) {
    Db.usar(chaveDados(), texto)
    meta = { versao: m.versao, pendente: false }
    partesNaNuvem = m.partes
    gravarMeta()
    if (avisar) window.dispatchEvent(new CustomEvent('guias-tiss:dados-atualizados'))
  }

  // Compara a nuvem com o navegador e acerta os dois.
  function sincronizar(primeira) {
    return comTempo(docDados().get(), 12000).then(function (snap) {
      const m = snap.exists ? snap.data() : null
      if (m) partesNaNuvem = m.partes || 0
      if (m && (!meta.pendente || m.versao > meta.versao)) {
        // O navegador já tem esta mesma versão: não precisa baixar de novo.
        if (m.versao === meta.versao && temConteudo(Db.texto())) { mudar('salvo'); return }
        return baixar(m).then(function (texto) { aplicarDaNuvem(m, texto, !primeira); mudar('salvo') })
      }
      if (meta.pendente || (!m && temConteudo(Db.texto()))) return enviar()
      mudar('salvo')
    })
  }

  function enviar() {
    if (!pronto && situacao !== 'carregando') return Promise.resolve()
    if (enviando) { reenviar = true; return Promise.resolve() }
    enviando = true
    mudar('salvando')
    const versao = meta.versao || Date.now()
    const texto = Db.texto()
    const partes = []
    for (let i = 0; i < texto.length; i += TAMANHO_PARTE) partes.push(texto.slice(i, i + TAMANHO_PARTE))
    if (!partes.length) partes.push('')
    const lote = db.batch()
    partes.forEach(function (t, i) { lote.set(docDados().collection('partes').doc(String(i)), { texto: t, versao: versao }) })
    for (let i = partes.length; i < partesNaNuvem; i++) lote.delete(docDados().collection('partes').doc(String(i)))
    lote.set(docDados(), {
      versao: versao,
      partes: partes.length,
      dispositivo: dispositivo,
      atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
    })
    return comTempo(lote.commit(), 20000).then(function () {
      partesNaNuvem = partes.length
      if (meta.versao === versao) { meta.pendente = false; gravarMeta() }
      enviando = false
      if (reenviar) { reenviar = false; return enviar() }
      mudar('salvo')
    }).catch(function (err) {
      enviando = false
      reenviar = false
      mudar(err && err.code === 'permission-denied' ? 'erro' : 'offline')
      tentarDepois()
    })
  }

  function tentarDepois() {
    clearTimeout(retry)
    retry = setTimeout(function () {
      sincronizar(false).catch(function () { mudar('offline'); tentarDepois() })
    }, 30000)
  }

  // Chamado pelo Db a cada gravação.
  function agendar() {
    meta = { versao: Date.now(), pendente: true }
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
      if (m.dispositivo === dispositivo || m.versao <= meta.versao || meta.pendente) return
      baixar(m).then(function (texto) { aplicarDaNuvem(m, texto, true); mudar('salvo') }).catch(function () { /* a próxima mudança tenta de novo */ })
    }, function () { /* sem permissão ou sem internet: segue com o navegador */ })
  }

  return {
    // Chamado pelo acesso.js depois do login, antes de mostrar o app.
    iniciar: function (user) {
      email = String(user.email || '').trim().toLowerCase()
      if (!email) return Promise.resolve()
      meta = lerMeta()
      // Primeiro acesso desta conta neste navegador: aproveita os dados antigos (gravados antes da nuvem),
      // se nenhuma outra conta já tiver levado.
      if (!Db.lerLocal(chaveDados())) {
        const antigo = Db.lerLocal(Db.chavePadrao)
        if (antigo && !Db.lerLocal(chaveMigrado()) && temConteudo(antigo)) {
          try { localStorage.setItem(chaveDados(), antigo); localStorage.setItem(chaveMigrado(), email) } catch (e) { /* sem espaço */ }
          meta = { versao: 1, pendente: true }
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
  if (window.Nuvem && Nuvem.situacao() === 'salvando') { e.preventDefault(); e.returnValue = '' }
})
