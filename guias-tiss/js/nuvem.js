// Dados na nuvem, registro por registro.
//
// Cada prestador, médico, convênio, beneficiário, guia e lote é um documento próprio no Firestore:
//   contas/{email}/registros/{lista}_{id}  →  { tipo, id, dados (JSON), versao, apagado, alteradoEm, dispositivo }
// Os ajustes gerais da conta ficam no registro "_conta". Os números de guia em uso ficam em
//   contas/{email}/numeros/{convênio}_{contratado}_{número}  →  { doc }
// e os contadores de lote no documento contas/{email}.
//
// - Salvar envia só o que mudou (comparando com o "espelho": o que a nuvem tem, até onde este navegador sabe).
// - Cada registro tem versão. Se outra pessoa mudou o mesmo registro antes, a gravação dele não acontece e
//   o app pergunta qual versão fica (evento guias-tiss:conflito).
// - Excluir deixa o registro marcado como apagado (não "volta" quando outra pessoa salva).
// - Número de guia repetido (duas pessoas ao mesmo tempo) em convênio com numeração sequencial: quem chega
//   depois ganha o próximo número livre, antes de imprimir.
// - Lote: número e id reservados na nuvem; uma guia nunca entra em dois lotes.
// - A cópia do navegador fica no IndexedDB (js/armazem.js). Mudanças de outros computadores chegam sozinhas.
// - Contas do formato anterior (conta inteira num documento só, em dados/{email}) passam para o novo
//   formato sozinhas no primeiro acesso.
'use strict'

window.Nuvem = typeof loginAtivo === 'function' && loginAtivo() ? (function () {
  // Os modelos de guia (Db.state.modelos) vão junto do registro "_conta" (não são registros próprios):
  // assim versões anteriores do app, que não conhecem modelos, mantêm os modelos em vez de apagá-los.
  const LISTAS = ['contractors', 'doctors', 'operators', 'patients', 'guides', 'lotes']
  const TIPO = { contractors: 'contractor', doctors: 'doctor', operators: 'operator', patients: 'patient', guides: 'guide', lotes: 'lote' }
  const POR_ENVIO = 150 // registros por transação
  const dispositivo = Math.random().toString(36).slice(2) + Date.now().toString(36)

  let db = null
  let email = ''
  let espelho = {} // docId → { v: versão, j: JSON (null se apagado) }
  let ultimoSync = 0 // alteradoEm (ms, relógio do servidor) mais novo recebido
  let pronto = false
  let envio = null
  let reenviar = false
  let timer = null
  let retry = null
  let timerGuardar = null
  let timerTela = null
  let temPendencia = false
  let situacao = 'carregando' // carregando | salvo | salvando | offline | erro
  const ouvintes = []
  const forcar = {} // docId → versão da nuvem que o usuário escolheu sobrescrever
  const conflitoAberto = {} // registros com conflito esperando a escolha do usuário (não são reenviados até ele decidir)

  function mudar(nova) {
    situacao = nova
    ouvintes.forEach(function (fn) { try { fn(situacao) } catch (e) { /* ok */ } })
  }
  function chaveArmazem() { return 'conta:' + email }
  function conta() { return db.collection('contas').doc(email) }
  function registros() { return conta().collection('registros') }
  function numeros() { return conta().collection('numeros') }
  function agoraServidor() { return firebase.firestore.FieldValue.serverTimestamp() }
  function ms(ts) { return ts && ts.toMillis ? ts.toMillis() : 0 }

  // ---------------------------------------------------------------------------
  // Estado ⇄ registros
  // ---------------------------------------------------------------------------

  function docId(lista, id) { return lista + '_' + id }

  // Todos os registros do estado atual: docId → { lista, id, json }
  function registrosDe(estado) {
    const out = {}
    LISTAS.forEach(function (lista) {
      ;(estado[lista] || []).forEach(function (x) { out[docId(lista, x.id)] = { lista: lista, id: x.id, json: JSON.stringify(x) } })
    })
    const resto = {}
    Object.keys(estado).forEach(function (k) { if (LISTAS.indexOf(k) < 0 && k !== 'seq') resto[k] = estado[k] })
    out._conta = { lista: '_conta', id: 0, json: JSON.stringify(resto) }
    return out
  }

  // Monta o estado a partir dos registros da nuvem.
  function estadoDe(docs) {
    const estado = {}
    LISTAS.forEach(function (l) { estado[l] = [] })
    let resto = {}
    docs.forEach(function (d) {
      if (d.apagado || !d.dados) return
      const x = JSON.parse(d.dados)
      if (d.tipo === '_conta') resto = x
      else if (estado[d.tipo]) estado[d.tipo].push(x)
    })
    LISTAS.forEach(function (l) { estado[l].sort(function (a, b) { return a.id - b.id }) })
    const seq = {}
    LISTAS.forEach(function (l) { seq[TIPO[l]] = estado[l].reduce(function (m, x) { return Math.max(m, Number(x.id) || 0) }, 0) })
    return Object.assign(resto, estado, { seq: seq })
  }

  // JSON atual de um registro (null se não existir aqui).
  function jsonAtual(id) {
    if (id === '_conta') {
      const resto = {}
      Object.keys(Db.state).forEach(function (k) { if (LISTAS.indexOf(k) < 0 && k !== 'seq') resto[k] = Db.state[k] })
      return JSON.stringify(resto)
    }
    const lista = id.split('_')[0]
    const num = Number(id.split('_').slice(1).join('_'))
    const x = (Db.state[lista] || []).find(function (r) { return r.id === num })
    return x ? JSON.stringify(x) : null
  }

  // O que mudou neste navegador e ainda não está na nuvem.
  function pendencias() {
    const atual = registrosDe(Db.state)
    const lista = []
    Object.keys(atual).forEach(function (id) {
      const e = espelho[id]
      if (!e || e.j !== atual[id].json) lista.push({ docId: id, lista: atual[id].lista, id: atual[id].id, json: atual[id].json })
    })
    Object.keys(espelho).forEach(function (id) {
      if (!atual[id] && espelho[id].j !== null) {
        const partes = id.split('_')
        lista.push({ docId: id, lista: partes[0], id: Number(partes.slice(1).join('_')), apagar: true })
      }
    })
    return lista
  }

  // Grava a cópia no IndexedDB (logo depois de cada mudança).
  function guardar() {
    clearTimeout(timerGuardar)
    timerGuardar = setTimeout(function () {
      Armazem.gravar(chaveArmazem(), { estado: Db.texto(), espelho: espelho, ultimoSync: ultimoSync, formato: 2 })
    }, 300)
  }

  function avisarTela() {
    clearTimeout(timerTela)
    timerTela = setTimeout(function () { window.dispatchEvent(new CustomEvent('guias-tiss:dados-atualizados')) }, 150)
  }
  function aviso(texto) { window.dispatchEvent(new CustomEvent('guias-tiss:aviso', { detail: texto })) }

  // ---------------------------------------------------------------------------
  // Números de guia
  // ---------------------------------------------------------------------------

  function chaveNumero(g) {
    const n = String(g.providerGuideNumber || '').trim()
    if (!n || g.operatorId == null) return null
    return String(g.operatorId) + '_' + String(g.contractorId) + '_' + n.replace(/[^0-9A-Za-z.-]/g, '-')
  }
  function sequencial(operatorId) {
    const op = Db.byId(Db.state.operators, operatorId)
    return !!(op && op.sequentialGuideNumbers)
  }
  function maiorNumero(operatorId) {
    let max = 0
    Db.state.guides.forEach(function (x) {
      if (x.operatorId === operatorId && /^\d+$/.test(String(x.providerGuideNumber || ''))) max = Math.max(max, Number(x.providerGuideNumber))
    })
    return max
  }

  // ---------------------------------------------------------------------------
  // Envio
  // ---------------------------------------------------------------------------

  // Uma transação com até POR_ENVIO registros. Primeiro lê tudo (registros e números), depois decide e grava.
  function enviarLote(lista) {
    let resultado = null
    return db.runTransaction(function (tx) {
      resultado = { gravados: [], conflitos: [], renumerados: [] }
      const leituras = lista.map(function (p) { return tx.get(registros().doc(p.docId)) })
      // Números de guia: o novo (se mudou) e o antigo (para liberar).
      const numInfo = lista.map(function (p) {
        if (p.lista !== 'guides') return null
        const antes = espelho[p.docId] && espelho[p.docId].j ? JSON.parse(espelho[p.docId].j) : null
        const agora = p.apagar ? null : JSON.parse(p.json)
        const kAntes = antes ? chaveNumero(antes) : null
        const kAgora = agora ? chaveNumero(agora) : null
        return { antes: kAntes, agora: kAgora, guia: agora, mudou: kAntes !== kAgora }
      })
      const leiturasNum = numInfo.map(function (n) {
        if (!n || !n.mudou) return Promise.resolve([null, null])
        return Promise.all([
          n.agora ? tx.get(numeros().doc(n.agora)) : Promise.resolve(null),
          n.antes ? tx.get(numeros().doc(n.antes)) : Promise.resolve(null)
        ])
      })
      return Promise.all([Promise.all(leituras), Promise.all(leiturasNum)]).then(function (lidos) {
        const snaps = lidos[0], snapsNum = lidos[1]
        const decisoes = []
        // Decide cada registro (pode precisar ler mais números, ainda antes de gravar).
        let cadeia = Promise.resolve()
        lista.forEach(function (p, i) {
          cadeia = cadeia.then(function () {
            const remoto = snaps[i].exists ? snaps[i].data() : null
            const vBase = espelho[p.docId] ? espelho[p.docId].v : 0
            const vRem = remoto ? remoto.versao : 0
            const conteudoRem = remoto && !remoto.apagado ? remoto.dados : null
            const meu = p.apagar ? null : p.json
            if (vRem !== vBase && forcar[p.docId] !== vRem) {
              if (conteudoRem === meu) { resultado.gravados.push({ docId: p.docId, v: vRem, j: meu }); return }
              resultado.conflitos.push({ docId: p.docId, lista: p.lista, id: p.id, meu: meu, outro: conteudoRem, versao: vRem })
              return
            }
            const d = { p: p, versao: vRem + 1, json: meu, numNovo: null, numLiberar: null }
            const n = numInfo[i]
            if (!n || !n.mudou) { decisoes.push(d); return }
            const sNovo = snapsNum[i][0], sAntigo = snapsNum[i][1]
            if (sAntigo && sAntigo.exists && sAntigo.data().doc === p.docId) d.numLiberar = n.antes
            if (!n.agora) { decisoes.push(d); return }
            const ocupado = sNovo && sNovo.exists && sNovo.data().doc !== p.docId
            if (!ocupado) { d.numNovo = n.agora; decisoes.push(d); return }
            if (!sequencial(n.guia.operatorId)) {
              d.numNovo = null
              resultado.renumerados.push({ docId: p.docId, de: n.guia.providerGuideNumber, para: null })
              decisoes.push(d)
              return
            }
            // Número já usado por outra guia: procura o próximo livre.
            let candidato = maiorNumero(n.guia.operatorId)
            const tentar = function (tentativa) {
              candidato += 1
              const g2 = Object.assign({}, n.guia, { providerGuideNumber: String(candidato) })
              const k = chaveNumero(g2)
              return tx.get(numeros().doc(k)).then(function (s) {
                if (s.exists && s.data().doc !== p.docId && tentativa < 30) return tentar(tentativa + 1)
                resultado.renumerados.push({ docId: p.docId, de: n.guia.providerGuideNumber, para: String(candidato) })
                d.json = JSON.stringify(g2)
                d.numNovo = k
                decisoes.push(d)
              })
            }
            return tentar(0)
          })
        })
        return cadeia.then(function () {
          decisoes.forEach(function (d) {
            const ref = registros().doc(d.p.docId)
            tx.set(ref, {
              tipo: d.p.lista, id: d.p.id, dados: d.json, apagado: !!d.p.apagar,
              versao: d.versao, alteradoEm: agoraServidor(), dispositivo: dispositivo
            })
            if (d.numLiberar && d.numLiberar !== d.numNovo) tx.delete(numeros().doc(d.numLiberar))
            if (d.numNovo) tx.set(numeros().doc(d.numNovo), { doc: d.p.docId })
            resultado.gravados.push({ docId: d.p.docId, v: d.versao, j: d.json })
          })
        })
      })
    }).then(function () { return resultado })
  }

  function aplicarResultado(r) {
    r.gravados.forEach(function (g) {
      espelho[g.docId] = { v: g.v, j: g.j }
      delete forcar[g.docId]
    })
    // Guia que ganhou outro número: atualiza aqui também.
    const avisos = []
    r.renumerados.forEach(function (x) {
      const partes = x.docId.split('_')
      const g = Db.byId(Db.state.guides, Number(partes.slice(1).join('_')))
      if (!g) return
      if (x.para) {
        g.providerGuideNumber = x.para
        if (espelho[x.docId]) espelho[x.docId].j = JSON.stringify(g)
        avisos.push('Outra pessoa salvou uma guia com o número ' + x.de + ' ao mesmo tempo: a guia daqui passou a ser a ' + x.para + '.')
      } else {
        avisos.push('Já existe outra guia com o número ' + x.de + ' neste convênio (salva em outro computador). Confira o número.')
      }
    })
    if (r.renumerados.length) { avisarTela(); aviso(avisos.join(' ')) }
    if (r.conflitos.length) window.dispatchEvent(new CustomEvent('guias-tiss:conflito', { detail: r.conflitos }))
  }

  function enviar() {
    if (!db || !pronto) return Promise.resolve()
    if (envio) { reenviar = true; return envio }
    const lista = pendencias().filter(function (p) { return !conflitoAberto[p.docId] })
    if (!lista.length) { temPendencia = false; mudar('salvo'); return Promise.resolve() }
    mudar('salvando')
    const lotes = []
    for (let i = 0; i < lista.length; i += POR_ENVIO) lotes.push(lista.slice(i, i + POR_ENVIO))
    let cadeia = Promise.resolve()
    lotes.forEach(function (l) {
      cadeia = cadeia.then(function () { return comTempo(enviarLote(l), 30000) }).then(function (r) {
        r.conflitos.forEach(function (c) { conflitoAberto[c.docId] = true })
        aplicarResultado(r)
      })
    })
    envio = cadeia.then(function () {
      envio = null
      guardar()
      if (reenviar) { reenviar = false; return enviar() }
      temPendencia = pendencias().some(function (p) { return !conflitoAberto[p.docId] })
      mudar(temPendencia ? 'salvando' : 'salvo')
      if (temPendencia) { clearTimeout(timer); timer = setTimeout(enviar, 500) }
    }).catch(function (err) {
      envio = null
      reenviar = false
      console.warn('Guias TISS: envio para a nuvem —', err && (err.code || err.message))
      mudar(err && err.code === 'permission-denied' ? 'erro' : 'offline')
      tentarDepois()
    })
    return envio
  }

  function tentarDepois() {
    clearTimeout(retry)
    retry = setTimeout(function () { enviar() }, 30000)
  }

  // Chamado pelo Db a cada gravação.
  function agendar() {
    temPendencia = true
    guardar()
    if (!pronto) { mudar('offline'); return }
    mudar('salvando')
    clearTimeout(timer)
    timer = setTimeout(enviar, 500)
  }

  // ---------------------------------------------------------------------------
  // Recebendo mudanças de outros computadores
  // ---------------------------------------------------------------------------

  function aplicarRemoto(id, d) {
    const e = espelho[id]
    if (e && e.v >= d.versao) return false
    const localJson = jsonAtual(id)
    const localMudou = e ? localJson !== e.j : localJson !== null
    if (ms(d.alteradoEm) > ultimoSync) ultimoSync = ms(d.alteradoEm)
    if (localMudou) {
      // Há mudança daqui ainda não enviada neste mesmo registro: o envio vai acusar o conflito.
      if (localJson === (d.apagado ? null : d.dados)) espelho[id] = { v: d.versao, j: localJson }
      return false
    }
    const novo = d.apagado || !d.dados ? null : d.dados
    if (d.tipo === '_conta') {
      if (novo) Object.assign(Db.state, JSON.parse(novo))
    } else if (Db.state[d.tipo]) {
      const lista = Db.state[d.tipo]
      const i = lista.findIndex(function (x) { return docId(d.tipo, x.id) === id })
      if (novo === null) { if (i >= 0) lista.splice(i, 1) } else {
        const obj = JSON.parse(novo)
        if (i >= 0) lista[i] = obj
        else lista.push(obj)
        const tipo = TIPO[d.tipo]
        if ((Number(obj.id) || 0) > (Db.state.seq[tipo] || 0) && tipo === 'lote') Db.state.seq[tipo] = obj.id
      }
    }
    espelho[id] = { v: d.versao, j: novo }
    return true
  }

  let pararDeOuvir = null
  function ouvir() {
    if (pararDeOuvir) pararDeOuvir()
    const desde = firebase.firestore.Timestamp.fromMillis(Math.max(0, ultimoSync - 5000))
    let primeiro = true
    return new Promise(function (resolve) {
      pararDeOuvir = registros().where('alteradoEm', '>', desde).onSnapshot(function (snap) {
        let mudou = false
        snap.docChanges().forEach(function (ch) {
          if (ch.type === 'removed' || ch.doc.metadata.hasPendingWrites) return
          if (aplicarRemoto(ch.doc.id, ch.doc.data())) mudou = true
        })
        if (mudou) { guardar(); if (!primeiro) avisarTela() }
        if (primeiro) { primeiro = false; resolve(mudou) }
      }, function (err) {
        console.warn('Guias TISS: escuta da nuvem —', err && (err.code || err.message))
        if (primeiro) { primeiro = false; resolve(false) }
      })
    })
  }

  // ---------------------------------------------------------------------------
  // Começo: cópia do navegador, formato anterior e primeira carga
  // ---------------------------------------------------------------------------

  // Dados guardados pelo formato anterior (localStorage desta conta, ou os antigos sem conta).
  let antigosCache = null
  function dadosAntigosLocais() {
    if (antigosCache) return antigosCache
    const chave = Db.chavePadrao + ':' + email
    let texto = Db.lerLocal(chave)
    if (!texto) {
      const antigo = Db.lerLocal(Db.chavePadrao)
      if (antigo && !Db.lerLocal(Db.chavePadrao + ':migrado') && temConteudo(antigo)) {
        texto = antigo
        try { localStorage.setItem(Db.chavePadrao + ':migrado', email) } catch (e) { /* ok */ }
      }
    }
    let meta = {}
    try { meta = JSON.parse(localStorage.getItem('guias-tiss:nuvem:' + email) || '{}') } catch (e) { /* ok */ }
    antigosCache = { texto: texto, pendente: !!meta.pendente, base: Db.lerLocal('guias-tiss:base:' + email) }
    return antigosCache
  }

  function temConteudo(texto) {
    try {
      const d = typeof texto === 'string' ? JSON.parse(texto) : texto
      return LISTAS.some(function (k) { return Array.isArray(d[k]) && d[k].length })
    } catch (e) { return false }
  }

  // Formato anterior na nuvem: dados/{email} + partes.
  function baixarAntigo() {
    const ref = db.collection('dados').doc(email)
    return comTempo(ref.get(), 15000).then(function (snap) {
      if (!snap.exists) return null
      const m = snap.data()
      const ps = []
      for (let i = 0; i < m.partes; i++) ps.push(ref.collection('partes').doc(String(i)).get())
      return comTempo(Promise.all(ps), 20000).then(function (snaps) {
        return snaps.map(function (s) { return s.exists ? s.data().texto : '' }).join('')
      })
    }).catch(function () { return null })
  }

  // Passa a conta para o formato novo (uma vez, no primeiro computador que entrar).
  function migrar() {
    // Trava: só um computador migra.
    return db.runTransaction(function (tx) {
      return tx.get(conta()).then(function (s) {
        const c = s.exists ? s.data() : null
        if (c && c.migrado) return 'pronto'
        if (c && c.migrando && c.migrando !== dispositivo && Date.now() - ms(c.migrandoEm) < 5 * 60000) return 'outro'
        tx.set(conta(), { migrando: dispositivo, migrandoEm: agoraServidor() }, { merge: true })
        return 'eu'
      })
    }).then(function (quem) {
      if (quem === 'pronto') return
      if (quem === 'outro') return esperarMigracao()
      const local = dadosAntigosLocais()
      return baixarAntigo().then(function (remotoTexto) {
        let estado = null
        if (remotoTexto && local.texto && local.pendente && window.Mesclar) {
          estado = Mesclar.juntar(local.base ? JSON.parse(local.base) : null, JSON.parse(local.texto), JSON.parse(remotoTexto)).dados
        } else if (remotoTexto) estado = JSON.parse(remotoTexto)
        else if (local.texto) estado = JSON.parse(local.texto)
        Db.usarEstado(estado)
        // Registros e números, em lotes de gravação.
        const regs = registrosDe(Db.state)
        const ops = []
        Object.keys(regs).forEach(function (id) {
          ops.push(['set', registros().doc(id), { tipo: regs[id].lista, id: regs[id].id, dados: regs[id].json, apagado: false, versao: 1, alteradoEm: agoraServidor(), dispositivo: dispositivo }])
        })
        const usados = {}
        Db.state.guides.forEach(function (g) {
          const k = chaveNumero(g)
          if (k && !usados[k]) { usados[k] = true; ops.push(['set', numeros().doc(k), { doc: docId('guides', g.id) }]) }
        })
        const contadorLote = {}
        Db.state.operators.forEach(function (o) { contadorLote[o.id] = o.lastLoteNumber || 0 })
        let cadeia = Promise.resolve()
        for (let i = 0; i < ops.length; i += 400) {
          const fatia = ops.slice(i, i + 400)
          cadeia = cadeia.then(function () {
            const b = db.batch()
            fatia.forEach(function (o) { b.set(o[1], o[2]) })
            return comTempo(b.commit(), 30000)
          })
        }
        return cadeia.then(function () {
          return comTempo(conta().set({
            migrado: true, migradoEm: agoraServidor(), migrando: null, formato: 2,
            loteId: Db.state.seq.lote || 0, loteNumero: contadorLote
          }, { merge: true }), 15000)
        }).then(function () {
          espelho = {}
          Object.keys(regs).forEach(function (id) { espelho[id] = { v: 1, j: regs[id].json } })
          return comTempo(conta().get(), 15000).then(function (s) { ultimoSync = ms(s.data().migradoEm) })
        })
      })
    })
  }

  function esperarMigracao() {
    let n = 0
    return new Promise(function (resolve, reject) {
      const t = setInterval(function () {
        n++
        conta().get().then(function (s) {
          if (s.exists && s.data().migrado) { clearInterval(t); resolve() } else if (n > 40) { clearInterval(t); reject(new Error('migração demorando')) }
        }).catch(function () { /* tenta de novo */ })
      }, 3000)
    })
  }

  // No formato anterior, quando duas pessoas salvavam ao mesmo tempo, um beneficiário recém-cadastrado
  // podia se perder (a guia ficava sem nome). Se a cópia antiga deste computador ainda tiver o beneficiário
  // de uma guia que está sem beneficiário, ele volta.
  function recuperarBeneficiarios() {
    try {
      const semNome = Db.state.guides.filter(function (g) { return g.patientId != null && !Db.byId(Db.state.patients, g.patientId) })
      if (!semNome.length) return
      const textos = [Db.lerLocal(Db.chavePadrao + ':' + email), Db.lerLocal(Db.chavePadrao)]
      const achados = {}
      textos.forEach(function (t) {
        if (!t) return
        let d = null
        try { d = JSON.parse(t) } catch (e) { return }
        ;(d.patients || []).forEach(function (p) { if (!achados[p.id]) achados[p.id] = p })
      })
      let voltaram = 0
      semNome.forEach(function (g) {
        const p = achados[g.patientId]
        if (p && !Db.byId(Db.state.patients, p.id)) { Db.state.patients.push(p); voltaram++ }
      })
      if (voltaram) {
        Db.save()
        aviso(voltaram === 1 ? '1 beneficiário que tinha se perdido foi recuperado.' : voltaram + ' beneficiários que tinham se perdido foram recuperados.')
      }
    } catch (e) { /* segue */ }
  }

  // Computador sem cópia (ou cópia de outro formato): baixa todos os registros.
  function cargaCompleta() {
    return comTempo(registros().get(), 60000).then(function (snap) {
      const docs = []
      espelho = {}
      ultimoSync = 0
      snap.docs.forEach(function (d) {
        const x = d.data()
        docs.push(x)
        espelho[d.id] = { v: x.versao, j: x.apagado ? null : x.dados }
        if (ms(x.alteradoEm) > ultimoSync) ultimoSync = ms(x.alteradoEm)
      })
      Db.usarEstado(estadoDe(docs))
    })
  }

  return {
    // Chamado pelo acesso.js depois do login, antes de mostrar o app.
    iniciar: function (user) {
      email = String(user.email || '').trim().toLowerCase()
      if (!email) return Promise.resolve()
      Db.aoSalvar(agendar)
      return Armazem.ler(chaveArmazem()).then(function (copia) {
        if (copia && copia.formato === 2 && copia.estado) {
          Db.usarEstado(JSON.parse(copia.estado))
          espelho = copia.espelho || {}
          ultimoSync = copia.ultimoSync || 0
        } else {
          // Ainda não há cópia no formato novo: mostra a antiga (se houver) enquanto carrega.
          const antigos = dadosAntigosLocais()
          Db.usarEstado(antigos.texto ? JSON.parse(antigos.texto) : null)
          espelho = {}
        }
        return obterDb()
      }).then(function (banco) {
        db = banco
        return comTempo(conta().get(), 12000)
      }).then(function (s) {
        const migrado = s.exists && s.data().migrado
        if (!migrado) return migrar()
        if (!Object.keys(espelho).length) return cargaCompleta()
      }).then(function () {
        pronto = true
        recuperarBeneficiarios()
        guardar()
        return comTempo(ouvir(), 15000).catch(function () { /* segue */ })
      }).then(function () {
        if (pendencias().length) { temPendencia = true; return enviar() }
        mudar('salvo')
      }).catch(function (err) {
        console.warn('Guias TISS: início da nuvem —', err && (err.code || err.message))
        // Sem internet: segue com a cópia do navegador e tenta de novo depois.
        pronto = !!db && Object.keys(espelho).length > 0
        mudar('offline')
        if (db) {
          clearTimeout(retry)
          retry = setTimeout(function () { window.Nuvem.tentar() }, 30000)
        }
      })
    },
    situacao: function () { return situacao },
    // Envia já o que estiver pendente (ex.: antes de imprimir). Sem internet, resolve do mesmo jeito.
    enviarAgora: function () {
      clearTimeout(timer)
      if (!pronto || !db) return Promise.resolve()
      return Promise.resolve(envio).then(function () { return enviar() }).catch(function () { /* segue */ })
    },
    // A internet voltou (ou nova tentativa): reconecta e envia o que ficou pendente.
    tentar: function () {
      if (!db) return
      if (!pronto) {
        comTempo(conta().get(), 12000).then(function (s) {
          if (!(s.exists && s.data().migrado)) return migrar()
          if (!Object.keys(espelho).length) return cargaCompleta().then(avisarTela)
        }).then(function () {
          pronto = true
          guardar()
          return ouvir()
        }).then(function () { return enviar() }).catch(function () {
          mudar('offline')
          clearTimeout(retry)
          retry = setTimeout(function () { window.Nuvem.tentar() }, 30000)
        })
        return
      }
      enviar()
    },
    // Lote: reserva id e número na nuvem e marca as guias, numa transação. Sem internet, recusa.
    reservarLote: function (guideIds, operatorId) {
      if (!pronto || !db) return Promise.reject(new Error('Para gerar lote é preciso estar conectado à internet (a nuvem garante que a mesma guia não entre em dois lotes).'))
      return window.Nuvem.enviarAgora().then(function () {
        return comTempo(db.runTransaction(function (tx) {
          const refs = guideIds.map(function (id) { return registros().doc(docId('guides', id)) })
          return Promise.all([tx.get(conta())].concat(refs.map(function (r) { return tx.get(r) }))).then(function (lidos) {
            const c = lidos[0].exists ? lidos[0].data() : {}
            lidos.slice(1).forEach(function (s, i) {
              const d = s.exists ? s.data() : null
              const g = d && d.dados ? JSON.parse(d.dados) : null
              if (!d || d.apagado) throw new Error('Uma das guias foi excluída em outro computador. Atualize a página.')
              if ((g && g.loteId != null) || d.reservaLote) {
                throw new Error('A guia ' + (g ? g.providerGuideNumber : guideIds[i]) + ' já entrou em outro lote (gerado em outro computador). Atualize a página.')
              }
            })
            const op = Db.byId(Db.state.operators, operatorId)
            const loteNumero = Object.assign({}, c.loteNumero || {})
            const numero = Math.max(Number(loteNumero[operatorId]) || 0, (op && op.lastLoteNumber) || 0) + 1
            const maiorLocal = Db.state.lotes.reduce(function (m, l) { return Math.max(m, Number(l.id) || 0) }, 0)
            const id = Math.max(Number(c.loteId) || 0, maiorLocal, Db.state.seq.lote || 0) + 1
            loteNumero[operatorId] = numero
            tx.set(conta(), { loteId: id, loteNumero: loteNumero }, { merge: true })
            refs.forEach(function (r) { tx.update(r, { reservaLote: id }) })
            return { id: id, number: String(numero) }
          })
        }), 20000)
      })
    },
    // Escolha do usuário num conflito: 'minha' sobrescreve a nuvem; 'outra' traz a versão da nuvem.
    resolverConflito: function (c, escolha) {
      delete conflitoAberto[c.docId]
      if (escolha === 'minha') {
        forcar[c.docId] = c.versao
      } else {
        espelho[c.docId] = { v: c.versao, j: c.outro }
        const lista = Db.state[c.lista]
        if (lista) {
          const i = lista.findIndex(function (x) { return docId(c.lista, x.id) === c.docId })
          if (c.outro === null) { if (i >= 0) lista.splice(i, 1) } else if (i >= 0) lista[i] = JSON.parse(c.outro)
          else lista.push(JSON.parse(c.outro))
        } else if (c.lista === '_conta' && c.outro) Object.assign(Db.state, JSON.parse(c.outro))
        guardar()
        avisarTela()
      }
      temPendencia = true
      clearTimeout(timer)
      timer = setTimeout(enviar, 300)
    },
    aoMudar: function (fn) { ouvintes.push(fn) },
    pendente: function () { return temPendencia || !!envio }
  }
})() : null

window.addEventListener('online', function () {
  if (window.Nuvem) Nuvem.tentar()
})
window.addEventListener('beforeunload', function (e) {
  if (window.Nuvem && Nuvem.pendente()) { e.preventDefault(); e.returnValue = '' }
})
