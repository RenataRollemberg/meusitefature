// Telas do Guias TISS. Cada seção é uma "página" desenhada dentro de <main id="app">,
// escolhida pelo endereço depois do # (ex.: #guias, #guia/nova/consulta, #lote/3).
'use strict'

;(function () {
  const app = document.getElementById('app')

  // ---------------------------------------------------------------------------
  // Utilidades de tela
  // ---------------------------------------------------------------------------

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
  }

  function $(sel, root) {
    return (root || app).querySelector(sel)
  }

  function $$(sel, root) {
    return Array.prototype.slice.call((root || app).querySelectorAll(sel))
  }

  function options(list, selected, placeholder) {
    const first = placeholder !== undefined ? '<option value="">' + esc(placeholder) + '</option>' : ''
    return first + list.map(function (o) {
      return '<option value="' + esc(o.value) + '"' + (String(o.value) === String(selected) ? ' selected' : '') + '>' +
        esc(o.label) + '</option>'
    }).join('')
  }

  function operatorOptions(selected, placeholder) {
    return options(Repo.operators().map(function (o) { return { value: o.id, label: o.name } }), selected, placeholder)
  }

  let toastTimer = null
  function toast(message, isError) {
    const el = document.getElementById('toast')
    el.textContent = message
    el.className = 'toast show' + (isError ? ' error' : '')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { el.className = 'toast' }, isError ? 5000 : 2600)
  }

  function errorBox(err) {
    const details = err && err.details
    return '<div class="alert error" role="alert"><strong>' + esc(err.message || err) + '</strong>' +
      (details && details.length
        ? '<ul>' + details.map(function (d) { return '<li>' + esc(d) + '</li>' }).join('') + '</ul>'
        : '') + '</div>'
  }

  function showError(container, err) {
    container.innerHTML = errorBox(err)
    container.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  function go(hash) {
    if (location.hash === hash) render()
    else location.hash = hash
  }

  function localDateTime(utc) {
    const d = new Date(String(utc).replace(' ', 'T') + 'Z')
    if (Number.isNaN(d.getTime())) return utc
    return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  }

  // Baixa um texto como arquivo. latin1 = cada caractere vira um byte (XML ISO-8859-1).
  function download(fileName, text, type, latin1) {
    let data = text
    if (latin1) {
      data = new Uint8Array(text.length)
      for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i) & 0xff
    }
    const blob = new Blob([data], { type: type })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(function () { URL.revokeObjectURL(url) }, 1000)
  }

  function guideTypeLabel(type) {
    return type === 'sadt' ? 'SP/SADT' : type === 'honorarios' ? 'Honorários' : 'Consulta'
  }

  // Campo de busca na TUSS: mostra até 30 resultados e chama onPick(codigo, nome).
  function attachTuss(input, onPick) {
    const box = document.createElement('div')
    box.className = 'tuss-results'
    box.hidden = true
    input.parentNode.classList.add('tuss')
    input.parentNode.appendChild(box)
    input.setAttribute('autocomplete', 'off')
    let timer = null
    input.addEventListener('input', function () {
      clearTimeout(timer)
      timer = setTimeout(function () {
        const found = Tuss.search(input.value, 30)
        if (!found.length) {
          box.hidden = true
          return
        }
        box.innerHTML = found.map(function (p) {
          return '<button type="button" data-code="' + esc(p.code) + '" data-name="' + esc(p.name) + '">' +
            '<span class="code mono">' + esc(p.code) + '</span><span>' + esc(p.name) + '</span></button>'
        }).join('')
        box.hidden = false
      }, 120)
    })
    box.addEventListener('click', function (e) {
      const b = e.target.closest('button')
      if (!b) return
      box.hidden = true
      input.value = ''
      onPick(b.dataset.code, b.dataset.name)
    })
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') box.hidden = true
    })
    document.addEventListener('click', function (e) {
      if (!input.parentNode.contains(e.target)) box.hidden = true
    })
  }

  function setNav(section) {
    $$('[data-nav]', document).forEach(function (a) {
      if (a.dataset.nav === section) a.setAttribute('aria-current', 'page')
      else a.removeAttribute('aria-current')
    })
  }

  function updateContractorNote() {
    const el = document.getElementById('contractor-note')
    const c = Repo.current()
    el.hidden = !c
    if (c) {
      el.innerHTML = '<div>Contratado</div><strong>' + esc(Repo.contractorName(c)) + '</strong>' +
        (Db.state.contractors.length > 1 ? '<br><a href="#contratados">Trocar</a>' : '')
    }
  }

  // ----- Conflitos (js/nuvem.js): mesma guia, beneficiário etc. alterado em dois computadores
  const filaConflitos = []
  let conflitoNaTela = false
  function descreverConflito(c) {
    const x = JSON.parse(c.meu || c.outro || '{}')
    if (c.lista === 'guides') {
      const p = Repo.patient(x.patientId)
      return 'a guia nº ' + (x.providerGuideNumber || '?') + (p ? ' (' + p.name + ')' : '')
    }
    if (c.lista === 'patients') return 'o beneficiário ' + (x.name || '')
    if (c.lista === 'operators') return 'o convênio ' + (x.name || '')
    if (c.lista === 'contractors') return 'o contratado ' + (x.name || x.cnpj || '')
    if (c.lista === 'doctors') return 'o médico ' + (x.professionalName || '')
    if (c.lista === 'lotes') return 'o lote ' + (x.number || '')
    return 'as configurações da conta'
  }
  function mostrarConflito() {
    if (conflitoNaTela || !filaConflitos.length) return
    conflitoNaTela = true
    const c = filaConflitos.shift()
    const tela = document.createElement('div')
    tela.className = 'acesso-bloqueio'
    tela.setAttribute('role', 'dialog')
    tela.setAttribute('aria-modal', 'true')
    const desc = descreverConflito(c)
    tela.innerHTML = '<div class="acesso-bloqueio__caixa"><h2>Alterado em outro computador</h2>' +
      '<p>Outra pessoa mudou ' + esc(desc) + (c.outro === null ? ' (excluiu)' : '') + ' enquanto você também mexia' + (c.meu === null ? ' (você excluiu)' : '') + '.</p>' +
      '<p>Qual versão deve ficar?</p>' +
      '<div class="form-actions"><button class="btn solid" data-c="minha">Ficar com a minha</button>' +
      '<button class="btn" data-c="outra">Ficar com a da outra pessoa</button></div></div>'
    tela.addEventListener('click', function (ev) {
      const b = ev.target.closest && ev.target.closest('[data-c]')
      if (!b) return
      window.Nuvem.resolverConflito(c, b.getAttribute('data-c'))
      tela.remove()
      conflitoNaTela = false
      if (b.getAttribute('data-c') === 'outra') toast('Ficou a versão da outra pessoa.')
      mostrarConflito()
    })
    document.body.appendChild(tela)
  }

  // Imprime depois de a guia estar gravada na nuvem: se outra pessoa salvou ao mesmo tempo, a guia
  // pode ganhar outro id ou número na junção (js/mesclar.js); acha de novo pelo código único (uid).
  function imprimirDepoisDeSalvar(saved, janela) {
    if (!window.Nuvem) {
      try { Impressao.print(saved) } catch (err) { toast(err.message, true) }
      return
    }
    const uid = saved.uid
    window.Nuvem.enviarAgora().then(function () {
      const g = (uid && Db.state.guides.find(function (x) { return x.uid === uid })) || Repo.guide(saved.id) || saved
      // Sem internet, o número de guia automático ainda não foi confirmado na nuvem.
      const semNuvem = window.Nuvem.situacao() === 'offline' || window.Nuvem.situacao() === 'erro'
      const op = Repo.operator(g.operatorId)
      if (semNuvem && op && op.sequentialGuideNumbers &&
        !confirm('Sem conexão com a nuvem: o número desta guia (' + g.providerGuideNumber + ') ainda não foi confirmado e pode mudar se outra pessoa usar o mesmo número ao mesmo tempo. Imprimir mesmo assim?')) {
        if (janela) janela.close()
        return
      }
      try { Impressao.print(g, janela) } catch (err) { toast(err.message, true) }
    })
  }

  function imprimirGuia(g) {
    if (!g) return toast('Guia não encontrada. Atualize a página.', true)
    if (window.Nuvem && window.Nuvem.pendente()) return imprimirDepoisDeSalvar(g, Impressao.abrirJanela())
    try { Impressao.print(g) } catch (err) { toast(err.message, true) }
  }

  const TEXTO_NUVEM = {
    carregando: 'Carregando seus dados…',
    salvo: 'Dados salvos na nuvem ✓',
    salvando: 'Salvando na nuvem…',
    offline: 'Sem internet: salvo neste computador. Envio quando a conexão voltar.',
    erro: 'Atenção: a nuvem recusou a gravação. Faça backup e fale com o suporte.'
  }

  function updateStorageNote() {
    const note = document.getElementById('storage-note')
    if (window.Nuvem && Db.storageOk()) {
      const sit = window.Nuvem.situacao()
      note.textContent = TEXTO_NUVEM[sit] || TEXTO_NUVEM.salvo
      note.classList.toggle('warn', sit === 'offline' || sit === 'erro')
      return
    }
    if (Db.storageOk()) {
      note.textContent = 'Dados gravados neste navegador'
      note.classList.remove('warn')
    } else {
      note.textContent = 'Atenção: este navegador não está gravando. Faça backup.'
      note.classList.add('warn')
    }
  }

  // ---------------------------------------------------------------------------
  // Roteamento
  // ---------------------------------------------------------------------------

  const routes = [
    [/^guias$/, 'guias', viewGuides],
    [/^guia\/nova\/(consulta|sadt|honorarios)$/, 'guias', function (m) { viewGuideForm(null, m[1]) }],
    [/^guia\/nova\/modelo\/(\d+)$/, 'guias', function (m) { viewGuideForm(null, null, Number(m[1])) }],
    [/^modelos$/, 'guias', viewModelos],
    [/^guia\/(\d+)$/, 'guias', function (m) { viewGuideForm(Number(m[1])) }],
    [/^lotes$/, 'lotes', viewLotes],
    [/^lote\/(\d+)$/, 'lotes', function (m) { viewLote(Number(m[1])) }],
    [/^beneficiarios$/, 'beneficiarios', viewPatients],
    [/^beneficiario\/(novo|\d+)$/, 'beneficiarios', function (m) { viewPatientForm(m[1] === 'novo' ? null : Number(m[1])) }],
    [/^convenios$/, 'convenios', viewOperators],
    [/^convenio\/(novo|\d+)$/, 'convenios', function (m) { viewOperatorForm(m[1] === 'novo' ? null : Number(m[1])) }],
    [/^prestador$/, 'prestador', viewPrestador],
    [/^contratados$/, 'prestador', viewContractors],
    [/^contratado\/(novo|\d+)$/, 'prestador', function (m) { viewContractorForm(m[1] === 'novo' ? null : Number(m[1])) }],
    [/^medico\/(novo|\d+)$/, 'prestador', function (m) { viewDoctorForm(m[1] === 'novo' ? null : Number(m[1])) }],
    [/^backup$/, 'backup', viewBackup]
  ]

  function render() {
    const path = decodeURIComponent(location.hash.replace(/^#\/?/, '')) || 'guias'
    // Primeiro o contratado: sem ele não há convênios, guias nem lotes.
    const free = /^(contratados|contratado\/.*|backup)$/.test(path)
    if (!free && !Db.state.contractors.length) return go('#contratado/novo')
    if (!free && !Repo.current()) return go('#contratados')
    updateContractorNote()
    for (let i = 0; i < routes.length; i++) {
      const m = path.match(routes[i][0])
      if (m) {
        setNav(routes[i][1])
        routes[i][2](m)
        updateStorageNote()
        app.focus({ preventScroll: true })
        window.scrollTo(0, 0)
        return
      }
    }
    go('#guias')
  }

  window.addEventListener('hashchange', render)
  // Duas pessoas mudaram o mesmo registro ao mesmo tempo: pergunta qual versão fica.
  window.addEventListener('guias-tiss:conflito', function (e) { (e.detail || []).forEach(function (c) { filaConflitos.push(c) }); mostrarConflito() })
  // Avisos de outros módulos (ex.: prestador que já está em outra conta).
  window.addEventListener('guias-tiss:aviso', function (e) { if (e.detail) toast(e.detail, true) })
  if (window.Nuvem) window.Nuvem.aoMudar(updateStorageNote)
  // Dados trocados pela nuvem (ao entrar ou vindos de outro computador): redesenha a tela,
  // menos no meio de um formulário (para não perder o que está sendo digitado).
  window.addEventListener('guias-tiss:dados-atualizados', function (e) {
    const path = decodeURIComponent(location.hash.replace(/^#\/?/, ''))
    const inicial = e.detail && e.detail.inicial
    if (!inicial && /\//.test(path) && Db.state.contractors.length) { updateStorageNote(); return toast('Dados atualizados de outro computador. Salve ou volte para ver as mudanças.') }
    Repo.currentId = null
    // Antes dos dados chegarem, a tela pode ter ido para "novo contratado": volta para as guias.
    if (inicial && /^contratado(s|\/novo)$/.test(path) && Db.state.contractors.length) return go('#guias')
    render()
  })

  // ---------------------------------------------------------------------------
  // Guias
  // ---------------------------------------------------------------------------

  const guideFilter = { operatorId: '', doctorId: '', status: 'pending', guideType: '', query: '', ordem: lerOrdemGuias() }

  // Ordem da lista de guias (fica lembrada neste navegador).
  function lerOrdemGuias() {
    try { return localStorage.getItem('guias-tiss:ordem-guias') || 'data' } catch (e) { return 'data' }
  }
  function ordenarGuias(lista, ordem) {
    const nome = function (g) { const p = Repo.patient(g.patientId); return p ? p.name : '' }
    const num = function (g) { return String(g.providerGuideNumber || '') }
    const porData = function (a, b) { return (b.serviceDate || '').localeCompare(a.serviceDate || '') || b.id - a.id }
    if (ordem === 'nome') {
      return lista.slice().sort(function (a, b) {
        return nome(a).localeCompare(nome(b), 'pt-BR', { sensitivity: 'base' }) || porData(a, b)
      })
    }
    if (ordem === 'nome-desc') {
      return lista.slice().sort(function (a, b) {
        return nome(b).localeCompare(nome(a), 'pt-BR', { sensitivity: 'base' }) || porData(a, b)
      })
    }
    if (ordem === 'numero') {
      return lista.slice().sort(function (a, b) { return num(a).localeCompare(num(b), 'pt-BR', { numeric: true }) })
    }
    if (ordem === 'data-asc') return lista.slice().sort(function (a, b) { return -porData(a, b) })
    return lista // padrão: data mais recente primeiro (como já vem)
  }

  // Com um médico só, a tela de guias fica como sempre foi.
  function manyDoctors() {
    return Repo.doctorsOf(Repo.current()).length > 1
  }

  function doctorOptions(selected, placeholder) {
    return options(Repo.doctorsOf(Repo.current()).map(function (d) { return { value: d.id, label: d.professionalName || 'Médico sem nome' } }), selected, placeholder)
  }

  // A próxima guia já vem com o último médico usado.
  let lastDoctorId = null

  function firstSteps() {
    const c = Repo.current()
    const steps = [
      { done: Repo.doctorsOf(c).some(function (d) { return d.professionalName && d.councilNumber && d.cbos }), text: 'Cadastre o médico em Prestador', href: '#prestador' },
      { done: Repo.operators().length > 0, text: 'Cadastre ao menos um convênio', href: '#convenio/novo' },
      { done: Object.keys(c.byOperator).some(function (k) { return (c.byOperator[k].prices || []).length > 0 }), text: 'Cadastre os valores que cada convênio paga (no cadastro do convênio)', href: '#convenios' },
      { done: Db.state.patients.length > 0, text: 'Cadastre um beneficiário (ou cadastre direto na guia)', href: '#beneficiario/novo' },
      { done: Db.state.guides.some(function (g) { return g.contractorId === c.id }), text: 'Emita a primeira guia', href: '#guia/nova/consulta' }
    ]
    if (steps.every(function (x) { return x.done })) return ''
    return '<div class="card" style="margin-bottom:20px"><h2>Primeiros passos</h2><ol class="steps">' +
      steps.map(function (x) {
        return '<li class="' + (x.done ? 'done' : '') + '"><span class="dot">' + (x.done ? '✓' : '') + '</span>' +
          (x.done ? '<span>' + esc(x.text) + '</span>' : '<a href="' + x.href + '">' + esc(x.text) + '</a>') + '</li>'
      }).join('') + '</ol></div>'
  }

  function viewGuides() {
    const operatorId = guideFilter.operatorId ? Number(guideFilter.operatorId) : null
    const showDoctor = manyDoctors()
    const doctorId = showDoctor && guideFilter.doctorId ? Number(guideFilter.doctorId) : null
    const guides = ordenarGuias(Repo.guides({ contractorId: Repo.current().id, operatorId: operatorId, doctorId: doctorId, status: guideFilter.status, guideType: guideFilter.guideType, query: guideFilter.query }), guideFilter.ordem)
    const rows = guides.map(function (g) {
      const patient = Repo.patient(g.patientId)
      const operator = Repo.operator(g.operatorId)
      const lote = g.loteId ? Repo.lote(g.loteId) : null
      return '<tr>' +
        '<td>' + (g.loteId ? '' : '<input type="checkbox" data-select="' + g.id + '" aria-label="Selecionar guia ' + esc(g.providerGuideNumber) + '">') + '</td>' +
        '<td class="mono nowrap">' + esc(g.providerGuideNumber) + '</td>' +
        '<td><span class="tag' + (g.guideType === 'sadt' ? ' teal' : g.guideType === 'honorarios' ? ' amber' : '') + '">' + guideTypeLabel(g.guideType) + '</span></td>' +
        '<td class="nowrap">' + Fmt.date(g.serviceDate) + '</td>' +
        '<td>' + esc(patient ? patient.name : '—') + '</td>' +
        (showDoctor ? '<td>' + esc(Repo.doctorOf(g).professionalName) + '</td>' : '') +
        '<td>' + esc(operator ? operator.name : '—') + '</td>' +
        '<td class="num">' + Fmt.money(Calc.guideTotal(g)) + '</td>' +
        '<td>' + (lote ? '<a href="#lote/' + lote.id + '" class="tag gray">Lote ' + esc(lote.number) + '</a>' : '<span class="tag amber">Pendente</span>') +
          (g.glosa && g.glosa.situacao === 'reapresentar' ? ' <a href="#lote/' + g.glosa.loteId + '" class="tag red" title="Glosa ' + esc(g.glosa.codigo) + ' no lote original">Reapresentar</a>' : '') +
          (g.glosa && lote && g.glosa.loteId === lote.id && g.glosa.situacao === 'glosada' ? ' <span class="tag red">Glosa ' + esc(g.glosa.codigo) + '</span>' : '') + '</td>' +
        '<td class="row-actions">' +
        '<button class="link-btn" data-print="' + g.id + '">Imprimir</button>' +
        (g.loteId ? '' : '<a class="link-btn" href="#guia/' + g.id + '">Editar</a>' +
          '<button class="link-btn danger" data-delete="' + g.id + '">Excluir</button>') +
        '</td></tr>'
    }).join('')

    app.innerHTML =
      '<div class="page-head"><div><h1>Guias</h1><p class="sub">Emita as guias e junte as pendentes em um lote XML.</p></div>' +
      '<div class="actions"><a class="btn solid" href="#guia/nova/consulta">Nova guia de consulta</a>' +
      '<a class="btn" href="#guia/nova/sadt">Nova guia SP/SADT</a>' +
      '<a class="btn" href="#guia/nova/honorarios">Nova guia de honorários</a>' +
      '<a class="btn" href="#modelos">Modelos' + (Repo.modelos().length ? ' (' + Repo.modelos().length + ')' : '') + '</a>' +
      (guides.length ? '<button class="btn" id="excel-guias" title="Planilha com as guias que estão na lista (com os filtros escolhidos)">Exportar para Excel</button>' : '') +
      '</div></div>' +
      firstSteps() +
      '<div class="filters">' +
      '<label class="field" style="flex:2 1 280px">Buscar<input id="f-query" type="search" placeholder="Nº da guia, beneficiário, CPF, carteirinha ou código…" value="' + esc(guideFilter.query) + '"></label>' +
      (showDoctor ? '<label class="field">Médico<select id="f-doctor">' + doctorOptions(guideFilter.doctorId, 'Todos') + '</select></label>' : '') +
      '<label class="field">Convênio<select id="f-operator">' + operatorOptions(guideFilter.operatorId, 'Todos') + '</select></label>' +
      '<label class="field">Situação<select id="f-status">' +
      options([{ value: 'pending', label: 'Pendentes (sem lote)' }, { value: 'batched', label: 'Em lote' }, { value: 'all', label: 'Todas' }], guideFilter.status) +
      '</select></label>' +
      '<label class="field">Tipo<select id="f-type">' +
      options([{ value: '', label: 'Todos' }, { value: 'consulta', label: 'Consulta' }, { value: 'sadt', label: 'SP/SADT' }, { value: 'honorarios', label: 'Honorários' }], guideFilter.guideType) +
      '</select></label>' +
      '<label class="field">Ordenar por<select id="f-ordem">' +
      options([{ value: 'data', label: 'Data (mais recente)' }, { value: 'data-asc', label: 'Data (mais antiga)' }, { value: 'nome', label: 'Beneficiário (A–Z)' }, { value: 'nome-desc', label: 'Beneficiário (Z–A)' }, { value: 'numero', label: 'Nº da guia' }], guideFilter.ordem) +
      '</select></label></div>' +
      '<div id="selection"></div><div id="msg"></div>' +
      '<div class="table-wrap">' +
      (guides.length
        ? '<table class="list"><thead><tr><th><input type="checkbox" id="select-all" aria-label="Selecionar todas as pendentes"></th>' +
          '<th>Nº</th><th>Tipo</th><th>Data</th><th>Beneficiário</th>' + (showDoctor ? '<th>Médico</th>' : '') + '<th>Convênio</th><th class="num">Valor</th><th>Lote</th><th></th></tr></thead>' +
          '<tbody>' + rows + '</tbody></table>'
        : '<p class="empty">' + (guideFilter.query
          ? 'Nenhuma guia encontrada para “' + esc(guideFilter.query) + '”' + (guideFilter.status !== 'all' ? ' nesta situação. <button class="link-btn" id="search-all">Buscar em todas</button>' : '.')
          : 'Nenhuma guia ' + (guideFilter.status === 'pending' ? 'pendente' : 'encontrada') + '.') + '</p>') +
      '</div>'

    let searchTimer = null
    $('#f-query').addEventListener('input', function (e) {
      clearTimeout(searchTimer)
      const value = e.target.value
      searchTimer = setTimeout(function () {
        guideFilter.query = value.trim()
        viewGuides()
        const input = $('#f-query')
        input.focus()
        input.setSelectionRange(input.value.length, input.value.length)
      }, 200)
    })
    if ($('#search-all')) {
      $('#search-all').addEventListener('click', function () { guideFilter.status = 'all'; viewGuides() })
    }
    if ($('#excel-guias')) {
      $('#excel-guias').addEventListener('click', function () {
        try {
          Espelho.guias(guides)
          toast('Planilha com ' + guides.length + ' guia(s) baixada.')
        } catch (err) {
          console.error(err)
          toast('Não foi possível gerar a planilha. Tente de novo.', true)
        }
      })
    }
    if ($('#f-doctor')) $('#f-doctor').addEventListener('change', function (e) { guideFilter.doctorId = e.target.value; viewGuides() })
    $('#f-operator').addEventListener('change', function (e) { guideFilter.operatorId = e.target.value; viewGuides() })
    $('#f-status').addEventListener('change', function (e) { guideFilter.status = e.target.value; viewGuides() })
    $('#f-type').addEventListener('change', function (e) { guideFilter.guideType = e.target.value; viewGuides() })
    $('#f-ordem').addEventListener('change', function (e) {
      guideFilter.ordem = e.target.value
      try { localStorage.setItem('guias-tiss:ordem-guias', e.target.value) } catch (err) { /* ok */ }
      viewGuides()
    })

    function selectedIds() {
      return $$('[data-select]').filter(function (c) { return c.checked }).map(function (c) { return Number(c.dataset.select) })
    }

    function updateSelection() {
      const ids = selectedIds()
      const bar = $('#selection')
      if (!ids.length) {
        bar.innerHTML = ''
        return
      }
      const total = ids.reduce(function (s, id) { return s + Calc.guideTotal(Repo.guide(id)) }, 0)
      bar.innerHTML = '<div class="selection-bar"><span><strong>' + ids.length + '</strong> guia(s) selecionada(s) · ' +
        Fmt.money(total) + '</span><button class="btn teal small" id="make-lote">Gerar lote XML</button></div>'
      $('#make-lote').addEventListener('click', function (e) {
        const ids = selectedIds()
        try { Repo.createLote(ids, { soConferir: true }) } catch (err) { return showError($('#msg'), err) }
        const avisos = Repo.avisosLote(ids)
        if (avisos.length && !confirm('Confira antes de gerar o lote:\n\n• ' + avisos.join('\n• ') + '\n\nDeseja continuar?')) return
        if (!window.Nuvem) {
          try {
            const lote = Repo.createLote(ids)
            toast('Lote ' + lote.number + ' gerado.')
            go('#lote/' + lote.id)
          } catch (err) { showError($('#msg'), err) }
          return
        }
        // Com a nuvem: confere, reserva o número e as guias na nuvem (uma guia nunca entra em dois lotes) e gera.
        let conferido
        try { conferido = Repo.createLote(ids, { soConferir: true }) } catch (err) { return showError($('#msg'), err) }
        const botao = e.target
        botao.disabled = true
        botao.textContent = 'Gerando…'
        window.Nuvem.reservarLote(ids, conferido.operatorId).then(function (reserva) {
          const lote = Repo.createLote(ids, { reserva: reserva })
          toast('Lote ' + lote.number + ' gerado.')
          go('#lote/' + lote.id)
        }).catch(function (err) {
          botao.disabled = false
          botao.textContent = 'Gerar lote XML'
          showError($('#msg'), err)
        })
      })
    }

    $('.table-wrap').addEventListener('change', function (e) {
      if (!e.target.matches('[data-select], #select-all')) return
      if (e.target.id === 'select-all') $$('[data-select]').forEach(function (c) { c.checked = e.target.checked })
      updateSelection()
    })

    $$('[data-print]').forEach(function (b) {
      b.addEventListener('click', function () {
        imprimirGuia(Repo.guide(Number(b.dataset.print)))
      })
    })
    $$('[data-delete]').forEach(function (b) {
      b.addEventListener('click', function () {
        const g = Repo.guide(Number(b.dataset.delete))
        if (!confirm('Excluir a guia ' + g.providerGuideNumber + '?')) return
        try {
          Repo.deleteGuide(g.id)
          toast('Guia excluída.')
          viewGuides()
        } catch (err) { toast(err.message, true) }
      })
    })
  }

  // ----- Formulário de guia (consulta e SP/SADT)

  const CONSULTATION_CODE = '10101012'

  // Solicitantes de fora (médicos que pedem o exame/terapia): não são cadastrados nem contam no plano.
  // Ficam só neste navegador, para o nome aparecer de novo na próxima guia.
  const Solicitantes = {
    chave: 'guias-tiss:solicitantes',
    lista: function () {
      try { return JSON.parse(localStorage.getItem(this.chave) || '[]') || [] } catch (e) { return [] }
    },
    lembrar: function (r) {
      if (!r || !r.professionalName || !r.councilNumber) return
      const id = [r.councilCode, r.councilNumber, r.councilUf].join('|')
      const nova = this.lista().filter(function (x) { return [x.councilCode, x.councilNumber, x.councilUf].join('|') !== id })
      nova.unshift(Object.assign({}, r, { sameAsExecutor: false }))
      try { localStorage.setItem(this.chave, JSON.stringify(nova.slice(0, 500))) } catch (e) { /* navegador cheio ou bloqueado */ }
    },
    esquecer: function (r) {
      const id = [r.councilCode, r.councilNumber, r.councilUf].join('|')
      const nova = this.lista().filter(function (x) { return [x.councilCode, x.councilNumber, x.councilUf].join('|') !== id })
      try { localStorage.setItem(this.chave, JSON.stringify(nova)) } catch (e) { /* ok */ }
    },
    rotulo: function (r) {
      const conselho = (TISS.COUNCILS.find(function (c) { return c.value === r.councilCode }) || {}).label || ''
      return r.professionalName + ' — ' + conselho + ' ' + r.councilNumber
    }
  }

  function emptySadt() {
    return {
      mainGuideNumber: '', authorizationDate: '', password: '', passwordValidity: '',
      requester: {
        sameAsExecutor: true, contractorIdType: 'codigo', contractorId: '', contractorName: '',
        professionalName: '', councilCode: '06', councilNumber: '', councilUf: Db.state.settings.councilUf || '33', cbos: ''
      },
      requestDate: '', character: '1', clinicalIndication: '', specialCoverage: '',
      serviceType: tipoAtendimentoPadrao() || '23', identifyExecutor: true, executorRole: '', procedures: [emptyItem()]
    }
  }

  function emptyItem() {
    return { date: '', startTime: '', endTime: '', tableCode: '22', code: '', description: '', quantity: 1, accessRoute: '', technique: '', factor: 1, unitValue: 0, role: '' }
  }

  // Outra despesa da SP/SADT (material, medicamento, taxa…).
  function emptyExpense(type) {
    const t = type || '03'
    const info = TISS.EXPENSE_TYPES.find(function (x) { return x.value === t })
    return { type: t, date: '', startTime: '', endTime: '', tableCode: info ? info.table : '19', code: '', description: '', quantity: 1, unit: '036', factor: 1, unitValue: 0, anvisa: '', manufacturerRef: '', operatingPermit: '' }
  }

  // Guia de honorários individuais (honorário do médico numa internação).
  function emptyHon() {
    const today = Fmt.today()
    return {
      requestGuideNumber: '', password: '',
      hospitalIdType: 'codigo', hospitalId: '', hospitalName: '', hospitalCnes: '',
      executorCode: '', startDate: today, endDate: today, issueDate: today,
      role: '00', procedures: [emptyItem()], team: [],
      expenses: [], sadtServiceType: '03', linkedSadtId: null
    }
  }

  // Outro profissional da equipe na guia de honorários (1º auxiliar, 2º auxiliar, anestesista…).
  function emptyMember(role) {
    return { role: role || '01', idType: 'cpf', id: '', name: '', councilCode: '06', councilNumber: '', councilUf: Db.state.settings.councilUf || '33', cbos: '' }
  }

  function memberHtml(m, i) {
    return '<div class="item" data-member="' + i + '">' +
      '<div class="item-head"><strong>PROFISSIONAL ' + (i + 2) + '</strong>' +
      '<button type="button" class="link-btn danger" data-remove-member="' + i + '">Remover</button></div>' +
      '<div class="grid">' +
      '<label class="field c4">Grau de participação <span class="req">*</span><select data-m="role">' + options(TISS.HONOR_PARTICIPATION, m.role) + '</select></label>' +
      '<label class="field c8">Nome do profissional <span class="req">*</span><input data-m="name" maxlength="70" value="' + esc(m.name) + '"></label>' +
      '<label class="field c3">Identificação<select data-m="idType">' + options([{ value: 'cpf', label: 'CPF' }, { value: 'codigo', label: 'Código no convênio' }], m.idType) + '</select></label>' +
      '<label class="field c3">CPF / código <span class="req">*</span><input class="code" data-m="id" maxlength="14" value="' + esc(m.id) + '"></label>' +
      '<label class="field c2">Conselho<select data-m="councilCode">' + options(TISS.COUNCILS, m.councilCode) + '</select></label>' +
      '<label class="field c2">Número <span class="req">*</span><input class="code" data-m="councilNumber" maxlength="15" value="' + esc(m.councilNumber) + '"></label>' +
      '<label class="field c2">UF<select data-m="councilUf">' + options(TISS.UFS, m.councilUf) + '</select></label>' +
      '<label class="field c12">CBO-S <span class="req">*</span><select data-m="cbos">' + options(TISS.CBOS.map(function (c) { return { value: c.value, label: c.value + ' — ' + c.label } }), m.cbos, 'Selecione…') + '</select></label>' +
      '</div></div>'
  }

  function readTeam() {
    return $$('[data-member]').map(function (el) {
      const get = function (k) { return $('[data-m="' + k + '"]', el).value }
      return {
        role: get('role'), idType: get('idType'), id: get('id').trim(), name: get('name').trim(),
        councilCode: get('councilCode'), councilNumber: get('councilNumber').trim(), councilUf: get('councilUf'), cbos: get('cbos')
      }
    })
  }

  function newGuide(type) {
    const ops = Repo.operators()
    const tuss = Tuss.find(CONSULTATION_CODE)
    const operatorId = ops.length === 1 ? ops[0].id : null
    const consulta = Repo.priceFor(operatorId, '22', CONSULTATION_CODE)
    return {
      guideType: type,
      contractorId: Repo.current().id,
      doctorId: Repo.current().doctorIds.indexOf(lastDoctorId) >= 0 ? lastDoctorId : Repo.current().doctorIds[0],
      sadt: type === 'sadt' ? emptySadt() : null,
      hon: type === 'honorarios' ? emptyHon() : null,
      operatorId: operatorId,
      patientId: null,
      providerGuideNumber: Repo.nextProviderGuideNumber(operatorId),
      operatorGuideNumber: '',
      cardNumber: '',
      newborn: false,
      serviceDate: Fmt.today(),
      consultationType: '1',
      accidentIndication: '9',
      serviceRegime: '01',
      procedure: {
        tableCode: '22',
        code: CONSULTATION_CODE,
        description: consulta && consulta.description ? consulta.description : tuss ? tuss.name : '',
        value: consulta ? consulta.value : 0
      },
      observation: ''
    }
  }

  // Na guia de honorários, cada item tem o seu grau de participação.
  let honorItems = false

  function itemHtml(p, i) {
    const total = Calc.sadtItemTotal({ quantity: p.quantity, unitValue: p.unitValue, factor: p.factor })
    const isHonItem = honorItems
    return '<div class="item" data-item="' + i + '">' +
      '<div class="item-head"><strong>ITEM ' + (i + 1) + '</strong>' +
      '<button type="button" class="link-btn danger" data-remove-item="' + i + '">Remover</button></div>' +
      '<div class="grid">' +
      '<label class="field c12">Buscar na TUSS<input data-tuss-item="' + i + '" placeholder="Código ou nome do procedimento…"></label>' +
      '<label class="field c2">Tabela<select data-k="tableCode">' + options(TISS.TABLES.map(function (t) { return { value: t.value, label: t.value } }), p.tableCode) + '</select></label>' +
      '<label class="field c3">Código <span class="req">*</span><input class="code" data-k="code" maxlength="10" value="' + esc(p.code) + '"></label>' +
      '<label class="field c7" style="grid-column:span 7">Descrição <span class="req">*</span><input data-k="description" maxlength="150" value="' + esc(p.description) + '"></label>' +
      '<label class="field c3">Data de execução<input type="date" data-k="date" value="' + esc(p.date) + '"><span class="hint">Vazio = data do atendimento</span></label>' +
      '<label class="field c2">Hora inicial<input type="time" data-k="startTime" value="' + esc(p.startTime) + '"></label>' +
      '<label class="field c2">Hora final<input type="time" data-k="endTime" value="' + esc(p.endTime) + '"></label>' +
      '<label class="field c2">Via de acesso<select data-k="accessRoute">' + options(TISS.SADT_ACCESS_ROUTES, p.accessRoute) + '</select></label>' +
      '<label class="field c3">Técnica<select data-k="technique">' + options(TISS.SADT_TECHNIQUES, p.technique) + '</select></label>' +
      (isHonItem
        ? '<label class="field c3">Grau de participação<select data-k="role">' + options([{ value: '', label: 'Igual ao da guia' }].concat(TISS.HONOR_PARTICIPATION), p.role || '') + '</select></label>'
        : '') +
      '<label class="field c2">Quantidade<input inputmode="numeric" data-k="quantity" value="' + esc(p.quantity) + '"></label>' +
      '<label class="field c2">Fator red./acrésc.<input inputmode="decimal" data-k="factor" value="' + esc(Fmt.number2(p.factor).replace(/\./g, '')) + '"></label>' +
      '<label class="field c3">Valor unitário (R$)<input inputmode="decimal" data-k="unitValue" value="' + esc(Fmt.moneyInput(p.unitValue)) + '"></label>' +
      '<div class="field c3" style="display:flex;flex-direction:column;justify-content:flex-end;gap:6px">' +
      '<span class="hint">Total do item</span><strong data-item-total>' + Fmt.money(total) + '</strong></div>' +
      '<div class="c12" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px"><button type="button" class="btn small" data-save-item-value="' + i + '">Salvar valor no convênio</button>' +
      '<span class="hint" data-price-hint></span></div>' +
      (isHonItem ? '' :
        '<div class="c12 repetir">' +
        '<span><strong>Sessões repetidas?</strong> Total de</span>' +
        '<input inputmode="numeric" data-repeat-n="' + i + '" value="" placeholder="ex.: 4" aria-label="Total de sessões">' +
        '<span>sessões, a cada</span>' +
        '<input inputmode="numeric" data-repeat-days="' + i + '" value="7" aria-label="Intervalo em dias">' +
        '<span>dias</span>' +
        '<label class="check" style="margin:0"><input type="checkbox" data-repeat-sunday="' + i + '" checked>' + (pulaFeriadosRJ() ? 'Pular domingos e feriados (RJ)' : 'Pular domingos') + '</label>' +
        '<button type="button" class="btn small" data-repeat-item="' + i + '">Gerar sessões</button>' +
        '<span class="hint">Cria os itens seguidos na guia, cada um com a sua data, a partir da data de execução deste item. ' + (pulaFeriadosRJ() ? 'Com "Pular domingos e feriados" marcado, domingos e feriados (nacionais, do estado e do município do Rio) passam para o próximo dia útil e a contagem continua dali.' : 'Com "Pular domingos" marcado, o domingo passa para segunda e a contagem continua dali (ex.: diário = segunda a sábado).') + '</span></div>') +
      '</div></div>'
  }

  // Pula também feriados do RJ quando a Remasol marcou "Pular feriados do RJ" no painel para esta conta
  // (ou, se a opção nunca foi salva, quando o e-mail está em FERIADOS_RJ_MD5 no firebase-config.js).
  function pulaFeriadosRJ() {
    try {
      if (!window.Feriados || !window.Assinatura) return false
      const c = window.Assinatura.cliente && window.Assinatura.cliente()
      if (c && typeof c.feriadosRJ === 'boolean') return c.feriadosRJ
      return typeof FERIADOS_RJ_MD5 !== 'undefined' && typeof md5 === 'function' && window.Assinatura.email &&
        FERIADOS_RJ_MD5.indexOf(md5(String(window.Assinatura.email() || '').trim().toLowerCase())) !== -1
    } catch (e) { return false }
  }

  // Data de "aaaa-mm-dd" somando dias (sem problema de fuso horário).
  function somarDias(iso, dias) {
    const p = String(iso).split('-').map(Number)
    const d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias))
    return d.toISOString().slice(0, 10)
  }

  function readItems() {
    return $$('[data-item]').map(function (el) {
      const get = function (k) { return $('[data-k="' + k + '"]', el).value }
      return {
        date: get('date'),
        startTime: get('startTime'),
        endTime: get('endTime'),
        tableCode: get('tableCode'),
        code: get('code').trim(),
        description: get('description').trim(),
        quantity: Math.round(Number(get('quantity').replace(/\D/g, '')) || 0),
        accessRoute: get('accessRoute'),
        technique: get('technique'),
        factor: Fmt.parseMoney(get('factor')),
        unitValue: Fmt.parseMoney(get('unitValue')),
        role: $('[data-k="role"]', el) ? get('role') : ''
      }
    })
  }

  function expenseHtml(e, i) {
    return '<div class="item" data-expense="' + i + '">' +
      '<div class="item-head"><strong>DESPESA ' + (i + 1) + '</strong>' +
      '<button type="button" class="link-btn danger" data-remove-expense="' + i + '">Remover</button></div>' +
      '<div class="grid">' +
      '<label class="field c4">Tipo <span class="req">*</span><select data-e="type">' + options(TISS.EXPENSE_TYPES, e.type) + '</select></label>' +
      '<label class="field c2">Tabela<select data-e="tableCode">' + options(TISS.TABLES.map(function (t) { return { value: t.value, label: t.value } }), e.tableCode) + '</select></label>' +
      '<label class="field c3">Código <span class="req">*</span><input class="code" data-e="code" maxlength="10" value="' + esc(e.code) + '"></label>' +
      '<label class="field c3">Data<input type="date" data-e="date" value="' + esc(e.date) + '"><span class="hint">Vazio = data do atendimento</span></label>' +
      '<label class="field c12">Descrição <span class="req">*</span><input data-e="description" maxlength="150" value="' + esc(e.description) + '" placeholder="Ex.: Luva cirúrgica estéril nº 7,5 / Dipirona 500 mg/ml"></label>' +
      '<label class="field c4">Unidade de medida <span class="req">*</span><select data-e="unit">' + options(TISS.EXPENSE_UNITS, e.unit) + '</select></label>' +
      '<label class="field c2">Quantidade<input inputmode="decimal" data-e="quantity" value="' + esc(String(e.quantity).replace('.', ',')) + '"></label>' +
      '<label class="field c2">Fator red./acrésc.<input inputmode="decimal" data-e="factor" value="' + esc(Fmt.number2(e.factor).replace(/\./g, '')) + '"></label>' +
      '<label class="field c2">Valor unitário (R$)<input inputmode="decimal" data-e="unitValue" value="' + esc(Fmt.moneyInput(e.unitValue)) + '"></label>' +
      '<div class="field c2" style="display:flex;flex-direction:column;justify-content:flex-end;gap:6px">' +
      '<span class="hint">Total</span><strong data-expense-total>' + Fmt.money(Calc.expenseTotal(e)) + '</strong></div>' +
      '<label class="field c4">Registro ANVISA<input class="code" data-e="anvisa" maxlength="15" value="' + esc(e.anvisa) + '"></label>' +
      '<label class="field c4">Referência do fabricante<input data-e="manufacturerRef" maxlength="60" value="' + esc(e.manufacturerRef) + '"></label>' +
      '<label class="field c4">Autorização de funcionamento<input data-e="operatingPermit" maxlength="30" value="' + esc(e.operatingPermit) + '"></label>' +
      '</div></div>'
  }

  function readExpenses() {
    return $$('[data-expense]').map(function (el) {
      const get = function (k) { return $('[data-e="' + k + '"]', el).value }
      const q = String(get('quantity')).trim().replace(/\./g, '').replace(',', '.')
      return {
        type: get('type'),
        date: get('date'),
        startTime: '',
        endTime: '',
        tableCode: get('tableCode'),
        code: get('code').trim(),
        description: get('description').trim(),
        quantity: Number(q) || 0,
        unit: get('unit'),
        factor: Fmt.parseMoney(get('factor')),
        unitValue: Fmt.parseMoney(get('unitValue')),
        anvisa: get('anvisa').trim(),
        manufacturerRef: get('manufacturerRef').trim(),
        operatingPermit: get('operatingPermit').trim()
      }
    })
  }

  // Tipo de atendimento padrão da SP/SADT, definido pela Remasol no painel para esta conta (ex.: 03 — Outras terapias).
  function tipoAtendimentoPadrao() {
    const c = window.Assinatura && window.Assinatura.cliente && window.Assinatura.cliente()
    return (c && c.padraoTipoAtendimento) || ''
  }

  // Guia nova a partir de um modelo: tudo do modelo + número, data e contratado de agora.
  function guiaDoModelo(modelo, type) {
    if (!modelo) return newGuide(type)
    const base = newGuide(modelo.guideType)
    const g = Object.assign(base, Db.clone(modelo.dados))
    g.contractorId = Repo.current().id
    if (Repo.current().doctorIds.indexOf(g.doctorId) < 0) g.doctorId = base.doctorId
    if (g.operatorId && !Repo.operator(g.operatorId)) g.operatorId = base.operatorId
    if (g.patientId && !Repo.patient(g.patientId)) g.patientId = null
    g.providerGuideNumber = Repo.nextProviderGuideNumber(g.operatorId)
    g.serviceDate = Fmt.today()
    if (g.sadt && tipoAtendimentoPadrao()) g.sadt.serviceType = tipoAtendimentoPadrao()
    if (g.hon) g.hon.issueDate = Fmt.today()
    return g
  }

  function viewModelos() {
    const lista = Repo.modelos()
    const tipo = { consulta: 'Consulta', sadt: 'SP/SADT', honorarios: 'Honorários' }
    app.innerHTML =
      '<div class="page-head"><div><h1>Modelos de guia</h1><p class="sub">Guias prontas para não digitar tudo do zero. ' +
      'Para criar um modelo, preencha uma guia e clique em <strong>Salvar como modelo</strong>. Número, datas e senha não são guardados.</p></div>' +
      '<div class="actions"><a class="btn" href="#guias">Voltar para as guias</a></div></div>' +
      (lista.length
        ? '<div class="table-wrap"><table class="list"><thead><tr><th>Modelo</th><th>Tipo</th><th>Convênio</th><th>Beneficiário</th><th></th></tr></thead><tbody>' +
          lista.map(function (m) {
            const op = Repo.operator(m.dados.operatorId)
            const pa = Repo.patient(m.dados.patientId)
            return '<tr><td><strong>' + esc(m.nome) + '</strong></td><td>' + esc(tipo[m.guideType] || m.guideType) + '</td>' +
              '<td>' + esc(op ? op.name : '—') + '</td><td>' + esc(pa ? pa.name : '—') + '</td>' +
              '<td class="row-actions"><a class="btn small solid" href="#guia/nova/modelo/' + m.id + '">Usar</a>' +
              '<button class="link-btn danger" data-del-modelo="' + m.id + '">Excluir</button></td></tr>'
          }).join('') + '</tbody></table></div>'
        : '<div class="card"><p class="empty">Nenhum modelo ainda. Abra uma guia (nova ou existente), preencha e clique em <strong>Salvar como modelo</strong>.</p></div>')
    $$('[data-del-modelo]').forEach(function (b) {
      b.addEventListener('click', function () {
        const m = Repo.modelo(Number(b.dataset.delModelo))
        if (!m || !confirm('Excluir o modelo "' + m.nome + '"?')) return
        Repo.deleteModelo(m.id)
        toast('Modelo excluído.')
        viewModelos()
      })
    })
  }

  function viewGuideForm(id, type, modeloId) {
    const editing = !!id
    const modelo = !editing && modeloId ? Repo.modelo(modeloId) : null
    if (modeloId && !modelo) { toast('Modelo não encontrado.', true); return go('#modelos') }
    if (modelo && modelo.contractorId !== Repo.current().id && Repo.contractor(modelo.contractorId)) {
      Repo.setCurrent(modelo.contractorId)
      updateContractorNote()
    }
    if (modelo) type = modelo.guideType
    const existing = editing ? Repo.guide(id) : null
    if (editing && !existing) return go('#guias')
    if (existing && existing.contractorId !== Repo.current().id) {
      Repo.setCurrent(existing.contractorId)
      updateContractorNote()
    }
    if (!editing && !Repo.current().doctorIds.length) {
      toast('Cadastre o médico deste contratado antes de emitir guias.', true)
      return go('#prestador')
    }
    if (existing && existing.loteId !== null) {
      toast('Esta guia já está em um lote. Exclua o lote para alterá-la.', true)
      return go('#lote/' + existing.loteId)
    }
    const g = existing ? Db.clone(existing) : guiaDoModelo(modelo, type)
    const isSadt = g.guideType === 'sadt'
    const isHon = g.guideType === 'honorarios'
    const hasItems = isSadt || isHon
    honorItems = isHon
    const s = Db.state.settings
    const sadt = g.sadt
    if (isSadt && !sadt.expenses) sadt.expenses = []
    const hon = g.hon
    if (isHon && !hon.expenses) hon.expenses = []
    const linkedSadt = isHon && hon.linkedSadtId ? Repo.guide(hon.linkedSadtId) : null
    const patients = Repo.patients()
    const typeTitle = (isSadt ? 'SP/SADT' : isHon ? 'de honorários individuais' : 'de consulta') + (modelo ? ' — modelo "' + modelo.nome + '"' : '')

    const head =
      '<div class="page-head"><div><h1>' + (editing ? 'Editar guia ' : 'Nova guia ') + typeTitle + '</h1>' +
      (editing ? '<p class="sub mono">Nº ' + esc(g.providerGuideNumber) + '</p>' : '') + '</div></div>'

    const linkedNote = isSadt && g.linkedHonorId && Repo.guide(g.linkedHonorId)
      ? '<div class="alert warn">Esta SP/SADT foi gerada com as despesas da <a href="#guia/' + g.linkedHonorId + '">guia de honorários nº ' +
        esc(Repo.guide(g.linkedHonorId).providerGuideNumber) + '</a>. Altere as despesas por lá: ao salvar a guia de honorários, esta guia é refeita.</div>'
      : ''
    const noOps = Repo.operators().length === 0
      ? '<div class="alert warn">Nenhum convênio cadastrado. <a href="#convenio/novo">Cadastre um convênio</a> deste contratado antes de emitir guias.</div>'
      : ''

    const ident =
      '<div class="form-section">Identificação</div><div class="grid">' +
      (manyDoctors()
        ? '<label class="field c12">Médico executante <span class="req">*</span><select id="g-doctor"' + (g.linkedHonorId ? ' disabled' : '') + '>' + doctorOptions(g.doctorId) + '</select></label>'
        : '') +
      '<label class="field c4">Convênio <span class="req">*</span><select id="g-operator">' + operatorOptions(g.operatorId, 'Selecione…') + '</select></label>' +
      '<label class="field c4">Nº da guia no prestador <span class="req">*</span><input class="code" id="g-number" maxlength="20" value="' + esc(g.providerGuideNumber) + '"><span class="hint" id="g-number-hint"></span></label>' +
      '<label class="field c4">Nº da guia no convênio<input class="code" id="g-opnumber" maxlength="20" value="' + esc(g.operatorGuideNumber) + '"></label>' +
      (isSadt
        ? '<label class="field c3">Nº da guia principal<input class="code" id="s-main" maxlength="20" value="' + esc(sadt.mainGuideNumber) + '"></label>' +
          '<label class="field c3">Data da autorização<input type="date" id="s-authdate" value="' + esc(sadt.authorizationDate) + '"></label>' +
          '<label class="field c3">Senha<input class="code" id="s-password" maxlength="20" value="' + esc(sadt.password) + '"></label>' +
          '<label class="field c3">Validade da senha<input type="date" id="s-passvalid" value="' + esc(sadt.passwordValidity) + '"></label>'
        : '') +
      (isHon
        ? '<label class="field c4">Nº da guia de solicitação de internação <span class="req">*</span><input class="code" id="h-request" maxlength="20" value="' + esc(hon.requestGuideNumber) + '"></label>' +
          '<label class="field c4">Senha<input class="code" id="h-password" maxlength="20" value="' + esc(hon.password) + '"></label>'
        : '') +
      '</div><div id="ident-warn"></div>'

    const benef =
      '<div class="form-section">Beneficiário</div><div class="grid">' +
      '<label class="field c4">Buscar<input id="g-psearch" placeholder="Nome ou CPF…"></label>' +
      '<label class="field c8">Beneficiário <span class="req">*</span><select id="g-patient"></select></label>' +
      '<div class="c12" id="quick-patient"><button type="button" class="link-btn" id="qp-open">+ Cadastrar novo beneficiário aqui</button></div>' +
      '<label class="field c6">Número da carteirinha <span class="req">*</span><input class="code" id="g-card" maxlength="20" value="' + esc(g.cardNumber) + '"><span class="hint" id="card-hint"></span></label>' +
      '<label class="check c6"><input type="checkbox" id="g-newborn"' + (g.newborn ? ' checked' : '') + '>Atendimento a recém-nascido (RN)</label>' +
      '</div>'

    let solicit = ''
    if (isHon) {
      solicit =
        '<div class="form-section">Hospital / local do atendimento</div><div class="grid">' +
        '<label class="field c3">Identificação<select id="h-hidtype">' + options([{ value: 'codigo', label: 'Código na operadora' }, { value: 'cnpj', label: 'CNPJ' }], hon.hospitalIdType) + '</select></label>' +
        '<label class="field c3">Código / CNPJ <span class="req">*</span><input class="code" id="h-hid" maxlength="18" value="' + esc(hon.hospitalId) + '"></label>' +
        '<label class="field c4">Nome do hospital <span class="req">*</span><input id="h-hname" maxlength="70" value="' + esc(hon.hospitalName) + '"></label>' +
        '<label class="field c2">CNES<input class="code" id="h-hcnes" maxlength="7" value="' + esc(hon.hospitalCnes) + '"></label>' +
        '</div>' +
        '<div class="form-section">Contratado executante (você)</div><div class="grid">' +
        '<label class="field c4">Seu código no convênio<input class="code" id="h-execcode" maxlength="14" value="' + esc(hon.executorCode) + '">' +
        '<span class="hint">Vazio = código do prestador cadastrado no convênio</span></label>' +
        '<div class="c8 hint" style="grid-column:span 8;align-self:end">Nome, conselho, CBO e CNES vêm do cadastro em <a href="#prestador">Prestador</a>.</div>' +
        '</div>' +
        '<div class="form-section">Internação</div><div class="grid">' +
        '<label class="field c4">Início do faturamento <span class="req">*</span><input type="date" id="h-start" value="' + esc(hon.startDate) + '"></label>' +
        '<label class="field c4">Fim do faturamento<input type="date" id="h-end" value="' + esc(hon.endDate) + '"></label>' +
        '<label class="field c4">Data de emissão da guia <span class="req">*</span><input type="date" id="h-issue" value="' + esc(hon.issueDate) + '"></label>' +
        '</div>'
    }
    if (isSadt) {
      const r = sadt.requester
      solicit =
        '<div class="form-section">Solicitante</div>' +
        '<label class="check"><input type="checkbox" id="r-same"' + (r.sameAsExecutor ? ' checked' : '') + '>Eu mesmo solicitei (usar os dados do Prestador)</label>' +
        '<div class="grid" id="r-fields"' + (r.sameAsExecutor ? ' hidden' : '') + ' style="margin-top:10px">' +
        '<div class="c12 solicitante-busca"><label class="field">Buscar solicitante já usado neste computador<input id="r-busca" list="r-lista" autocomplete="off" placeholder="Digite o nome ou o nº do conselho…"></label>' +
        '<datalist id="r-lista">' + Solicitantes.lista().map(function (x) { return '<option value="' + esc(Solicitantes.rotulo(x)) + '">' }).join('') + '</datalist>' +
        '<span class="hint">O solicitante não precisa de cadastro: preencha abaixo. Ele fica guardado só neste navegador para as próximas guias.</span></div>' +
        '<label class="field c3">Identificação<select id="r-idtype">' + options([{ value: 'codigo', label: 'Código no convênio' }, { value: 'cpf', label: 'CPF' }, { value: 'cnpj', label: 'CNPJ' }], r.contractorIdType) + '</select></label>' +
        '<label class="field c3">Código / CPF / CNPJ <span class="req">*</span><input class="code" id="r-id" value="' + esc(r.contractorId) + '"></label>' +
        '<label class="field c6">Nome do contratado solicitante <span class="req">*</span><input id="r-cname" maxlength="70" value="' + esc(r.contractorName) + '"></label>' +
        '<label class="field c6">Nome do profissional solicitante<input id="r-pname" maxlength="70" value="' + esc(r.professionalName) + '"></label>' +
        '<label class="field c2">Conselho<select id="r-council">' + options(TISS.COUNCILS, r.councilCode) + '</select></label>' +
        '<label class="field c2">Número <span class="req">*</span><input class="code" id="r-cnumber" maxlength="15" value="' + esc(r.councilNumber) + '"></label>' +
        '<label class="field c2">UF<select id="r-uf">' + options(TISS.UFS, r.councilUf) + '</select></label>' +
        '<label class="field c12">CBO-S <span class="req">*</span><select id="r-cbos">' + options(TISS.CBOS.map(function (c) { return { value: c.value, label: c.value + ' — ' + c.label } }), r.cbos, 'Selecione…') + '</select></label>' +
        '</div>' +
        '<div class="grid" style="margin-top:12px">' +
        '<label class="field c3">Data da solicitação<input type="date" id="s-reqdate" value="' + esc(sadt.requestDate) + '"></label>' +
        '<label class="field c3">Caráter do atendimento<select id="s-character">' + options(TISS.SADT_CHARACTERS, sadt.character) + '</select></label>' +
        '<label class="field c6">Cobertura especial<select id="s-coverage">' + options(TISS.SADT_SPECIAL_COVERAGE, sadt.specialCoverage) + '</select></label>' +
        '<label class="field c12">Indicação clínica<textarea id="s-indication" maxlength="500">' + esc(sadt.clinicalIndication) + '</textarea></label>' +
        '</div>'
    }

    const atend = isHon ? '' :
      '<div class="form-section">Atendimento</div><div class="grid">' +
      '<label class="field c3">Data do atendimento <span class="req">*</span><input type="date" id="g-date" value="' + esc(g.serviceDate) + '"></label>' +
      (isSadt ? '<label class="field c3">Tipo de atendimento<select id="s-servicetype">' + options(TISS.SADT_SERVICE_TYPES, sadt.serviceType) + '</select></label>' : '') +
      '<label class="field c3" id="consult-type-wrap"' + (isSadt && sadt.serviceType !== '04' ? ' hidden' : '') + '>Tipo de consulta<select id="g-ctype">' + options(TISS.CONSULTATION_TYPES, g.consultationType) + '</select></label>' +
      '<label class="field c3">Indicação de acidente<select id="g-accident">' + options(TISS.ACCIDENT_INDICATIONS, g.accidentIndication) + '</select></label>' +
      '<label class="field c3">Regime de atendimento<select id="g-regime">' + options(TISS.SERVICE_REGIMES, g.serviceRegime) + '</select></label>' +
      '</div>'

    let procs
    if (isSadt) {
      procs =
        '<div class="form-section">Procedimentos executados</div>' +
        '<label class="check"><input type="checkbox" id="s-identify"' + (sadt.identifyExecutor ? ' checked' : '') + '>Identificar o médico executante em cada item (recomendado)</label>' +
        '<label class="field" style="max-width:320px;margin:6px 0 12px">Grau de participação<select id="s-role">' + options(TISS.SADT_PARTICIPATION, sadt.executorRole) + '</select></label>' +
        '<div class="items" id="items">' + sadt.procedures.map(itemHtml).join('') + '</div>' +
        '<button type="button" class="btn small" id="add-item" style="margin-top:12px">+ Adicionar procedimento</button>' +
        '<div class="total-line"><span class="muted">Total dos procedimentos</span><strong id="procs-total"></strong></div>' +
        '<div class="form-section">Outras despesas (materiais, medicamentos, taxas…)</div>' +
        '<p class="hint" style="margin:0 0 10px">Use para materiais, medicamentos, taxas, diárias, gases e OPME usados no atendimento. Elas vão no mesmo XML da guia (anexo de outras despesas).</p>' +
        '<div class="items" id="expenses">' + sadt.expenses.map(expenseHtml).join('') + '</div>' +
        '<button type="button" class="btn small" id="add-expense" style="margin-top:12px">+ Adicionar despesa</button>' +
        '<div class="total-line"><span class="muted">Total das outras despesas</span><strong id="expenses-total"></strong></div>' +
        '<div class="total-line"><span class="muted">Total geral da guia</span><strong id="sadt-total"></strong></div>'
    } else if (isHon) {
      procs =
        '<div class="form-section">Procedimentos realizados</div>' +
        '<label class="field" style="max-width:320px;margin:0 0 12px">Seu grau de participação (padrão da guia)<select id="h-role">' + options(TISS.HONOR_PARTICIPATION, hon.role) + '</select></label>' +
        '<div class="items" id="items">' + hon.procedures.map(itemHtml).join('') + '</div>' +
        '<button type="button" class="btn small" id="add-item" style="margin-top:12px">+ Adicionar procedimento</button>' +
        '<div class="total-line"><span class="muted">Total de honorários</span><strong id="sadt-total"></strong></div>' +
        '<div class="form-section">Equipe — outros profissionais</div>' +
        '<p class="hint" style="margin:0 0 10px">O profissional 1 é você (dados de <a href="#prestador">Prestador</a>). Inclua aqui o 1º auxiliar, 2º auxiliar, anestesista etc. Eles entram em todos os procedimentos da guia.</p>' +
        '<div class="items" id="team">' + (hon.team || []).map(memberHtml).join('') + '</div>' +
        '<button type="button" class="btn small" id="add-member" style="margin-top:12px">+ Adicionar profissional</button>' +
        '<div class="form-section">Outras despesas do especialista (materiais, medicamentos…)</div>' +
        '<p class="hint" style="margin:0 0 10px">O Padrão TISS não aceita outras despesas dentro da guia de honorários. Ao salvar, as despesas abaixo viram uma ' +
        '<strong>guia SP/SADT vinculada</strong> (com a guia de solicitação de internação como guia principal), que vai num lote de SP/SADT.' +
        (linkedSadt ? ' Guia vinculada atual: <a href="#guia/' + linkedSadt.id + '" class="mono">SP/SADT nº ' + esc(linkedSadt.providerGuideNumber) + '</a>' +
          (linkedSadt.loteId !== null ? ' (já em lote)' : '') + '.' : '') + '</p>' +
        '<label class="field" style="max-width:360px;margin:0 0 12px">Tipo de atendimento da SP/SADT<select id="h-sadttype">' + options(TISS.SADT_SERVICE_TYPES, hon.sadtServiceType || '03') + '</select></label>' +
        '<div class="items" id="expenses">' + hon.expenses.map(expenseHtml).join('') + '</div>' +
        '<button type="button" class="btn small" id="add-expense" style="margin-top:12px">+ Adicionar despesa</button>' +
        '<div class="total-line"><span class="muted">Total das outras despesas (vai na SP/SADT)</span><strong id="expenses-total"></strong></div>'
    } else {
      procs =
        '<div class="form-section">Procedimento</div><div class="grid">' +
        '<label class="field c12">Da tabela de valores do convênio<select id="p-catalog"></select></label>' +
        '<label class="field c12">Buscar na TUSS<input id="p-tuss" placeholder="Código ou nome do procedimento…"></label>' +
        '<label class="field c3">Tabela<select id="p-table">' + options(TISS.TABLES, g.procedure.tableCode) + '</select></label>' +
        '<label class="field c3">Código <span class="req">*</span><input class="code" id="p-code" maxlength="10" value="' + esc(g.procedure.code) + '"></label>' +
        '<label class="field c6">Descrição<input id="p-desc" maxlength="150" value="' + esc(g.procedure.description) + '"></label>' +
        '<label class="field c3">Valor (R$)<input inputmode="decimal" id="p-value" value="' + esc(Fmt.moneyInput(g.procedure.value)) + '"></label>' +
        '<div class="c9" style="grid-column:span 9;display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px"><button type="button" class="btn small" id="p-savevalue">Salvar valor no convênio</button>' +
        '<span class="hint" id="p-pricehint"></span></div>' +
        '<div class="c12" id="tuss-warn"></div>' +
        '</div>'
    }

    const obs =
      '<div class="form-section">Observação</div>' +
      '<label class="field">Observação / justificativa<textarea id="g-obs" maxlength="500">' + esc(g.observation) + '</textarea></label>'

    app.innerHTML = head + linkedNote + noOps +
      '<form class="card" id="guide-form" novalidate>' + ident + benef + solicit + atend + procs + obs +
      '<div id="form-msg"></div>' +
      '<div class="form-actions"><button class="btn solid" type="submit" data-print-after="1">Salvar e imprimir</button>' +
      '<button class="btn" type="submit">Salvar</button>' +
      '<button class="btn" type="submit" data-modelo="1" title="Guarda esta guia (sem número, datas e senha) para usar de novo">Salvar como modelo</button>' +
      '<a class="btn danger" href="#guias">Cancelar</a></div></form>'

    // --- beneficiário: busca, seleção e cadastro rápido
    function fillPatients(query, selected) {
      const q = Fmt.normalize(query || '')
      const list = patients.filter(function (p) {
        return !q || Fmt.normalize(p.name).includes(q) || p.cpf.includes(q) || p.id === selected
      })
      $('#g-patient').innerHTML = options(list.map(function (p) {
        return { value: p.id, label: p.name + (p.cpf ? ' — ' + p.cpf : '') }
      }), selected || '', 'Selecione…')
    }
    fillPatients('', g.patientId)
    $('#g-psearch').addEventListener('input', function (e) {
      fillPatients(e.target.value, Number($('#g-patient').value) || null)
      const btn = $('#qp-open')
      if (btn) {
        const t = e.target.value.trim()
        const none = t && $('#g-patient').options.length <= 1
        btn.innerHTML = none
          ? '<span class="pending-diamond" aria-hidden="true"></span>Não encontrado — cadastrar “' + esc(t) + '”'
          : '+ Cadastrar novo beneficiário aqui'
        btn.classList.toggle('pending', !!none)
      }
      // Se a busca deixou um único beneficiário, ele já fica escolhido.
      const opts = $('#g-patient').options
      if (opts.length === 2 && !$('#g-patient').value) {
        $('#g-patient').value = opts[1].value
        onPatientChosen(Number(opts[1].value))
      }
    })

    // A carteirinha vem do cadastro do beneficiário (vinculada). Numa guia nova, o convênio também.
    function onPatientChosen(patientId) {
      if (!patientId) return
      const p = Repo.patient(patientId)
      const last = Repo.lastGuideForPatient(patientId)
      if (!editing) {
        const opId = (p && p.insuranceOperatorId) || (last && last.operatorId) || null
        if (opId && Repo.current().byOperator[opId] && String(opId) !== $('#g-operator').value) {
          $('#g-operator').value = String(opId)
          applyOperatorPrice()
          updateGuideNumber()
        }
      }
      if (!p) return
      const sameOp = !p.insuranceOperatorId || p.insuranceOperatorId === currentOperatorId()
      const card = (sameOp && p.insuranceCardNumber) || (last && last.operatorId === currentOperatorId() && last.cardNumber) || ''
      if (card) $('#g-card').value = card
      updateCardHint()
    }
    $('#g-patient').addEventListener('change', function (e) { onPatientChosen(Number(e.target.value) || null) })

    // Mostra se a carteirinha da guia é diferente da que está no cadastro do beneficiário.
    function updateCardHint() {
      const p = Repo.patient(Number($('#g-patient').value) || null)
      const hint = $('#card-hint')
      hint.innerHTML = ''
      if (!p || !p.insuranceCardNumber) return
      if (p.insuranceOperatorId && p.insuranceOperatorId !== currentOperatorId()) return
      if ($('#g-card').value.trim() === p.insuranceCardNumber) {
        hint.textContent = '✓ Igual ao cadastro do beneficiário.'
        return
      }
      hint.innerHTML = '⚠ No cadastro está <span class="mono">' + esc(p.insuranceCardNumber) + '</span>. ' +
        '<button type="button" class="link-btn" id="use-card">Usar a do cadastro</button>'
      $('#use-card').addEventListener('click', function () {
        $('#g-card').value = p.insuranceCardNumber
        updateCardHint()
      })
    }
    $('#g-card').addEventListener('input', updateCardHint)
    $('#g-operator').addEventListener('change', updateCardHint)

    // --- nº da guia: automático (sequencial) só se o convênio estiver configurado assim;
    // senão fica em branco para digitar. Um número digitado à mão nunca é trocado.
    let autoNumber = editing ? null : g.providerGuideNumber
    function updateGuideNumber(e) {
      const typing = !!(e && e.type === 'input')
      const hint = $('#g-number-hint')
      const field = $('#g-number')
      if (!hint || !field) return
      if (editing) { hint.textContent = ''; return }
      const op = Repo.operator(Number($('#g-operator').value) || null)
      if (!typing && (field.value.trim() === '' || field.value === autoNumber)) {
        autoNumber = Repo.nextProviderGuideNumber(op ? op.id : null)
        field.value = autoNumber
      }
      hint.textContent = !op ? '' : op.sequentialGuideNumbers
        ? (field.value === autoNumber ? 'Sequencial deste convênio' : '')
        : 'Este convênio não usa número sequencial — digite o número'
    }
    $('#g-operator').addEventListener('change', updateGuideNumber)
    $('#g-number').addEventListener('input', updateGuideNumber)
    updateGuideNumber()
    function updateIdentWarn() {
      const opId = Number($('#g-operator').value) || null
      const problem = Repo.identProblem(Repo.contractor(g.contractorId), Repo.doctor($('#g-doctor') ? Number($('#g-doctor').value) : g.doctorId), opId)
      $('#ident-warn').innerHTML = problem
        ? '<div class="alert warn">' + esc(problem) + ' <a href="#convenio/' + opId + '">Completar em Convênios</a></div>'
        : ''
    }
    $('#g-operator').addEventListener('change', updateIdentWarn)
    if ($('#g-doctor')) $('#g-doctor').addEventListener('change', updateIdentWarn)
    updateIdentWarn()

    $('#qp-open').addEventListener('click', function () {
      // O que foi digitado na busca já vai para o cadastro: números viram CPF, o resto é o nome.
      const typed = $('#g-psearch').value.trim()
      const isCpf = /^[\d.\-\s]+$/.test(typed)
      $('#quick-patient').innerHTML =
        '<div class="grid quick-pending">' +
        '<p class="c12 quick-pending-note"><span class="pending-diamond" aria-hidden="true"></span>Cadastro pendente: termine de digitar e clique em&nbsp;<strong>Cadastrar</strong></p>' +
        '<label class="field c6">Nome <span class="req">*</span><input id="qp-name" value="' + esc(isCpf ? '' : typed) + '"></label>' +
        '<label class="field c3">CPF<input id="qp-cpf" inputmode="numeric" value="' + esc(isCpf ? typed : '') + '"></label>' +
        '<div class="c3" style="display:flex;align-items:flex-end"><button type="button" class="btn small btn-pending" id="qp-save"><span class="pending-diamond" aria-hidden="true"></span>Cadastrar</button></div></div>'
      const nameInput = $('#qp-name')
      nameInput.focus()
      nameInput.setSelectionRange(nameInput.value.length, nameInput.value.length)
      $('#qp-save').addEventListener('click', function () {
        try {
          const opId = Number($('#g-operator').value) || null
          const p = Repo.savePatient(null, {
            name: $('#qp-name').value, cpf: $('#qp-cpf').value, birthDate: '', phone: '',
            insuranceOperatorId: opId, insuranceCardNumber: $('#g-card').value, notes: ''
          })
          patients.push(p)
          patients.sort(function (a, b) { return a.name.localeCompare(b.name, 'pt-BR') })
          $('#g-psearch').value = ''
          fillPatients('', p.id)
          $('#quick-patient').innerHTML = '<span class="hint">Beneficiário cadastrado e selecionado.</span>'
          updateCardHint()
        } catch (err) { toast(err.message, true) }
      })
    })

    // --- convênio: cada convênio tem o seu valor. Ao trocar o convênio, o valor da guia passa a
    // ser o da tabela dele; se ele não tiver valor para o procedimento, o campo fica vazio e a
    // guia avisa — nunca usa o valor de outro convênio.
    function currentOperatorId() {
      return Number($('#g-operator').value) || null
    }

    function priceHint(opId, tableCode, code, typed) {
      if (!code) return ''
      if (!opId) return 'Escolha o convênio para usar a tabela de valores dele.'
      const op = Repo.operator(opId)
      const own = Repo.priceFor(opId, tableCode, code)
      if (!own) return '⚠ ' + op.name + ' não tem valor cadastrado para ' + code + '. Digite o valor e clique em “Salvar valor no convênio”.'
      if (typed !== null && !Number.isNaN(typed) && Calc.round2(typed) !== own.value) {
        return '⚠ Diferente da tabela de ' + op.name + ' (' + Fmt.money(own.value) + ').'
      }
      return '✓ Valor da tabela de ' + op.name + '.'
    }

    function applyOperatorPrice() {
      const opId = currentOperatorId()
      if (hasItems) {
        $$('[data-item]').forEach(function (el) {
          const code = $('[data-k="code"]', el).value.trim()
          if (!code) return
          const own = Repo.priceFor(opId, $('[data-k="tableCode"]', el).value, code)
          $('[data-k="unitValue"]', el).value = own ? Fmt.moneyInput(own.value) : ''
        })
        updateTotals()
      } else {
        fillCatalog()
        const own = Repo.priceFor(opId, $('#p-table').value, $('#p-code').value)
        $('#p-value').value = own ? Fmt.moneyInput(own.value) : ''
        updateConsultaHint()
      }
    }
    $('#g-operator').addEventListener('change', applyOperatorPrice)

    // --- procedimento da consulta
    function fillCatalog() {
      if (hasItems) return
      const opId = currentOperatorId()
      const op = opId ? Repo.operatorFor(opId, Repo.current()) : null
      const sel = $('#p-catalog')
      if (!op) {
        sel.innerHTML = '<option value="">Escolha o convênio primeiro</option>'
      } else if (!op.prices.length) {
        sel.innerHTML = '<option value="">' + esc(op.name) + ' ainda não tem valores (cadastre em Convênios)</option>'
      } else {
        sel.innerHTML = options(op.prices.map(function (p, i) {
          return { value: i, label: p.code + ' — ' + (p.description || '') + ' — ' + Fmt.money(p.value) }
        }), '', 'Escolher…')
      }
    }

    function updateConsultaHint() {
      if (hasItems) return
      const typed = $('#p-value').value.trim() ? Fmt.parseMoney($('#p-value').value) : null
      $('#p-pricehint').textContent = priceHint(currentOperatorId(), $('#p-table').value, $('#p-code').value.trim(), typed)
    }

    if (!hasItems) {
      fillCatalog()
      $('#p-catalog').addEventListener('change', function (e) {
        const op = Repo.operatorFor(currentOperatorId(), Repo.current())
        const p = op && e.target.value !== '' ? op.prices[Number(e.target.value)] : null
        if (!p) return
        $('#p-table').value = p.tableCode
        $('#p-code').value = p.code
        $('#p-desc').value = p.description
        $('#p-value').value = Fmt.moneyInput(p.value)
        checkTuss()
        updateConsultaHint()
      })
      attachTuss($('#p-tuss'), function (code, name) {
        const own = Repo.priceFor(currentOperatorId(), '22', code)
        $('#p-table').value = '22'
        $('#p-code').value = code
        $('#p-desc').value = (own && own.description ? own.description : name).slice(0, 150)
        $('#p-value').value = own ? Fmt.moneyInput(own.value) : ''
        checkTuss()
        updateConsultaHint()
        $('#p-value').focus()
      })
      // Avisa quando um código da tabela 22 não existe na TUSS vigente (causa comum de glosa).
      const checkTuss = function () {
        const code = $('#p-code').value.trim()
        const warn = $('#tuss-warn')
        warn.innerHTML = $('#p-table').value === '22' && code.length >= 8 && !Tuss.find(code)
          ? '<div class="alert warn">O código ' + esc(code) + ' não está na TUSS 22 vigente (' + esc(Fmt.date(Tuss.publishedAt)) + '). Confira para evitar glosa.</div>'
          : ''
      }
      $('#p-code').addEventListener('input', function () { checkTuss(); updateConsultaHint() })
      $('#p-table').addEventListener('change', function () { checkTuss(); updateConsultaHint() })
      $('#p-value').addEventListener('input', updateConsultaHint)
      checkTuss()
      updateConsultaHint()
      $('#p-savevalue').addEventListener('click', function () {
        try {
          const value = Fmt.parseMoney($('#p-value').value)
          if (!$('#p-value').value.trim() || Number.isNaN(value)) throw new Error('Digite o valor antes de salvar.')
          const op = Repo.savePrice(currentOperatorId(), { tableCode: $('#p-table').value, code: $('#p-code').value, description: $('#p-desc').value, value: value })
          fillCatalog()
          updateConsultaHint()
          toast('Valor salvo na tabela de ' + op.name + '.')
        } catch (err) { toast(err.message, true) }
      })
    }

    // --- SP/SADT: solicitante, itens e totais
    function updateTotals() {
      if (!hasItems) return
      const items = readItems()
      const opId = currentOperatorId()
      $$('[data-item]').forEach(function (el, i) {
        const it = items[i]
        $('[data-item-total]', el).textContent = Fmt.money(Calc.sadtItemTotal(it))
        const typed = $('[data-k="unitValue"]', el).value.trim() ? it.unitValue : null
        $('[data-price-hint]', el).textContent = priceHint(opId, it.tableCode, it.code, typed)
      })
      const expenses = readExpenses()
      if (isHon) {
        $('#sadt-total').textContent = Fmt.money(Calc.honorTotal({ procedures: items }))
        $$('[data-expense]').forEach(function (el, i) {
          $('[data-expense-total]', el).textContent = Fmt.money(Calc.expenseTotal(expenses[i]))
        })
        $('#expenses-total').textContent = Fmt.money(Calc.expensesTotal({ expenses: expenses }))
        return
      }
      $$('[data-expense]').forEach(function (el, i) {
        $('[data-expense-total]', el).textContent = Fmt.money(Calc.expenseTotal(expenses[i]))
      })
      const all = { procedures: items, expenses: expenses }
      $('#procs-total').textContent = Fmt.money(Calc.sadtProceduresTotal(all))
      $('#expenses-total').textContent = Fmt.money(Calc.expensesTotal(all))
      $('#sadt-total').textContent = Fmt.money(Calc.sadtGuideTotal(all))
    }

    function bindItems() {
      $$('[data-tuss-item]').forEach(function (input) {
        attachTuss(input, function (code, name) {
          const el = input.closest('[data-item]')
          const own = Repo.priceFor(currentOperatorId(), '22', code)
          $('[data-k="tableCode"]', el).value = '22'
          $('[data-k="code"]', el).value = code
          $('[data-k="description"]', el).value = (own && own.description ? own.description : name).slice(0, 150)
          $('[data-k="unitValue"]', el).value = own ? Fmt.moneyInput(own.value) : ''
          updateTotals()
          $('[data-k="unitValue"]', el).focus()
        })
      })
    }

    function redrawItems(items) {
      $('#items').innerHTML = items.map(itemHtml).join('')
      bindItems()
      updateTotals()
    }

    if (isSadt) {
      $('#r-same').addEventListener('change', function (e) { $('#r-fields').hidden = e.target.checked })
      // Médico de fora costuma ser ele mesmo o "contratado solicitante": copia o nome se estiver vazio.
      $('#r-pname').addEventListener('change', function (e) {
        if (!$('#r-cname').value.trim()) $('#r-cname').value = e.target.value.trim()
      })
      $('#r-busca').addEventListener('input', function (e) {
        const escolhido = Solicitantes.lista().find(function (x) { return Solicitantes.rotulo(x) === e.target.value })
        if (!escolhido) return
        $('#r-idtype').value = escolhido.contractorIdType || 'codigo'
        $('#r-id').value = escolhido.contractorId || ''
        $('#r-cname').value = escolhido.contractorName || ''
        $('#r-pname').value = escolhido.professionalName || ''
        $('#r-council').value = escolhido.councilCode || '06'
        $('#r-cnumber').value = escolhido.councilNumber || ''
        $('#r-uf').value = escolhido.councilUf || $('#r-uf').value
        $('#r-cbos').value = escolhido.cbos || ''
        e.target.value = ''
        toast('Dados de ' + escolhido.professionalName + ' preenchidos.')
      })
      $('#s-servicetype').addEventListener('change', function (e) { $('#consult-type-wrap').hidden = e.target.value !== '04' })
    }
    if (isSadt || isHon) {
      // Outras despesas: adicionar, remover, tabela sugerida pelo tipo e totais.
      const redrawExpenses = function (list) {
        $('#expenses').innerHTML = list.map(expenseHtml).join('')
        updateTotals()
      }
      $('#add-expense').addEventListener('click', function () {
        const list = readExpenses()
        list.push(emptyExpense(list.length ? list[list.length - 1].type : '03'))
        redrawExpenses(list)
      })
      $('#expenses').addEventListener('click', function (e) {
        const rm = e.target.closest('[data-remove-expense]')
        if (!rm) return
        const list = readExpenses()
        list.splice(Number(rm.dataset.removeExpense), 1)
        redrawExpenses(list)
      })
      $('#expenses').addEventListener('change', function (e) {
        if (e.target.dataset.e === 'type') {
          const info = TISS.EXPENSE_TYPES.find(function (x) { return x.value === e.target.value })
          if (info) $('[data-e="tableCode"]', e.target.closest('[data-expense]')).value = info.table
        }
        updateTotals()
      })
      $('#expenses').addEventListener('input', updateTotals)
    }
    if (isHon) {
      // Equipe: o próximo profissional sugere o grau seguinte (1º auxiliar → 2º auxiliar…).
      const redrawTeam = function (list) { $('#team').innerHTML = list.map(memberHtml).join('') }
      $('#add-member').addEventListener('click', function () {
        const list = readTeam()
        const last = list.length ? Number(list[list.length - 1].role) : 0
        const next = last >= 1 && last < 4 ? String(last + 1).padStart(2, '0') : '01'
        list.push(emptyMember(list.length ? next : '01'))
        redrawTeam(list)
        const fields = $$('[data-member]')
        $('[data-m="name"]', fields[fields.length - 1]).focus()
      })
      $('#team').addEventListener('click', function (e) {
        const rm = e.target.closest('[data-remove-member]')
        if (!rm) return
        const list = readTeam()
        list.splice(Number(rm.dataset.removeMember), 1)
        redrawTeam(list)
      })
    }
    if (hasItems) {
      $('#add-item').addEventListener('click', function () {
        const items = readItems()
        items.push(emptyItem())
        redrawItems(items)
      })
      $('#items').addEventListener('click', function (e) {
        const rm = e.target.closest('[data-remove-item]')
        if (rm) {
          const items = readItems()
          if (items.length === 1) return toast('A guia precisa de ao menos um procedimento.', true)
          items.splice(Number(rm.dataset.removeItem), 1)
          redrawItems(items)
          return
        }
        const rep = e.target.closest('[data-repeat-item]')
        if (rep) {
          const idx = Number(rep.dataset.repeatItem)
          const total = Math.round(Number(($('[data-repeat-n="' + idx + '"]').value || '').replace(/\D/g, '')) || 0)
          const passo = Math.round(Number(($('[data-repeat-days="' + idx + '"]').value || '').replace(/\D/g, '')) || 0)
          if (total < 2 || total > 60) return toast('Informe o total de sessões (de 2 a 60).', true)
          if (passo < 1 || passo > 90) return toast('Informe de quantos em quantos dias (de 1 a 90).', true)
          const items = readItems()
          const base = items[idx]
          const inicio = base.date || ($('#g-date') && $('#g-date').value)
          if (!inicio) return toast('Informe a data de execução deste item (ou a data do atendimento).', true)
          if (!base.code) return toast('Escolha o procedimento antes de gerar as sessões.', true)
          // Nunca no domingo: passa para segunda e a contagem segue a partir da nova data.
          const pular = $('[data-repeat-sunday="' + idx + '"]').checked
          const feriados = pulaFeriadosRJ()
          const bloqueado = function (iso) { return new Date(iso + 'T12:00:00Z').getUTCDay() === 0 || (feriados && !!window.Feriados.rj(iso)) }
          const semDomingo = function (iso) {
            if (!pular) return iso
            let d = iso
            for (let n = 0; n < 10 && bloqueado(d); n++) d = somarDias(d, 1)
            return d
          }
          base.date = semDomingo(inicio)
          const novas = []
          let data = base.date
          for (let k = 1; k < total; k++) {
            data = semDomingo(somarDias(data, passo))
            novas.push(Object.assign({}, base, { date: data }))
          }
          items.splice.apply(items, [idx + 1, 0].concat(novas))
          redrawItems(items)
          toast(total + ' sessões na guia: de ' + Fmt.date(base.date) + ' a ' + Fmt.date(novas[novas.length - 1].date) + '.')
          return
        }
        const sv = e.target.closest('[data-save-item-value]')
        if (sv) {
          const item = readItems()[Number(sv.dataset.saveItemValue)]
          try {
            if (Number.isNaN(item.unitValue)) throw new Error('Valor inválido.')
            const op = Repo.savePrice(currentOperatorId(), { tableCode: item.tableCode, code: item.code, description: item.description, value: item.unitValue })
            updateTotals()
            toast('Valor salvo na tabela de ' + op.name + '.')
          } catch (err) { toast(err.message, true) }
        }
      })
      $('#items').addEventListener('input', updateTotals)
      $('#items').addEventListener('change', updateTotals)
      bindItems()
      updateTotals()
    }

    updateCardHint()

    // --- salvar
    $('#guide-form').addEventListener('submit', function (e) {
      e.preventDefault()
      const andPrint = !!(e.submitter && e.submitter.dataset.printAfter)
      // Com a nuvem, a guia é gravada lá antes de imprimir (para sair com o número final);
      // a janela abre já no clique, senão o navegador bloqueia.
      const janelaImpressao = andPrint && window.Nuvem ? Impressao.abrirJanela() : null
      const msg = $('#form-msg')
      try {
        if ($('#qp-save') && !(Number($('#g-patient').value) || null)) {
          $('#qp-name').focus()
          throw new Error('O beneficiário novo ainda não foi cadastrado. Termine de digitar e clique em Cadastrar (losango).')
        }
        const val = function (sel, fallback) { const el = $(sel); return el ? el.value : fallback }
        const input = {
          guideType: isSadt ? 'sadt' : isHon ? 'honorarios' : 'consulta',
          contractorId: g.contractorId,
          doctorId: $('#g-doctor') ? Number($('#g-doctor').value) : g.doctorId,
          operatorId: Number($('#g-operator').value) || null,
          patientId: Number($('#g-patient').value) || null,
          providerGuideNumber: $('#g-number').value,
          operatorGuideNumber: $('#g-opnumber').value.trim(),
          cardNumber: $('#g-card').value,
          newborn: $('#g-newborn').checked,
          serviceDate: isHon ? $('#h-issue').value : $('#g-date').value,
          consultationType: val('#g-ctype', g.consultationType),
          accidentIndication: val('#g-accident', g.accidentIndication),
          serviceRegime: isHon ? '03' : val('#g-regime', g.serviceRegime),
          observation: $('#g-obs').value.trim(),
          linkedHonorId: g.linkedHonorId || null,
          sadt: null,
          procedure: null
        }
        if (!input.serviceDate) throw new Error(isHon ? 'Informe a data de emissão da guia.' : 'Informe a data do atendimento.')
        if (isHon) {
          const items = readItems()
          items.forEach(function (p, i) {
            if (!p.code) throw new Error('Item ' + (i + 1) + ': informe o código do procedimento.')
            if (!p.description) throw new Error('Item ' + (i + 1) + ': informe a descrição.')
            if (Number.isNaN(p.unitValue) || Number.isNaN(p.factor)) throw new Error('Item ' + (i + 1) + ': valor ou fator inválido.')
          })
          if (!$('#h-start').value) throw new Error('Informe a data de início do faturamento.')
          input.hon = {
            requestGuideNumber: $('#h-request').value.trim(),
            password: $('#h-password').value.trim(),
            hospitalIdType: $('#h-hidtype').value,
            hospitalId: $('#h-hid').value.trim(),
            hospitalName: $('#h-hname').value.trim(),
            hospitalCnes: $('#h-hcnes').value.trim(),
            executorCode: $('#h-execcode').value.trim(),
            startDate: $('#h-start').value,
            endDate: $('#h-end').value,
            issueDate: $('#h-issue').value,
            role: $('#h-role').value,
            procedures: items,
            team: readTeam(),
            expenses: readExpenses(),
            sadtServiceType: $('#h-sadttype').value,
            linkedSadtId: hon.linkedSadtId || null
          }
          input.hon.expenses.forEach(function (x, i) {
            if (!x.code) throw new Error('Despesa ' + (i + 1) + ': informe o código.')
            if (!x.description) throw new Error('Despesa ' + (i + 1) + ': informe a descrição.')
            if (!(x.quantity > 0)) throw new Error('Despesa ' + (i + 1) + ': quantidade inválida.')
            if (Number.isNaN(x.unitValue) || Number.isNaN(x.factor)) throw new Error('Despesa ' + (i + 1) + ': valor ou fator inválido.')
          })
          input.hon.team.forEach(function (m, i) {
            const n = 'Profissional ' + (i + 2)
            if (!m.name) throw new Error(n + ': informe o nome.')
            if (!m.id) throw new Error(n + ': informe o CPF ou o código no convênio.')
            if (m.idType === 'cpf' && m.id.replace(/\D/g, '').length !== 11) throw new Error(n + ': o CPF deve ter 11 dígitos.')
            if (!m.councilNumber) throw new Error(n + ': informe o número no conselho.')
            if (!m.cbos) throw new Error(n + ': escolha o CBO-S.')
          })
          input.procedure = { tableCode: '', code: '', description: '', value: 0 }
        } else if (isSadt) {
          const items = readItems()
          items.forEach(function (p, i) {
            if (!p.code) throw new Error('Item ' + (i + 1) + ': informe o código do procedimento.')
            if (!p.description) throw new Error('Item ' + (i + 1) + ': informe a descrição.')
            if (Number.isNaN(p.unitValue) || Number.isNaN(p.factor)) throw new Error('Item ' + (i + 1) + ': valor ou fator inválido.')
          })
          input.sadt = {
            mainGuideNumber: $('#s-main').value.trim(),
            authorizationDate: $('#s-authdate').value,
            password: $('#s-password').value.trim(),
            passwordValidity: $('#s-passvalid').value,
            requester: {
              sameAsExecutor: $('#r-same').checked,
              contractorIdType: $('#r-idtype').value,
              contractorId: $('#r-id').value.trim(),
              contractorName: $('#r-cname').value.trim(),
              professionalName: $('#r-pname').value.trim(),
              councilCode: $('#r-council').value,
              councilNumber: $('#r-cnumber').value.trim(),
              councilUf: $('#r-uf').value,
              cbos: $('#r-cbos').value
            },
            requestDate: $('#s-reqdate').value,
            character: $('#s-character').value,
            clinicalIndication: $('#s-indication').value.trim(),
            specialCoverage: $('#s-coverage').value,
            serviceType: $('#s-servicetype').value,
            identifyExecutor: $('#s-identify').checked,
            executorRole: $('#s-role').value,
            procedures: items,
            expenses: readExpenses()
          }
          input.sadt.expenses.forEach(function (x, i) {
            if (!x.code) throw new Error('Despesa ' + (i + 1) + ': informe o código.')
            if (!x.description) throw new Error('Despesa ' + (i + 1) + ': informe a descrição.')
            if (!(x.quantity > 0)) throw new Error('Despesa ' + (i + 1) + ': quantidade inválida.')
            if (Number.isNaN(x.unitValue) || Number.isNaN(x.factor)) throw new Error('Despesa ' + (i + 1) + ': valor ou fator inválido.')
          })
          input.procedure = { tableCode: '', code: '', description: '', value: 0 }
        } else {
          const value = Fmt.parseMoney($('#p-value').value)
          if (Number.isNaN(value) || value < 0) throw new Error('Valor do procedimento inválido.')
          if (!$('#p-code').value.trim()) throw new Error('Informe o código do procedimento.')
          input.procedure = {
            tableCode: $('#p-table').value,
            code: $('#p-code').value.trim(),
            description: $('#p-desc').value.trim(),
            value: value
          }
        }
        // "Salvar como modelo": guarda o que foi preenchido para as próximas guias (não salva a guia).
        if (e.submitter && e.submitter.dataset.modelo) {
          if (janelaImpressao) janelaImpressao.close()
          const sugestao = (Repo.patient(input.patientId) ? Repo.patient(input.patientId).name + ' – ' : '') + ((Repo.operator(input.operatorId) || {}).name || '')
          const nome = prompt('Nome do modelo (ex.: Psicoterapia – Leve Saúde):', modelo ? modelo.nome : sugestao)
          if (nome === null) return
          const m = Repo.saveModelo(nome, input)
          toast('Modelo "' + m.nome + '" salvo. Use em Guias → Modelos.')
          return
        }
        if (isHon) Repo.checkHonorExpenses(id)
        const saved = Repo.saveGuide(id, input)
        if (isSadt && input.sadt && input.sadt.requester && !input.sadt.requester.sameAsExecutor) Solicitantes.lembrar(input.sadt.requester)
        const linkedSaved = isHon ? Repo.syncHonorExpenses(saved) : null
        lastDoctorId = saved.doctorId
        toast('Guia ' + saved.providerGuideNumber + ' salva.' +
          (linkedSaved ? ' Despesas na SP/SADT nº ' + linkedSaved.providerGuideNumber + '.' : ''))
        if (andPrint) imprimirDepoisDeSalvar(saved, janelaImpressao)
        go('#guias')
      } catch (err) {
        if (janelaImpressao) janelaImpressao.close()
        showError(msg, err)
      }
    })
  }

  // ---------------------------------------------------------------------------
  // Lotes
  // ---------------------------------------------------------------------------

  const SITUACOES_LOTE = {
    gerado: '<span class="tag">Gerado</span>',
    enviado: '<span class="tag amber">Enviado · aguardando pagamento</span>',
    atrasado: '<span class="tag red">Pagamento atrasado</span>',
    pago: '<span class="tag teal">Pago</span>'
  }
  let filtroLotes = 'todos'
  // Pago com valor menor que o total do lote: mostra quanto faltou (possível glosa).
  function tagSituacaoLote(l, sit, total) {
    if (sit === 'pago' && l.valorRecebido !== null && l.valorRecebido !== undefined) {
      const falta = Math.round((total - l.valorRecebido) * 100) / 100
      if (falta > 0) return '<span class="tag amber">Pago · faltou ' + Fmt.money(falta) + '</span>'
    }
    return SITUACOES_LOTE[sit]
  }

  function viewLotes() {
    const todos = Repo.lotes()
    let aReceber = 0
    let atrasados = 0
    todos.forEach(function (l) {
      const sit = Repo.loteSituacao(l)
      if (sit === 'enviado' || sit === 'atrasado') aReceber += Repo.loteSummary(l).totalValue
      if (sit === 'atrasado') atrasados++
    })
    const lotes = todos.filter(function (l) {
      const sit = Repo.loteSituacao(l)
      if (filtroLotes === 'glosa') return Repo.resumoGlosas(l).pendentes > 0
      return filtroLotes === 'todos' || sit === filtroLotes || (filtroLotes === 'a-receber' && (sit === 'enviado' || sit === 'atrasado'))
    })
    const rows = lotes.map(function (l) {
      const op = Repo.operator(l.operatorId)
      const sum = Repo.loteSummary(l)
      const sit = Repo.loteSituacao(l)
      return '<tr><td class="mono nowrap"><a href="#lote/' + l.id + '">' + esc(l.number) + '</a></td>' +
        '<td>' + esc(op ? op.name : '—') + '</td>' +
        '<td class="num">' + sum.guideCount + '</td>' +
        '<td class="num">' + Fmt.money(sum.totalValue) + '</td>' +
        '<td class="nowrap">' + (l.envioData ? Fmt.date(l.envioData) : '—') + '</td>' +
        '<td class="nowrap">' + (l.previsaoPagamento ? Fmt.date(l.previsaoPagamento) : '—') + '</td>' +
        '<td class="mono">' + (l.notaFiscal ? esc(l.notaFiscal) : '—') + '</td>' +
        '<td>' + tagSituacaoLote(l, sit, sum.totalValue) + tagGlosaLote(l) + '</td>' +
        '<td class="row-actions">' + (l.externo && !l.xmlEnviado ? '<span class="tag gray" title="Enviado por outro sistema">Por fora</span>' : '<button class="link-btn" data-xml="' + l.id + '">Baixar XML</button>') +
        '<button class="link-btn" data-excel="' + l.id + '">Excel</button>' +
        '<a class="link-btn" href="#lote/' + l.id + '">Abrir</a></td></tr>'
    }).join('')
    app.innerHTML =
      '<div class="page-head"><div><h1>Lotes XML</h1><p class="sub">Para gerar um lote, marque as guias pendentes em Guias. Abra o lote para anotar envio, previsão de pagamento e nota fiscal.</p></div>' +
      '<div class="actions"><button class="btn" id="externo-abrir" title="Lote que saiu por outro sistema ou foi digitado no portal: para controlar o pagamento e recorrer das glosas">Registrar lote enviado por fora</button>' +
      '<a class="btn solid" href="#guias">Selecionar guias</a></div></div>' +
      '<div class="card externo-card" id="externo" hidden></div>' +
      (todos.length ? '<div class="resumo-lotes"><div><span>A receber</span><strong>' + Fmt.money(aReceber) + '</strong></div>' +
        '<div' + (atrasados ? ' class="alerta"' : '') + '><span>Pagamento atrasado</span><strong>' + atrasados + ' lote(s)</strong></div></div>' : '') +
      (todos.length ? '<div class="filters"><label class="field">Situação<select id="f-sit">' +
        options([{ value: 'todos', label: 'Todos' }, { value: 'gerado', label: 'Gerados (não enviados)' }, { value: 'a-receber', label: 'A receber' },
          { value: 'atrasado', label: 'Pagamento atrasado' }, { value: 'pago', label: 'Pagos' }, { value: 'glosa', label: 'Com glosa a recorrer' }], filtroLotes) + '</select></label></div>' : '') +
      '<div class="table-wrap">' +
      (lotes.length
        ? '<table class="list"><thead><tr><th>Lote</th><th>Convênio</th><th class="num">Guias</th><th class="num">Total</th><th>Enviado em</th><th>Previsão de pagamento</th><th>Nota fiscal</th><th>Situação</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<p class="empty">' + (todos.length ? 'Nenhum lote nesta situação.' : 'Nenhum lote gerado ainda.') + '</p>') + '</div>'
    if ($('#f-sit')) $('#f-sit').addEventListener('change', function (e) { filtroLotes = e.target.value; viewLotes() })
    $('#externo-abrir').addEventListener('click', function () {
      const c = $('#externo')
      c.hidden = !c.hidden
      if (!c.hidden) montarLoteExterno(c)
    })
    $$('[data-xml]').forEach(function (b) {
      b.addEventListener('click', function () { downloadLote(Repo.lote(Number(b.dataset.xml))) })
    })
    $$('[data-excel]').forEach(function (b) {
      b.addEventListener('click', function () { exportarLoteExcel(Repo.lote(Number(b.dataset.excel))) })
    })
  }

  // Registrar um lote que foi enviado por fora (outro sistema ou digitado no portal).
  function montarLoteExterno(c) {
    const ops = Repo.operators()
    c.innerHTML = '<h2>Registrar lote enviado por fora</h2>' +
      '<p class="muted">Para lotes que saíram por outro sistema ou foram digitados no portal do convênio. O lote fica registrado como <strong>enviado</strong>, ' +
      'com o número que o convênio conhece, e você pode importar o demonstrativo e recorrer das glosas. A numeração dos seus lotes daqui não muda.</p>' +
      '<div class="externo-opcoes">' +
      '<div class="externo-opcao"><h3>1. Tenho o XML do lote</h3><p class="muted">O arquivo que foi enviado ao convênio. As guias de consulta, SP/SADT e honorários entram dentro do lote, e o arquivo fica guardado como foi.</p>' +
      '<label class="btn solid">Escolher XML do lote…<input type="file" id="externo-xml" accept=".xml,text/xml,application/xml" hidden></label></div>' +
      '<div class="externo-opcao"><h3>2. Não tenho o XML</h3><p class="muted">Primeiro digite as guias em <a href="#guias">Guias</a> (número, carteirinha, data e procedimento com valor) e <strong>não</strong> gere lote. Depois marque-as aqui.</p>' +
      '<div class="grid">' +
      '<label class="field c6">Convênio<select id="ext-op">' + options(ops.map(function (o) { return { value: String(o.id), label: o.name } }), ops.length === 1 ? String(ops[0].id) : '', 'Selecione…') + '</select></label>' +
      '<label class="field c6">Nº do lote no convênio <span class="req">*</span><input id="ext-num" maxlength="12"></label>' +
      '<label class="field c6">Protocolo<input id="ext-prot" maxlength="40"></label>' +
      '<label class="field c6">Data de envio<input type="date" id="ext-data"></label>' +
      '</div><div id="ext-guias" class="ext-guias"></div>' +
      '<div class="form-actions"><button type="button" class="btn solid" id="ext-salvar">Registrar lote</button></div></div>' +
      '</div><div id="ext-msg"></div>'
    function listar() {
      const opId = Number($('#ext-op').value) || null
      const pend = Db.state.guides.filter(function (g) { return g.loteId === null && g.contractorId === Repo.current().id && (!opId || g.operatorId === opId) })
        .sort(function (a, b) { return String(a.serviceDate).localeCompare(String(b.serviceDate)) })
      $('#ext-guias').innerHTML = !opId ? '<p class="muted">Escolha o convênio para ver as guias pendentes.</p>' : pend.length
        ? '<table class="list"><thead><tr><th><label class="check" style="min-height:0"><input type="checkbox" id="ext-todas"> Guia</label></th><th>Tipo</th><th>Data</th><th>Beneficiário</th><th class="num">Valor</th></tr></thead><tbody>' +
          pend.map(function (g) {
            const p = Repo.patient(g.patientId)
            return '<tr><td><label class="check" style="min-height:0"><input type="checkbox" data-ext="' + g.id + '"> <span class="mono">' + esc(g.providerGuideNumber) + '</span></label></td>' +
              '<td>' + guideTypeLabel(g.guideType) + '</td><td class="nowrap">' + Fmt.date(g.serviceDate) + '</td><td>' + esc(p ? p.name : '—') + '</td><td class="num">' + Fmt.money(Calc.guideTotal(g)) + '</td></tr>'
          }).join('') + '</tbody></table>'
        : '<p class="muted">Nenhuma guia pendente deste convênio. Digite as guias em Guias primeiro.</p>'
      const todas = $('#ext-todas')
      if (todas) todas.addEventListener('change', function () { $$('[data-ext]').forEach(function (cb) { cb.checked = todas.checked }) })
    }
    $('#ext-op').addEventListener('change', listar)
    listar()
    $('#ext-salvar').addEventListener('click', function () {
      try {
        const ids = $$('[data-ext]').filter(function (cb) { return cb.checked }).map(function (cb) { return Number(cb.dataset.ext) })
        const lote = Repo.registrarLoteExterno(ids, { numero: $('#ext-num').value, protocolo: $('#ext-prot').value, envioData: $('#ext-data').value })
        toast('Lote ' + lote.number + ' registrado como enviado.')
        go('#lote/' + lote.id)
      } catch (err) { showError($('#ext-msg'), err) }
    })
    $('#externo-xml').addEventListener('change', function (e) {
      const file = e.target.files[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = function () {
        try {
          const r = window.ImportarXml.importar(String(reader.result), { comoLoteEnviado: true, nomeArquivo: file.name })
          toast('Lote ' + r.loteRegistrado.number + ' registrado com ' + Repo.loteGuides(r.loteRegistrado.id).length + ' guia(s). Confira os nomes dos beneficiários.')
          go('#lote/' + r.loteRegistrado.id)
        } catch (err) { showError($('#ext-msg'), err) }
      }
      reader.readAsText(file, 'ISO-8859-1')
      e.target.value = ''
    })
  }

  function tagGlosaLote(l) {
    const r = Repo.resumoGlosas(l)
    if (!r.guias) return ''
    const venceu = r.pendentes && l.prazoRecurso && l.prazoRecurso < Fmt.today()
    return ' <span class="tag ' + (r.pendentes ? 'red' : 'gray') + '" title="' + r.guias + ' guia(s) glosada(s), ' + r.pendentes + ' a recorrer">Glosa ' + Fmt.money(r.valor) +
      (r.pendentes ? ' · ' + r.pendentes + ' a recorrer' : '') + '</span>' +
      (venceu ? ' <span class="tag red">Prazo do recurso vencido</span>' : r.pendentes && l.prazoRecurso ? ' <span class="tag amber">Recorrer até ' + Fmt.date(l.prazoRecurso) + '</span>' : '')
  }

  // Planilha de conferência (espelho) do lote: js/planilha.js.
  function exportarLoteExcel(lote) {
    try {
      Espelho.lote(lote)
      toast('Planilha do lote ' + lote.number + ' baixada.')
    } catch (err) {
      console.error(err)
      toast('Não foi possível gerar a planilha. Tente de novo.', true)
    }
  }

  function controleLoteHtml(lote, sum) {
    const v = function (k) { return esc(lote[k] || '') }
    return '<div class="card controle-lote"><div class="item-head"><h2>Controle do lote</h2>' + tagSituacaoLote(lote, Repo.loteSituacao(lote), sum.totalValue) + '</div>' +
      '<form id="controle" class="grid" style="margin-top:12px" novalidate>' +
      '<label class="field c3">Data de envio<input type="date" id="c-envio" value="' + v('envioData') + '"></label>' +
      '<label class="field c3">Protocolo<input id="c-protocolo" maxlength="40" value="' + v('protocolo') + '"></label>' +
      '<label class="field c3">Previsão de pagamento<input type="date" id="c-previsao" value="' + v('previsaoPagamento') + '"></label>' +
      '<label class="field c3">Nº da nota fiscal<input id="c-nf" maxlength="30" value="' + v('notaFiscal') + '"></label>' +
      '<label class="field c3">Recebido em<input type="date" id="c-recebido" value="' + v('recebidoEm') + '"></label>' +
      '<label class="field c3">Valor recebido (R$)<input id="c-valor" inputmode="decimal" value="' + (lote.valorRecebido === null || lote.valorRecebido === undefined ? '' : Fmt.moneyInput(lote.valorRecebido) || '0,00') + '">' +
      '<span class="hint" id="c-dif"></span></label>' +
      '<label class="field c6">Observação<input id="c-obs" maxlength="200" value="' + v('obsControle') + '"></label>' +
      '<div class="c12 form-actions" style="margin-top:4px"><button class="btn solid" type="submit">Salvar controle</button></div>' +
      '</form></div>'
  }

  function ligarControleLote(lote, sum) {
    function diferenca() {
      const t = $('#c-valor').value.trim()
      const n = Fmt.parseMoney(t)
      const dif = $('#c-dif')
      dif.className = 'hint'
      if (!t || !Number.isFinite(n)) { dif.textContent = 'Total do lote: ' + Fmt.money(sum.totalValue); return }
      const falta = Math.round((sum.totalValue - n) * 100) / 100
      if (falta > 0) { dif.textContent = 'Faltam ' + Fmt.money(falta) + ' do total (' + Fmt.money(sum.totalValue) + '): possível glosa.'; dif.className = 'hint aviso' }
      else if (falta < 0) dif.textContent = 'Recebido ' + Fmt.money(-falta) + ' a mais que o total.'
      else dif.textContent = 'Recebido o valor total do lote.'
    }
    $('#c-valor').addEventListener('input', diferenca)
    diferenca()
    $('#controle').addEventListener('submit', function (e) {
      e.preventDefault()
      const t = $('#c-valor').value.trim()
      const valor = t ? Fmt.parseMoney(t) : null
      if (t && !Number.isFinite(valor)) { toast('Valor recebido inválido.'); return }
      if ($('#c-recebido').value && !$('#c-envio').value) { toast('Informe também a data de envio.'); return }
      Repo.saveLoteControle(lote.id, {
        envioData: $('#c-envio').value, protocolo: $('#c-protocolo').value, previsaoPagamento: $('#c-previsao').value,
        notaFiscal: $('#c-nf').value, recebidoEm: $('#c-recebido').value, valorRecebido: valor, obsControle: $('#c-obs').value
      })
      toast('Controle do lote salvo.')
      viewLote(lote.id)
    })
  }

  function downloadLote(lote) {
    const r = Repo.loteXml(lote)
    if (!r) { toast('Este lote foi registrado sem o arquivo: ele saiu por outro sistema.', true); return }
    download(r.fileName, r.xml, 'application/xml', true)
    toast('XML ' + r.fileName + ' baixado.')
  }

  function viewLote(id) {
    const lote = Repo.lote(id)
    if (!lote) return go('#lotes')
    if (lote.contractorId !== Repo.current().id) {
      Repo.setCurrent(lote.contractorId)
      updateContractorNote()
    }
    const op = Repo.operator(lote.operatorId)
    const guides = Repo.loteGuides(id)
    const sum = Repo.loteSummary(lote)
    const r = Repo.loteXml(lote)
    const changed = r && lote.hash && lote.hash !== r.hash
    app.innerHTML =
      '<div class="page-head"><div><h1>Lote ' + esc(lote.number) + '</h1><p class="sub">' + esc(op.name) + ' · ' +
      sum.guideCount + ' guia(s) · ' + Fmt.money(sum.totalValue) + ' · ' + (lote.externo ? 'enviado por fora do Guias TISS (registrado em ' + esc(localDateTime(lote.createdAt)) + ')' : 'gerado em ' + esc(localDateTime(lote.createdAt))) + '</p></div>' +
      '<div class="actions">' + (r ? '<button class="btn solid" id="dl">Baixar XML</button>' : '') +
      '<button class="btn" id="excel" title="Planilha para conferir a digitação de todas as guias do lote">Exportar para Excel</button>' +
      '<button class="btn" id="status">' + (lote.status === 'enviado' ? 'Marcar como não enviado' : 'Marcar como enviado') + '</button>' +
      '<button class="btn danger" id="del">Excluir lote</button></div></div>' +
      (changed ? '<div class="alert warn">Os dados do prestador ou do convênio mudaram depois que este lote foi gerado, então o XML de agora tem outro hash. Se o lote já foi enviado, confira antes de reenviar.</div>' : '') +
      controleLoteHtml(lote, sum) +
      (r ? '<div class="card"><h2>Arquivo</h2><p class="mono" style="margin-top:6px;word-break:break-all">' + esc(r.fileName) + '</p>' +
        '<p class="muted" style="margin-top:4px">' + (lote.externo ? 'Arquivo original, importado como foi enviado' : 'Padrão TISS ' + esc(op.tissVersion)) + ' · hash ' + '<span class="mono">' + esc(r.hash) + '</span></p>' +
        '<details style="margin-top:10px"><summary>Ver conteúdo do XML</summary><pre class="xml">' + esc(r.xml) + '</pre></details></div>'
        : '<div class="card"><h2>Arquivo</h2><p class="muted" style="margin-top:6px">Lote registrado sem arquivo: ele foi enviado por outro sistema ou digitado no portal. Use-o para controlar o pagamento e recorrer das glosas.</p></div>') +
      '<div class="card"><h2>Guias do lote</h2><div class="table-wrap" style="margin-top:12px"><table class="list lote-guias"><thead><tr><th>Nº</th><th>Data</th><th>Beneficiário</th>' + (manyDoctors() ? '<th>Médico</th>' : '') + '<th>Carteirinha</th><th class="num">Valor</th><th>Glosa</th><th></th></tr></thead><tbody>' +
      guides.map(function (g) {
        const p = Repo.patient(g.patientId)
        return '<tr' + (g.glosa && g.glosa.loteId === lote.id ? ' class="linha-glosa"' : '') + '><td class="mono">' + esc(g.providerGuideNumber) + '</td><td class="nowrap">' + Fmt.date(g.serviceDate) + '</td>' +
          '<td>' + esc(p ? p.name : '—') + '</td>' + (manyDoctors() ? '<td>' + esc(Repo.doctorOf(g).professionalName) + '</td>' : '') + '<td class="mono">' + esc(g.cardNumber) + '</td>' +
          '<td class="num">' + Fmt.money(Calc.guideTotal(g)) + '</td>' +
          '<td>' + glosaCelula(g, lote) + '<div class="glosa-acoes">' + glosaAcoes(g, lote) + '</div></td>' +
          '<td class="row-actions"><button class="link-btn" data-print="' + g.id + '">Imprimir</button></td></tr>' +
          '<tr class="glosa-form-linha" id="gf-' + g.id + '" hidden><td colspan="' + (manyDoctors() ? 9 : 8) + '"></td></tr>'
      }).join('') + '</tbody></table></div></div>' +
      glosasCardHtml(lote)

    if ($('#dl')) $('#dl').addEventListener('click', function () { downloadLote(lote) })
    $('#excel').addEventListener('click', function () { exportarLoteExcel(lote) })
    $('#status').addEventListener('click', function () {
      Repo.setLoteStatus(id, lote.status === 'enviado' ? 'gerado' : 'enviado')
      viewLote(id)
    })
    ligarControleLote(lote, sum)
    $('#del').addEventListener('click', function () {
      if (!confirm('Excluir o lote ' + lote.number + '? As guias voltam a ficar pendentes. O número do lote não será reutilizado.')) return
      try { Repo.deleteLote(id) } catch (err) { toast(err.message, true); return }
      toast('Lote excluído. As guias voltaram para pendentes.')
      go('#lotes')
    })
    $$('[data-print]').forEach(function (b) {
      b.addEventListener('click', function () {
        imprimirGuia(Repo.guide(Number(b.dataset.print)))
      })
    })
    ligarGlosas(lote)
  }

  // ---------------------------------------------------------------------------
  // Glosas e recurso de glosa (na tela do lote)
  // ---------------------------------------------------------------------------

  const SITUACAO_GLOSA = {
    glosada: ['red', 'A recorrer'], recursada: ['amber', 'Recurso enviado'], parcial: ['amber', 'Recurso parcial'],
    acatada: ['teal', 'Recurso acatado'], negada: ['red', 'Recurso negado'], aceita: ['gray', 'Glosa aceita'],
    reapresentar: ['amber', 'Saiu para correção'], reapresentada: ['teal', 'Reapresentada']
  }

  function glosaTexto(codigo) {
    const d = window.GLOSAS && window.GLOSAS[codigo]
    return d ? codigo + ' – ' + d.charAt(0) + d.slice(1).toLowerCase() : codigo
  }

  // Busca na tabela 38 da ANS (motivos de glosa): por código ou por palavras do motivo, sem ligar para acento.
  function buscarGlosa(input) {
    const velha = document.querySelector('.busca-glosa')
    if (velha) velha.remove()
    const caixa = document.createElement('div')
    caixa.className = 'busca-glosa'
    caixa.setAttribute('role', 'dialog')
    caixa.innerHTML = '<div class="busca-glosa__topo"><input type="search" placeholder="Digite o código ou parte do motivo (ex.: carteira, prestador, senha)…" aria-label="Procurar motivo de glosa">' +
      '<button type="button" class="link-btn" data-fechar>Fechar</button></div><ul class="busca-glosa__lista" role="listbox"></ul>' +
      '<p class="muted busca-glosa__rodape">Tabela 38 da ANS (motivos de glosa) · ' + Object.keys(window.GLOSAS).length + ' motivos</p>'
    document.body.appendChild(caixa)
    const r = input.getBoundingClientRect()
    caixa.style.top = Math.min(window.scrollY + r.bottom + 6, window.scrollY + window.innerHeight - 380) + 'px'
    caixa.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + window.innerWidth - 560)) + 'px'
    const campo = caixa.querySelector('input')
    const lista = caixa.querySelector('ul')
    const todos = Object.keys(window.GLOSAS).map(function (c) { return { c: c, d: window.GLOSAS[c], n: Fmt.normalize(c + ' ' + window.GLOSAS[c]) } })
    function fechar() { caixa.remove(); document.removeEventListener('mousedown', fora); input.focus() }
    function fora(e) { if (!caixa.contains(e.target) && !e.target.closest('[data-buscar-glosa]')) fechar() }
    function escolher(c) {
      input.value = c
      input.dispatchEvent(new Event('input', { bubbles: true }))
      fechar()
    }
    function mostrar() {
      const q = Fmt.normalize(campo.value.trim())
      const palavras = q.split(/\s+/).filter(Boolean)
      const achados = todos.filter(function (x) { return palavras.every(function (p) { return x.n.indexOf(p) >= 0 }) })
        .sort(function (a, b) { return (a.c.indexOf(q) === 0 ? -1 : 0) - (b.c.indexOf(q) === 0 ? -1 : 0) || a.c.localeCompare(b.c) })
      lista.innerHTML = achados.length
        ? achados.slice(0, 60).map(function (x) {
          return '<li><button type="button" role="option" data-c="' + x.c + '"><span class="mono">' + x.c + '</span> ' + esc(x.d.charAt(0) + x.d.slice(1).toLowerCase()) + '</button></li>'
        }).join('') + (achados.length > 60 ? '<li class="muted busca-glosa__mais">… mais ' + (achados.length - 60) + '. Digite mais palavras para filtrar.</li>' : '')
        : '<li class="muted busca-glosa__mais">Nenhum motivo encontrado.</li>'
      $$('[data-c]', lista).forEach(function (b) { b.addEventListener('click', function () { escolher(b.dataset.c) }) })
    }
    campo.addEventListener('input', mostrar)
    campo.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') fechar()
      if (e.key === 'Enter') { e.preventDefault(); const b = lista.querySelector('[data-c]'); if (b) escolher(b.dataset.c) }
      if (e.key === 'ArrowDown') { e.preventDefault(); const b = lista.querySelector('[data-c]'); if (b) b.focus() }
    })
    lista.addEventListener('keydown', function (e) {
      const b = document.activeElement
      if (e.key === 'ArrowDown' && b.parentNode.nextElementSibling) { e.preventDefault(); const n = b.parentNode.nextElementSibling.querySelector('button'); if (n) n.focus() }
      if (e.key === 'ArrowUp') { e.preventDefault(); const p = b.parentNode.previousElementSibling; if (p) p.querySelector('button').focus(); else campo.focus() }
      if (e.key === 'Escape') fechar()
    })
    caixa.querySelector('[data-fechar]').addEventListener('click', fechar)
    setTimeout(function () { document.addEventListener('mousedown', fora) }, 0)
    campo.value = /^\d{1,4}$/.test(input.value.trim()) && !window.GLOSAS[input.value.trim()] ? input.value.trim() : ''
    mostrar()
    campo.focus()
  }

  function glosaCelula(g, lote) {
    if (!g.glosa || g.glosa.loteId !== lote.id) return '<span class="muted">—</span>'
    const s = SITUACAO_GLOSA[g.glosa.situacao] || ['gray', g.glosa.situacao]
    const reap = g.glosa.reapresentacaoLoteId ? Repo.lote(g.glosa.reapresentacaoLoteId) : null
    return '<span class="tag ' + s[0] + '">' + s[1] + '</span> ' +
      '<span class="glosa-cod" title="' + esc(glosaTexto(g.glosa.codigo)) + '">' + esc(g.glosa.codigo) + ' · ' + Fmt.money(g.glosa.valor) + '</span>' +
      (g.glosa.recurso ? '<br><span class="muted">recurso ' + esc(g.glosa.recurso) + '</span>' : '') +
      (reap ? '<br><a href="#lote/' + reap.id + '">no lote ' + esc(reap.number) + '</a>' : '')
  }

  function glosaAcoes(g, lote) {
    if (!g.glosa || g.glosa.loteId !== lote.id) {
      return g.loteId === lote.id ? '<button class="link-btn" data-glosa-marcar="' + g.id + '">Marcar glosa</button>' : ''
    }
    const sit = g.glosa.situacao
    if (sit === 'glosada') {
      return '<button class="link-btn" data-glosa-reap="' + g.id + '" title="Tira a guia do lote para corrigir e mandar num lote novo">Reapresentar</button>' +
        '<button class="link-btn" data-glosa-aceitar="' + g.id + '" title="Concordo com a glosa e não vou recorrer">Aceitar</button>' +
        '<button class="link-btn danger" data-glosa-remover="' + g.id + '">Tirar glosa</button>'
    }
    if (sit === 'reapresentar') return '<a class="link-btn" href="#guia/' + g.id + '">Corrigir</a>'
    if (sit === 'aceita') return '<button class="link-btn" data-glosa-reabrir="' + g.id + '">Desfazer</button>'
    if (sit === 'negada' || sit === 'parcial') return '<button class="link-btn" data-glosa-reabrir="' + g.id + '" title="Prepara um segundo recurso para esta guia">Novo recurso</button>'
    return ''
  }

  function glosasCardHtml(lote) {
    const res = Repo.resumoGlosas(lote)
    const dem = lote.demonstrativo
    const pend = Repo.glosadasPendentes(lote)
    const recursos = lote.recursos || []
    const venceu = lote.prazoRecurso && lote.prazoRecurso < Fmt.today()
    const perto = lote.prazoRecurso && !venceu && (new Date(lote.prazoRecurso) - new Date(Fmt.today())) / 86400000 <= 5
    return '<div class="card glosas-card" id="glosas"><div class="item-head"><h2>Glosas e recurso</h2>' +
      (res.guias ? '<span class="tag red">' + res.guias + ' guia(s) glosada(s) · ' + Fmt.money(res.valor) + '</span>' : '') + '</div>' +
      '<p class="muted">Importe o demonstrativo de análise de conta (o XML que o convênio devolve) para marcar as glosas sozinho, ou use "Marcar glosa" na guia.</p>' +
      '<div class="glosas-barra">' +
      '<label class="btn">Importar demonstrativo (XML)<input type="file" id="dem-file" accept=".xml,text/xml,application/xml" hidden></label>' +
      '<label class="field">Prazo para recurso<input type="date" id="prazo-recurso" value="' + esc(lote.prazoRecurso || '') + '"></label>' +
      (venceu ? '<span class="tag red">Prazo vencido</span>' : perto ? '<span class="tag amber">A expirar</span>' : '') +
      '</div>' +
      (dem ? '<p class="glosas-dem">Demonstrativo do protocolo <span class="mono">' + esc(dem.protocolo || '—') + '</span>: informado ' + Fmt.money(dem.informado) +
        ' · liberado ' + Fmt.money(dem.liberado) + ' · glosado <strong>' + Fmt.money(dem.glosado) + '</strong></p>' : '') +
      '<div id="dem-msg"></div>' +
      (pend.length ? recursoFormHtml(lote, pend) : '') +
      (recursos.length ? '<h3 class="glosas-sub">Recursos gerados</h3>' + recursos.slice().reverse().map(function (r) { return recursoHtml(lote, r) }).join('') : '') +
      '</div>'
  }

  function recursoFormHtml(lote, pend) {
    const linhas = pend.map(function (g) {
      const p = Repo.patient(g.patientId)
      return g.glosa.itens.filter(function (it) { return it.glosado > 0 }).map(function (it, i) {
        const chave = g.id + ':' + it.tipo + ':' + it.seq
        const rs = it.rascunho || {}
        const cod = rs.codigoGlosa || it.codigoGlosa || g.glosa.codigo
        const valor = rs.valorRecursado === null || rs.valorRecursado === undefined ? it.glosado : rs.valorRecursado
        return '<tr data-rec-linha="' + esc(chave) + '">' +
          (i === 0 ? '<td class="mono"><label class="check"><input type="checkbox" data-rec-guia="' + g.id + '"' + (g.glosa.foraDoRecurso ? '' : ' checked') + '> ' + esc(g.providerGuideNumber) + '</label>' +
            '<span class="muted rec-pac">' + esc(p ? p.name : '') + '</span></td>' : '<td></td>') +
          '<td><span class="mono">' + esc(it.codigo) + '</span> ' + esc(it.descricao) + (it.tipo === 'desp' ? ' <span class="tag gray">despesa</span>' : '') + '</td>' +
          '<td><span class="glosa-campo"><input class="rec-cod mono" data-k="cod" maxlength="4" inputmode="numeric" value="' + esc(cod) + '" title="' + esc(glosaTexto(cod)) + '">' +
            '<button type="button" class="btn small glosa-lupa" data-buscar-glosa title="Procurar o motivo de glosa">🔍</button></span></td>' +
          '<td class="num">' + Fmt.money(it.glosado) + '</td>' +
          '<td><input class="rec-valor" data-k="valor" inputmode="decimal" value="' + Fmt.moneyInput(valor) + '"></td>' +
          '<td><textarea class="rec-just" data-k="just" maxlength="500" rows="2" placeholder="Justificativa do recurso">' + esc(rs.justificativa || '') + '</textarea></td></tr>'
      }).join('')
    }).join('')
    return '<div class="recurso-form"><h3 class="glosas-sub">Novo recurso de glosa</h3>' +
      '<p class="muted">O recurso vai citar o <strong>lote ' + esc(Repo.loteNoConvenio(lote)) + '</strong>' +
        (lote.protocolo ? ', protocolo <span class="mono">' + esc(lote.protocolo) + '</span>' : '') + ' (como o convênio recebeu). Cada item precisa de justificativa e do valor do recurso.</p>' +
      (String(lote.protocolo || '').replace(/\D/g, '') ? '' : '<div class="alert warn">Preencha o <strong>Protocolo</strong> no Controle do lote acima: o padrão TISS exige o protocolo do envio para recorrer.</div>') +
      '<div class="rec-todas">' +
      '<label class="field">Justificativa para todas<textarea id="rec-just-todas" maxlength="500" rows="2" placeholder="Ex.: Prestador credenciado sob o código 32892, CNES 1132768. Guias enviadas com identificação errada; solicitamos reanálise.">' + esc((lote.rascunhoRecurso && lote.rascunhoRecurso.todas) || '') + '</textarea></label>' +
      '<button type="button" class="btn small" id="rec-aplicar">Aplicar a todas</button>' +
      '</div>' +
      '<div class="table-wrap"><table class="list recurso-tabela"><thead><tr><th>Guia</th><th>Item</th><th>Glosa</th><th class="num">Glosado</th><th>Valor do recurso (R$)</th><th>Justificativa</th></tr></thead><tbody>' + linhas + '</tbody></table></div>' +
      '<div class="recurso-rodape"><label class="field">Data do recurso<input type="date" id="rec-data" value="' + esc((lote.rascunhoRecurso && lote.rascunhoRecurso.data) || Fmt.today()) + '"></label>' +
      '<span>Total do recurso: <strong id="rec-total"></strong></span>' +
      '<button type="button" class="btn" id="rec-salvar" title="Guarda o que você digitou para continuar depois, sem gerar o arquivo">Salvar sem gerar</button>' +
      '<button type="button" class="btn solid" id="rec-gerar">Gerar recurso de glosa (XML)</button>' +
      '<button type="button" class="btn" id="rec-copiar" title="Para portais em que o recurso é digitado">Copiar resumo para o portal</button></div>' +
      '<span class="hint" id="rec-salvo">' + (lote.rascunhoRecurso && lote.rascunhoRecurso.em ? 'Rascunho salvo em ' + esc(localDateTime(lote.rascunhoRecurso.em)) + '.' : '') + '</span>' +
      '<div id="rec-msg"></div></div>'
  }

  function recursoHtml(lote, r) {
    const v = function (k) { return esc(r[k] || '') }
    const sit = r.resultado === 'acatado' ? '<span class="tag teal">Acatado</span>' : r.resultado === 'parcial' ? '<span class="tag amber">Parcial</span>' :
      r.resultado === 'negado' ? '<span class="tag red">Negado</span>' : r.envioData ? '<span class="tag amber">Enviado · aguardando resposta</span>' : '<span class="tag gray">Gerado (não enviado)</span>'
    return '<div class="recurso-item" data-recurso="' + esc(r.numero) + '"><div class="item-head"><div><strong>Recurso ' + esc(r.numero) + '</strong> · ' +
      Fmt.date(r.data) + ' · ' + r.guias.length + ' guia(s) · ' + Fmt.money(r.total) + '</div>' + sit + '</div>' +
      '<div class="recurso-acoes"><button class="btn small solid" data-rec-zip="' + esc(r.numero) + '" title="Os portais pedem o arquivo compactado">Baixar ZIP</button>' +
      '<button class="btn small" data-rec-xml="' + esc(r.numero) + '">Baixar XML</button>' +
      '<button class="btn small danger" data-rec-del="' + esc(r.numero) + '">Excluir recurso</button></div>' +
      '<form class="grid rec-controle" data-rec-form="' + esc(r.numero) + '" novalidate>' +
      '<label class="field c3">Enviado em<input type="date" name="envioData" value="' + v('envioData') + '"></label>' +
      '<label class="field c3">Protocolo do recurso<input name="protocolo" maxlength="40" value="' + v('protocolo') + '"></label>' +
      '<label class="field c3">Resultado<select name="resultado">' + options([{ value: '', label: 'Aguardando' }, { value: 'acatado', label: 'Acatado (pago)' },
        { value: 'parcial', label: 'Acatado em parte' }, { value: 'negado', label: 'Negado' }], r.resultado || '') + '</select></label>' +
      '<label class="field c3">Valor acatado (R$)<input name="valorAcatado" inputmode="decimal" value="' + (r.valorAcatado === null || r.valorAcatado === undefined ? '' : Fmt.moneyInput(r.valorAcatado) || '0,00') + '"></label>' +
      '<label class="field c8">Observação<input name="obs" maxlength="200" value="' + v('obs') + '"></label>' +
      '<div class="c4" style="display:flex;align-items:flex-end"><button class="btn small" type="submit">Salvar</button></div></form></div>'
  }

  function ligarGlosas(lote) {
    const recarregar = function (msg) { if (msg) toast(msg); viewLote(lote.id); const c = $('#glosas'); if (c) c.scrollIntoView({ block: 'start' }) }
    // Marcar glosa manualmente (abre um formulário embaixo da guia)
    $$('[data-glosa-marcar]').forEach(function (b) {
      b.addEventListener('click', function () {
        const g = Repo.guide(Number(b.dataset.glosaMarcar))
        const linha = $('#gf-' + g.id)
        linha.hidden = !linha.hidden
        if (linha.hidden) return
        linha.firstChild.innerHTML = '<form class="glosa-form" novalidate>' +
          '<label class="field">Código da glosa<span class="glosa-campo"><input name="codigo" maxlength="4" inputmode="numeric" placeholder="ex.: 1218" required>' +
          '<button type="button" class="btn small glosa-lupa" data-buscar-glosa title="Procurar o motivo de glosa pelo nome">🔍</button></span></label>' +
          '<label class="field">Valor glosado (R$)<input name="valor" inputmode="decimal" value="' + Fmt.moneyInput(Calc.guideTotal(g)) + '"></label>' +
          '<span class="hint glosa-desc"></span>' +
          '<button class="btn small solid" type="submit">Salvar glosa</button><button class="btn small" type="button" data-cancelar>Cancelar</button></form>'
        const f = linha.querySelector('form')
        f.codigo.addEventListener('input', function () { f.querySelector('.glosa-desc').textContent = f.codigo.value.length === 4 ? (window.GLOSAS[f.codigo.value] ? glosaTexto(f.codigo.value) : 'Código não existe na tabela da ANS.') : '' })
        f.querySelector('[data-cancelar]').addEventListener('click', function () { linha.hidden = true })
        f.querySelector('[data-buscar-glosa]').addEventListener('click', function () { buscarGlosa(f.codigo) })
        f.addEventListener('submit', function (e) {
          e.preventDefault()
          try {
            const valor = Fmt.parseMoney(f.valor.value)
            if (!Number.isFinite(valor)) throw new Error('Valor glosado inválido.')
            Repo.marcarGlosa(g.id, { codigo: f.codigo.value, valor: valor })
            recarregar('Glosa marcada na guia ' + g.providerGuideNumber + '.')
          } catch (err) { toast(err.message, true) }
        })
        f.codigo.focus()
      })
    })
    $$('[data-glosa-remover]').forEach(function (b) {
      b.addEventListener('click', function () {
        try { Repo.removerGlosa(Number(b.dataset.glosaRemover)); recarregar('Glosa retirada.') } catch (err) { toast(err.message, true) }
      })
    })
    $$('[data-glosa-aceitar]').forEach(function (b) {
      b.addEventListener('click', function () { Repo.aceitarGlosa(Number(b.dataset.glosaAceitar)); recarregar('Glosa aceita: ela não entra no recurso.') })
    })
    $$('[data-glosa-reabrir]').forEach(function (b) {
      b.addEventListener('click', function () { Repo.reabrirGlosa(Number(b.dataset.glosaReabrir)); recarregar('A guia voltou para "a recorrer".') })
    })
    $$('[data-glosa-reap]').forEach(function (b) {
      b.addEventListener('click', function () {
        const g = Repo.guide(Number(b.dataset.glosaReap))
        if (!confirm('Tirar a guia ' + g.providerGuideNumber + ' do lote ' + lote.number + ' para corrigir e reapresentar?\n\n' +
          'O lote continua guardado como foi enviado (XML original). A guia volta para "Pendentes" com a marca de reapresentação; depois de corrigir, gere um lote novo com ela.')) return
        try {
          Repo.liberarParaReapresentar(g.id)
          toast('Guia liberada. Corrija e depois gere um lote novo com ela.')
          go('#guia/' + g.id)
        } catch (err) { toast(err.message, true) }
      })
    })
    // Prazo do recurso
    const prazo = $('#prazo-recurso')
    if (prazo) prazo.addEventListener('change', function () { Repo.salvarPrazoRecurso(lote.id, prazo.value); recarregar('Prazo para recurso salvo.') })
    // Demonstrativo
    const dem = $('#dem-file')
    if (dem) dem.addEventListener('change', function (e) {
      const file = e.target.files[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = function () {
        try {
          const d = window.Demonstrativo.ler(String(reader.result))
          let prot = d.protocolos.find(function (p) { return p.numeroLote && String(p.numeroLote).replace(/^0+/, '') === String(lote.number).replace(/^0+/, '') }) ||
            d.protocolos.find(function (p) { return p.protocolo && p.protocolo === String(lote.protocolo || '').replace(/\D/g, '') })
          if (!prot) {
            prot = d.protocolos[0]
            if (!confirm('O demonstrativo é do lote ' + (prot.numeroLote || '?') + ' (protocolo ' + (prot.protocolo || '?') + '), e este é o lote ' + lote.number + '.\n\nAplicar mesmo assim? As guias são achadas pelo número da guia e pela carteirinha.')) return
          }
          const r = Repo.aplicarDemonstrativo(lote.id, prot)
          const partes = [r.marcadas + ' guia(s) com glosa marcada(s)']
          if (r.semGlosa) partes.push(r.semGlosa + ' sem glosa')
          if (r.jaAndando) partes.push(r.jaAndando + ' já com recurso (não mexi)')
          recarregar('Demonstrativo importado: ' + partes.join(', ') + '.')
          if (r.naoAchadas.length) {
            $('#dem-msg').innerHTML = '<div class="alert warn">Não achei neste lote as guias ' + esc(r.naoAchadas.join(', ')) + ' do demonstrativo. Confira se o demonstrativo é deste lote.</div>'
          }
        } catch (err) { showError($('#dem-msg'), err) }
      }
      reader.readAsText(file, 'ISO-8859-1')
      e.target.value = ''
    })
    // Formulário do recurso
    const form = $('.recurso-form')
    if (form) {
      const linhas = function () { return $$('[data-rec-linha]') }
      const marcada = function (tr) {
        const gid = tr.dataset.recLinha.split(':')[0]
        const cb = $('[data-rec-guia="' + gid + '"]')
        return cb && cb.checked
      }
      const total = function () {
        const t = linhas().reduce(function (s, tr) {
          if (!marcada(tr)) return s
          const v = Fmt.parseMoney(tr.querySelector('[data-k="valor"]').value)
          return s + (Number.isFinite(v) ? v : 0)
        }, 0)
        $('#rec-total').textContent = Fmt.money(Math.round(t * 100) / 100)
      }
      form.addEventListener('input', total)
      form.addEventListener('change', total)
      total()
      $$('.rec-cod').forEach(function (i) { i.addEventListener('input', function () { i.title = glosaTexto(i.value) }) })
      $$('.recurso-tabela [data-buscar-glosa]').forEach(function (b) {
        b.addEventListener('click', function () { buscarGlosa(b.parentNode.querySelector('.rec-cod')) })
      })
      $('#rec-aplicar').addEventListener('click', function () {
        const t = $('#rec-just-todas').value.trim()
        if (!t) { toast('Escreva a justificativa primeiro.', true); return }
        linhas().forEach(function (tr) { if (marcada(tr)) tr.querySelector('[data-k="just"]').value = t })
        salvarRascunho(false)
      })
      const coletar = function () {
        const porGuia = {}
        linhas().forEach(function (tr) {
          if (!marcada(tr)) return
          const k = tr.dataset.recLinha.split(':')
          const gid = Number(k[0])
          const v = Fmt.parseMoney(tr.querySelector('[data-k="valor"]').value)
          if (!porGuia[gid]) porGuia[gid] = { guideId: gid, itens: [] }
          porGuia[gid].itens.push({ seq: Number(k[2]), tipo: k[1], codigoGlosa: tr.querySelector('[data-k="cod"]').value,
            valorRecursado: Number.isFinite(v) ? v : 0, justificativa: tr.querySelector('[data-k="just"]').value })
        })
        return Object.keys(porGuia).map(function (k) { return porGuia[k] })
      }
      // Rascunho: botão "Salvar sem gerar" e também sozinho, ao sair de um campo alterado.
      const salvarRascunho = function (avisar) {
        const lin = linhas().map(function (tr) {
          const k = tr.dataset.recLinha.split(':')
          const v = Fmt.parseMoney(tr.querySelector('[data-k="valor"]').value)
          return { guideId: Number(k[0]), tipo: k[1], seq: Number(k[2]), marcada: marcada(tr), codigoGlosa: tr.querySelector('[data-k="cod"]').value,
            valorRecursado: Number.isFinite(v) ? v : null, justificativa: tr.querySelector('[data-k="just"]').value }
        })
        Repo.salvarRascunhoRecurso(lote.id, lin, { data: $('#rec-data').value, todas: $('#rec-just-todas').value })
        $('#rec-salvo').textContent = 'Rascunho salvo às ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + '.'
        if (avisar) toast('Recurso salvo. Você pode voltar e gerar o XML depois.')
      }
      $('#rec-salvar').addEventListener('click', function () { salvarRascunho(true) })
      form.addEventListener('change', function () { salvarRascunho(false) })
      $('#rec-gerar').addEventListener('click', function () {
        try {
          const rec = Repo.criarRecurso(lote.id, coletar(), $('#rec-data').value)
          baixarRecurso(lote, rec, true)
          recarregar('Recurso ' + rec.numero + ' gerado (' + Fmt.money(rec.total) + '). O ZIP foi baixado.')
        } catch (err) { showError($('#rec-msg'), err) }
      })
      $('#rec-copiar').addEventListener('click', function () {
        const txt = coletar().map(function (en) {
          const g = Repo.guide(en.guideId)
          return en.itens.map(function (it) {
            const base = g.glosa.itens.find(function (x) { return x.seq === it.seq && x.tipo === it.tipo }) || {}
            return 'Guia ' + g.providerGuideNumber + ' | item ' + it.seq + ' ' + (base.codigo || '') + ' | glosa ' + it.codigoGlosa +
              ' | valor do recurso R$ ' + Fmt.moneyInput(it.valorRecursado) + ' | ' + it.justificativa.trim()
          }).join('\n')
        }).join('\n')
        if (!txt) { toast('Marque ao menos uma guia.', true); return }
        const cabec = 'Lote ' + lote.number + (lote.protocolo ? ' · protocolo ' + lote.protocolo : '') + '\n'
        navigator.clipboard.writeText(cabec + txt).then(function () { toast('Resumo copiado. Cole no portal do convênio.') },
          function () { toast('Não consegui copiar. Selecione o texto da tabela e copie com Ctrl+C.', true) })
      })
    }
    // Recursos gerados
    $$('[data-rec-zip]').forEach(function (b) { b.addEventListener('click', function () { baixarRecurso(lote, Repo.recurso(lote, b.dataset.recZip), true) }) })
    $$('[data-rec-xml]').forEach(function (b) { b.addEventListener('click', function () { baixarRecurso(lote, Repo.recurso(lote, b.dataset.recXml), false) }) })
    $$('[data-rec-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('Excluir o recurso ' + b.dataset.recDel + '? As guias voltam para "a recorrer". Se ele já foi enviado ao convênio, isso não cancela lá.')) return
        Repo.excluirRecurso(lote.id, b.dataset.recDel)
        recarregar('Recurso excluído.')
      })
    })
    $$('[data-rec-form]').forEach(function (f) {
      f.addEventListener('submit', function (e) {
        e.preventDefault()
        const t = f.valorAcatado.value.trim()
        const v = t ? Fmt.parseMoney(t) : null
        if (t && !Number.isFinite(v)) { toast('Valor acatado inválido.', true); return }
        Repo.salvarRecurso(lote.id, f.dataset.recForm, { envioData: f.envioData.value, protocolo: f.protocolo.value, resultado: f.resultado.value, valorAcatado: v, obs: f.obs.value })
        recarregar('Recurso salvo.')
      })
    })
  }

  function baixarRecurso(lote, r, compactado) {
    if (!compactado) {
      download(r.fileName, r.xml, 'application/xml', true)
      toast('XML ' + r.fileName + ' baixado.')
      return
    }
    const blob = Xlsx.zip([[r.fileName, r.xml]])
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = r.fileName.replace(/\.xml$/, '.zip')
    document.body.appendChild(a)
    a.click()
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove() }, 1000)
  }

  // ---------------------------------------------------------------------------
  // Beneficiários
  // ---------------------------------------------------------------------------

  function viewPatients() {
    app.innerHTML =
      '<div class="page-head"><div><h1>Beneficiários</h1><p class="sub">Pacientes com o cartão do convênio, para preencher as guias sozinho.</p></div>' +
      '<div class="actions"><a class="btn solid" href="#beneficiario/novo">Novo beneficiário</a></div></div>' +
      '<div class="filters"><label class="field" style="flex:1;max-width:420px">Buscar<input id="q" placeholder="Nome, CPF ou carteirinha…"></label></div>' +
      '<div class="table-wrap" id="list"></div>'
    function draw(q) {
      const nq = Fmt.normalize(q)
      const list = Repo.patients().filter(function (p) {
        return !nq || Fmt.normalize(p.name).includes(nq) || p.cpf.includes(q) || p.insuranceCardNumber.includes(q)
      })
      $('#list').innerHTML = list.length
        ? '<table class="list"><thead><tr><th>Nome</th><th>CPF</th><th>Convênio</th><th>Carteirinha</th><th class="num">Guias</th><th></th></tr></thead><tbody>' +
          list.map(function (p) {
            const op = p.insuranceOperatorId ? Repo.operator(p.insuranceOperatorId) : null
            const n = Db.state.guides.filter(function (g) { return g.patientId === p.id }).length
            return '<tr><td>' + esc(p.name) + '</td><td class="mono nowrap">' + esc(p.cpf) + '</td><td>' + esc(op ? op.name : '—') + '</td>' +
              '<td class="mono">' + esc(p.insuranceCardNumber) + '</td><td class="num">' + n + '</td>' +
              '<td class="row-actions"><a class="link-btn" href="#beneficiario/' + p.id + '">Editar</a></td></tr>'
          }).join('') + '</tbody></table>'
        : '<p class="empty">Nenhum beneficiário' + (q ? ' encontrado' : ' cadastrado') + '.</p>'
    }
    draw('')
    $('#q').addEventListener('input', function (e) { draw(e.target.value.trim()) })
  }

  function viewPatientForm(id) {
    const p = id ? Repo.patient(id) : { name: '', cpf: '', birthDate: '', phone: '', insuranceOperatorId: null, insuranceCardNumber: '', notes: '' }
    if (!p) return go('#beneficiarios')
    app.innerHTML =
      '<div class="page-head"><h1>' + (id ? 'Editar beneficiário' : 'Novo beneficiário') + '</h1></div>' +
      '<form class="card" id="f" novalidate><div class="grid">' +
      '<label class="field c8">Nome <span class="req">*</span><input id="name" value="' + esc(p.name) + '" autofocus></label>' +
      '<label class="field c4">CPF<input id="cpf" inputmode="numeric" value="' + esc(p.cpf) + '"></label>' +
      '<label class="field c4">Nascimento<input type="date" id="birth" value="' + esc(p.birthDate) + '"></label>' +
      '<label class="field c4">Telefone<input id="phone" inputmode="tel" value="' + esc(p.phone) + '"></label>' +
      '</div><div class="form-section">Cartão do convênio</div><div class="grid">' +
      '<label class="field c6">Convênio<select id="op">' + options(Repo.allOperators().map(function (o) { return { value: o.id, label: o.name } }), p.insuranceOperatorId, 'Particular / não informado') + '</select></label>' +
      '<label class="field c6">Número da carteirinha<input class="code" id="card" maxlength="20" value="' + esc(p.insuranceCardNumber) + '"><span class="hint">Ao trocar, as guias pendentes (sem lote) deste convênio são atualizadas.</span></label>' +
      '<label class="field c12">Observações<textarea id="notes">' + esc(p.notes) + '</textarea></label>' +
      '</div><div id="msg"></div><div class="form-actions"><button class="btn solid" type="submit">Salvar</button>' +
      '<a class="btn" href="#beneficiarios">Cancelar</a>' +
      (id ? '<button type="button" class="btn danger" id="del">Excluir</button>' : '') + '</div></form>'
    $('#f').addEventListener('submit', function (e) {
      e.preventDefault()
      try {
        const saved = Repo.savePatient(id, {
          name: $('#name').value, cpf: $('#cpf').value, birthDate: $('#birth').value, phone: $('#phone').value,
          insuranceOperatorId: Number($('#op').value) || null, insuranceCardNumber: $('#card').value, notes: $('#notes').value
        })
        toast(saved.updatedGuides
          ? 'Beneficiário salvo. Carteirinha atualizada em ' + saved.updatedGuides + ' guia(s) pendente(s).'
          : 'Beneficiário salvo.')
        go('#beneficiarios')
      } catch (err) { showError($('#msg'), err) }
    })
    if (id) {
      $('#del').addEventListener('click', function () {
        if (!confirm('Excluir ' + p.name + '?')) return
        try { Repo.deletePatient(id); toast('Beneficiário excluído.'); go('#beneficiarios') } catch (err) { showError($('#msg'), err) }
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Convênios
  // ---------------------------------------------------------------------------

  const ID_TYPES = [
    { value: 'codigo', label: 'Código do prestador no convênio' },
    { value: 'cpf', label: 'CPF do prestador' },
    { value: 'cnpj', label: 'CNPJ do prestador' }
  ]

  function viewOperators() {
    const c = Repo.current()
    const ops = Repo.operators()
    const others = Repo.allOperators().filter(function (o) { return !c.byOperator[o.id] })
    app.innerHTML =
      '<div class="page-head"><div><h1>Convênios</h1><p class="sub">Convênios de ' + esc(Repo.contractorName(c)) + ', com o código e os valores deste contratado.</p></div>' +
      '<div class="actions"><a class="btn solid" href="#convenio/novo">Novo convênio</a></div></div>' +
      (others.length
        ? '<div class="filters"><label class="field">Adicionar convênio já cadastrado na conta<select id="link-op">' +
          options(others.map(function (o) { return { value: o.id, label: o.name } }), '', 'Escolha um convênio…') + '</select></label></div>'
        : '') +
      '<div class="table-wrap">' +
      (ops.length
        ? '<table class="list"><thead><tr><th>Nome</th><th>Registro ANS</th><th>Identificação</th><th>Versão TISS</th><th class="num">Valores</th><th class="num">Último lote</th><th></th></tr></thead><tbody>' +
          ops.map(function (o) {
            const own = Repo.operatorFor(o.id, c)
            const problem = Repo.identProblem(c, null, o.id)
            return '<tr><td>' + esc(o.name) + '</td><td class="mono">' + esc(o.ansRegistry) + '</td>' +
              '<td>' + (problem
                ? '<span class="tag amber">Falta identificação</span>'
                : esc(TISS.label(ID_TYPES, own.contractorIdType)) + (own.contractorIdType === 'codigo' ? ' <span class="mono muted">' + esc(own.providerCode) + '</span>' : '')) + '</td>' +
              '<td class="mono">' + esc(o.tissVersion) + '</td>' +
              '<td class="num">' + (own.prices.length ? own.prices.length + ' proced.' : '<span class="tag amber">sem valores</span>') + '</td>' +
              '<td class="num mono">' + esc(o.lastLoteNumber) + '</td>' +
              '<td class="row-actions"><a class="link-btn" href="#convenio/' + o.id + '">Editar</a></td></tr>'
          }).join('') + '</tbody></table>'
        : '<p class="empty">Nenhum convênio cadastrado para este contratado.</p>') + '</div>'
    if ($('#link-op')) {
      $('#link-op').addEventListener('change', function (e) { if (e.target.value) go('#convenio/' + e.target.value) })
    }
  }

  function viewOperatorForm(id) {
    const o = id ? Repo.operator(id) : { name: '', ansRegistry: '', providerCode: '', tissVersion: TISS.DEFAULT_VERSION, lastLoteNumber: 0, allowDuplicateGuideNumbers: false, sequentialGuideNumbers: false, contractorIdType: 'codigo', prices: [] }
    if (!o) return go('#convenios')
    const c = Repo.current()
    const linked = !!(id && c.byOperator[id])
    const link = linked ? c.byOperator[id] : {}
    // Primeira vez deste contratado no convênio: os valores vêm de outro contratado, para ajustar.
    const donor = id && !linked ? Db.state.contractors.find(function (x) { return x.byOperator[id] && (x.byOperator[id].prices || []).length }) : null
    const prices = link.prices || (donor ? Db.clone(donor.byOperator[id].prices) : [])
    const idType = link.idType || (c.type === 'cnpj' ? 'cnpj' : 'cpf')
    const idChoices = ID_TYPES.filter(function (t) { return t.value === 'codigo' || t.value === c.type || t.value === link.idType })
    const tableOptions = TISS.TABLES.map(function (t) { return { value: t.value, label: t.value } })
    function priceRow(p) {
      return '<tr data-price-row>' +
        '<td style="width:90px"><select data-pk="tableCode" aria-label="Tabela">' + options(tableOptions, p.tableCode) + '</select></td>' +
        '<td style="width:140px"><input class="code" data-pk="code" maxlength="10" aria-label="Código" value="' + esc(p.code) + '"></td>' +
        '<td><input data-pk="description" maxlength="150" aria-label="Descrição" value="' + esc(p.description) + '"></td>' +
        '<td style="width:150px"><input inputmode="decimal" data-pk="value" aria-label="Valor" placeholder="0,00" value="' + esc(p.value === '' ? '' : Fmt.moneyInput(p.value) || '0,00') + '"></td>' +
        '<td class="row-actions"><button type="button" class="link-btn danger" data-remove-price>Remover</button></td></tr>'
    }
    app.innerHTML =
      '<div class="page-head"><div><h1>' + (linked ? 'Editar convênio' : 'Novo convênio') + '</h1><p class="sub">Contratado: ' + esc(Repo.contractorName(c)) + '</p></div></div>' +
      '<form class="card" id="f" novalidate><div class="grid">' +
      '<label class="field c8">Nome do convênio <span class="req">*</span><input id="name" value="' + esc(o.name) + '" autofocus></label>' +
      '<label class="field c4">Registro ANS <span class="req">*</span><input class="code" id="ans" inputmode="numeric" maxlength="6" value="' + esc(o.ansRegistry) + '"><span class="hint">6 dígitos, está na carteirinha</span></label>' +
      '<label class="field c4">Versão do Padrão TISS<select id="version">' + options(TISS.VERSIONS, o.tissVersion) + '</select></label>' +
      '<label class="field c4">Último número de lote usado<input class="code" id="lastlote" inputmode="numeric" value="' + esc(o.lastLoteNumber) + '"><span class="hint">O próximo lote será este + 1</span></label>' +
      '<label class="check c12"><input type="checkbox" id="seq"' + (o.sequentialGuideNumbers ? ' checked' : '') + '>Usar número de guia sequencial neste convênio <span class="hint">(a nova guia já vem com o próximo número; desmarcado, o campo fica em branco para digitar)</span></label>' +
      '<label class="check c12"><input type="checkbox" id="dup"' + (o.allowDuplicateGuideNumbers ? ' checked' : '') + '>Aceitar números de guia repetidos neste convênio</label>' +
      '</div>' +
      '<p class="hint">Nome, registro ANS, versão e número do lote valem para todos os contratados da conta.</p>' +
      '<div class="form-section">Identificação deste contratado no convênio</div><div class="grid">' +
      '<label class="field c6">Como o convênio identifica este contratado <span class="req">*</span><select id="own-type">' + options(idChoices, idType) + '</select></label>' +
      '<label class="field c6" id="own-code-wrap">Código deste contratado no convênio <span class="req">*</span><input class="code" id="own-code" maxlength="14" value="' + esc(link.code || '') + '"></label>' +
      '</div>' +
      '<div class="form-section">Tabela de valores deste contratado</div>' +
      '<p class="hint" style="margin-bottom:10px">Quanto este convênio paga a este contratado por procedimento. A guia usa estes valores quando este convênio é escolhido.</p>' +
      '<div class="grid"><label class="field c12">Adicionar procedimento da TUSS<input id="price-tuss" placeholder="Código ou nome do procedimento…"></label></div>' +
      '<div class="table-wrap" style="margin-top:12px"><table class="list"><thead><tr><th>Tabela</th><th>Código</th><th>Descrição</th><th>Valor (R$)</th><th></th></tr></thead>' +
      '<tbody id="prices">' + prices.map(priceRow).join('') + '</tbody></table>' +
      '<p class="empty" id="prices-empty"' + (prices.length ? ' hidden' : '') + '>Nenhum valor cadastrado. Busque o procedimento acima ou ' +
      '<button type="button" class="link-btn" id="add-price">adicione uma linha</button>.</p></div>' +
      (prices.length ? '<button type="button" class="btn small" id="add-price-2" style="margin-top:10px">+ Linha em branco</button>' : '') +
      '<div id="msg"></div><div class="form-actions"><button class="btn solid" type="submit">Salvar</button>' +
      '<a class="btn" href="#convenios">Cancelar</a>' +
      (linked ? '<button type="button" class="btn danger" id="del">Excluir</button>' : '') + '</div></form>'
    function toggleOwnCode() { $('#own-code-wrap').hidden = $('#own-type').value !== 'codigo' }
    $('#own-type').addEventListener('change', toggleOwnCode)
    toggleOwnCode()
    function addPriceRow(p) {
      $('#prices').insertAdjacentHTML('beforeend', priceRow(p))
      $('#prices-empty').hidden = true
      const row = $('#prices').lastElementChild
      $(p.code ? '[data-pk="value"]' : '[data-pk="code"]', row).focus()
    }
    attachTuss($('#price-tuss'), function (code, name) {
      const existing = $$('[data-price-row]').find(function (r) {
        return $('[data-pk="tableCode"]', r).value === '22' && $('[data-pk="code"]', r).value.trim() === code
      })
      if (existing) {
        $('[data-pk="value"]', existing).focus()
        return toast('Este procedimento já está na tabela.')
      }
      addPriceRow({ tableCode: '22', code: code, description: name.slice(0, 150), value: '' })
    })
    ;['#add-price', '#add-price-2'].forEach(function (sel) {
      if ($(sel)) $(sel).addEventListener('click', function () { addPriceRow({ tableCode: '22', code: '', description: '', value: '' }) })
    })
    $('#prices').addEventListener('click', function (e) {
      if (!e.target.closest('[data-remove-price]')) return
      e.target.closest('tr').remove()
      $('#prices-empty').hidden = $$('[data-price-row]').length > 0
    })
    function readPrices() {
      return $$('[data-price-row]').map(function (r) {
        const code = $('[data-pk="code"]', r).value.trim()
        const raw = $('[data-pk="value"]', r).value
        const value = Fmt.parseMoney(raw)
        if (code && (!raw.trim() || Number.isNaN(value))) throw new Error('Informe o valor do procedimento ' + code + '.')
        return { tableCode: $('[data-pk="tableCode"]', r).value, code: code, description: $('[data-pk="description"]', r).value, value: value }
      }).filter(function (p) { return p.code })
    }
    $('#f').addEventListener('submit', function (e) {
      e.preventDefault()
      try {
        const priceList = readPrices()
        const saved = Repo.saveOperator(id, {
          name: $('#name').value, ansRegistry: $('#ans').value,
          tissVersion: $('#version').value, lastLoteNumber: $('#lastlote').value,
          allowDuplicateGuideNumbers: $('#dup').checked,
          sequentialGuideNumbers: $('#seq').checked
        })
        Repo.linkOperator(c.id, saved.id, { idType: $('#own-type').value, code: $('#own-code').value, prices: priceList })
        toast('Convênio salvo.')
        go('#convenios')
      } catch (err) { showError($('#msg'), err) }
    })
    if (linked) {
      $('#del').addEventListener('click', function () {
        if (!confirm('Excluir o convênio ' + o.name + ' deste contratado?')) return
        try { Repo.unlinkOperator(c.id, id); toast('Convênio excluído deste contratado.'); go('#convenios') } catch (err) { showError($('#msg'), err) }
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Prestador
  // ---------------------------------------------------------------------------

  // Texto do uso da assinatura: médicos contam por CPF, sem repetir.
  function doctorUsage() {
    const limites = window.Assinatura ? window.Assinatura.limites() : null
    const max = limites ? limites.medicos : null
    const used = Repo.doctors().length
    return { max: max, used: used, full: max !== null && used >= max,
      text: max !== null ? 'Usando <strong>' + used + ' de ' + max + '</strong> ' + (max === 1 ? 'médico' : 'médicos') + ' na assinatura.' : '' }
  }

  function typeLabel(c) {
    return c.type === 'cnpj' ? 'CNPJ' : 'CPF'
  }

  // Excluir contratado pede a senha de login (Firebase) por segurança.
  function deleteContractorWithPassword(c, done) {
    if (!c) return
    if (Db.state.guides.some(function (g) { return g.contractorId === c.id })) {
      return toast('Este contratado possui guias cadastradas e não pode ser excluído.', true)
    }
    const old = document.getElementById('pw-dialog')
    if (old) old.remove()
    const dlg = document.createElement('dialog')
    dlg.id = 'pw-dialog'
    dlg.className = 'pw-dialog'
    dlg.innerHTML =
      '<form id="pw-form" novalidate>' +
      '<h2>Excluir contratado</h2>' +
      '<p>Você vai excluir <strong>' + esc(Repo.contractorName(c)) + '</strong>. Médicos e convênios que só ele usa também saem. Não dá para desfazer.</p>' +
      '<label class="field">Digite a sua senha de login para confirmar<input type="password" id="pw-input" autocomplete="current-password"></label>' +
      '<div id="pw-msg"></div>' +
      '<div class="form-actions"><button type="submit" class="btn danger" id="pw-ok">Excluir</button>' +
      '<button type="button" class="btn" id="pw-cancel">Cancelar</button></div></form>'
    document.body.appendChild(dlg)
    dlg.showModal()
    $('#pw-input', dlg).focus()
    $('#pw-cancel', dlg).addEventListener('click', function () { dlg.close(); dlg.remove() })
    $('#pw-form', dlg).addEventListener('submit', function (e) {
      e.preventDefault()
      const pw = $('#pw-input', dlg).value
      if (!pw) return showError($('#pw-msg', dlg), new Error('Digite a senha.'))
      $('#pw-ok', dlg).disabled = true
      $('#pw-msg', dlg).innerHTML = '<p class="hint">Conferindo a senha…</p>'
      const check = typeof obterAuth === 'function'
        ? obterAuth().then(function (auth) {
            const user = auth.currentUser
            if (!user) throw new Error('Sessão expirada. Saia e entre de novo.')
            return user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email, pw))
          })
        : Promise.reject(new Error('Login indisponível no momento.'))
      check.then(function () {
        Repo.deleteContractor(c.id)
        dlg.close(); dlg.remove()
        toast('Contratado excluído.')
        done()
      }).catch(function (err) {
        $('#pw-ok', dlg).disabled = false
        const code = err && err.code
        const msg = code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials'
          ? 'Senha incorreta.'
          : code === 'auth/too-many-requests' ? 'Muitas tentativas. Aguarde alguns minutos e tente de novo.'
          : (err && err.message) || 'Não foi possível conferir a senha.'
        showError($('#pw-msg', dlg), new Error(msg))
        $('#pw-input', dlg).select()
      })
    })
  }

  function viewContractors() {
    const list = Repo.contractors()
    if (!list.length) return go('#contratado/novo')
    app.innerHTML =
      '<div class="page-head"><div><h1>Qual contratado você vai usar?</h1><p class="sub">Convênios, valores, guias e lotes ficam separados por contratado. ' + doctorUsage().text + '</p></div>' +
      '<div class="actions"><a class="btn solid" href="#contratado/novo">Novo contratado</a></div></div>' +
      '<div class="table-wrap"><table class="list"><thead><tr><th>Contratado</th><th>Tipo</th><th class="num">Médicos</th><th class="num">Convênios</th><th></th></tr></thead><tbody>' +
      list.map(function (c) {
        return '<tr><td><strong>' + esc(Repo.contractorName(c)) + '</strong></td><td>' + typeLabel(c) + '</td>' +
          '<td class="num">' + c.doctorIds.length + '</td><td class="num">' + Object.keys(c.byOperator).length + '</td>' +
          '<td class="row-actions"><button class="btn small solid" data-use="' + c.id + '">Usar este</button>' +
          '<button class="btn small danger" data-del-contractor="' + c.id + '">Excluir</button></td></tr>'
      }).join('') + '</tbody></table></div>'
    $$('[data-del-contractor]').forEach(function (b) {
      b.addEventListener('click', function () {
        const c = Repo.contractor(Number(b.dataset.delContractor))
        deleteContractorWithPassword(c, function () { render() })
      })
    })
    $$('[data-use]').forEach(function (b) {
      b.addEventListener('click', function () {
        Repo.setCurrent(Number(b.dataset.use))
        guideFilter.doctorId = ''
        guideFilter.operatorId = ''
        go('#guias')
      })
    })
  }

  function viewContractorForm(id) {
    const c = id ? Repo.contractor(id) : { type: 'cpf', name: '', cnpj: '', cnes: '' }
    if (!c) return go('#contratados')
    const hasGuides = !!id && Db.state.guides.some(function (g) { return g.contractorId === id })
    app.innerHTML =
      '<div class="page-head"><div><h1>' + (id ? 'Editar contratado' : 'Novo contratado') + '</h1><p class="sub">Contratado é quem recebe do convênio: o próprio médico pelo CPF ou a clínica pelo CNPJ.</p></div></div>' +
      '<form class="card" id="f" novalidate><div class="grid">' +
      '<label class="field c4">Tipo <span class="req">*</span><select id="ctype"' + (hasGuides ? ' disabled' : '') + '>' +
      options([{ value: 'cpf', label: 'CPF (o próprio médico)' }, { value: 'cnpj', label: 'CNPJ (clínica)' }], c.type) + '</select></label>' +
      '<label class="field c8">Nome do contratado <span id="cname-req" class="req">*</span><input id="cname" maxlength="70" value="' + esc(c.name) + '"><span class="hint" id="cname-hint">Vazio = nome do médico.</span></label>' +
      '<label class="field c6" id="cnpj-wrap">CNPJ <span class="req">*</span><input class="code" id="cnpj" inputmode="numeric" value="' + esc(c.cnpj) + '"></label>' +
      '<label class="field c6">CNES<input class="code" id="cnes" inputmode="numeric" maxlength="7" value="' + esc(c.cnes) + '"><span class="hint">Vazio = 9999999 (sem CNES)</span></label>' +
      '</div><div id="msg"></div><div class="form-actions"><button class="btn solid" type="submit">Salvar</button>' +
      (Db.state.contractors.length ? '<a class="btn" href="' + (id ? '#prestador' : '#contratados') + '">Voltar</a>' : '') +
      (id ? '<button type="button" class="btn danger" id="del">Excluir</button>' : '') + '</div></form>'
    function toggleType() {
      const cnpj = $('#ctype').value === 'cnpj'
      $('#cnpj-wrap').hidden = !cnpj
      $('#cname-req').hidden = !cnpj
      $('#cname-hint').hidden = cnpj
    }
    $('#ctype').addEventListener('change', toggleType)
    toggleType()
    $('#f').addEventListener('submit', function (e) {
      e.preventDefault()
      const dadosContratado = { type: $('#ctype').value, name: $('#cname').value, cnpj: $('#cnpj').value, cnes: $('#cnes').value }
      const botao = e.target.querySelector('button[type="submit"]')
      // CNPJ só pode estar em uma conta do Guias TISS (js/exclusivos.js).
      const checar = dadosContratado.type === 'cnpj' && window.Exclusivos ? window.Exclusivos.checarCnpj(dadosContratado.cnpj) : Promise.resolve()
      if (botao) botao.disabled = true
      checar.then(function () {
        const saved = Repo.saveContractor(id, dadosContratado)
        Repo.setCurrent(saved.id)
        toast('Contratado salvo.')
        go('#prestador')
      }).catch(function (err) {
        if (botao) botao.disabled = false
        showError($('#msg'), err)
      })
    })
    if (id) {
      $('#del').addEventListener('click', function () {
        deleteContractorWithPassword(c, function () { go('#contratados') })
      })
    }
  }

  function viewPrestador() {
    const c = Repo.current()
    const doctors = Repo.doctorsOf(c)
    const usage = doctorUsage()
    const canAdd = c.type === 'cnpj' || !doctors.length
    const others = Repo.doctors().filter(function (d) { return c.doctorIds.indexOf(d.id) < 0 })
    app.innerHTML =
      '<div class="page-head"><div><h1>Prestador</h1><p class="sub">' + esc(Repo.contractorName(c)) + ' · ' + typeLabel(c) +
      (c.cnpj ? ' · <span class="mono">' + esc(c.cnpj) + '</span>' : '') + (usage.text ? '. ' + usage.text : '') + '</p></div>' +
      '<div class="actions"><a class="btn" href="#contratado/' + c.id + '">Editar contratado</a><a class="btn" href="#contratado/novo">Novo contratado</a></div></div>' +
      '<div class="card"><h2>' + (c.type === 'cnpj' ? 'Médicos executantes' : 'Médico') + '</h2>' +
      (canAdd && usage.full ? '<div class="alert warn" style="margin-top:10px">Sua assinatura chegou ao limite de médicos. Médicos já cadastrados ainda podem ser adicionados aqui. Para liberar mais, fale com a Remasol.</div>' : '') +
      '<div id="msg"></div>' +
      (canAdd
        ? '<div class="filters" style="margin-top:12px">' +
          (others.length ? '<label class="field">Adicionar médico já cadastrado<select id="add-doctor">' +
            options(others.map(function (d) { return { value: d.id, label: d.professionalName || 'Sem nome' } }), '', 'Escolha um médico…') + '</select><span class="hint">Mesmo CPF: não conta de novo na assinatura.</span></label>' : '') +
          (usage.full ? '' : '<a class="btn solid" href="#medico/novo" style="align-self:center">Novo médico</a>') + '</div>'
        : '') +
      '<div class="table-wrap" style="margin-top:12px">' +
      (doctors.length
        ? '<table class="list"><thead><tr><th>Profissional</th><th>Conselho</th><th>CBO-S</th><th class="num">Guias</th><th></th></tr></thead><tbody>' +
          doctors.map(function (d) {
            const count = Db.state.guides.filter(function (g) { return g.contractorId === c.id && g.doctorId === d.id }).length
            return '<tr><td><strong>' + esc(d.professionalName || 'Sem nome') + '</strong></td>' +
              '<td class="mono nowrap">' + esc(d.councilNumber) + (d.councilNumber ? ' / ' + esc(TISS.label(TISS.UFS, d.councilUf)) : '') + '</td>' +
              '<td class="mono">' + esc(d.cbos) + '</td><td class="num">' + count + '</td>' +
              '<td class="row-actions"><a class="link-btn" href="#medico/' + d.id + '">Editar</a>' +
              '<button class="link-btn danger" data-remove-doctor="' + d.id + '">Excluir</button></td></tr>'
          }).join('') + '</tbody></table>'
        : '<p class="empty">Nenhum médico neste contratado.</p>') + '</div></div>'
    if ($('#add-doctor')) {
      $('#add-doctor').addEventListener('change', function (e) {
        if (!e.target.value) return
        const medico = Repo.doctor(Number(e.target.value))
        // Médico em contratado por CPF só pode estar em uma conta do Guias TISS (js/exclusivos.js).
        const checar = c.type === 'cpf' && medico && window.Exclusivos ? window.Exclusivos.checarCpf(medico.contractorCpf) : Promise.resolve()
        checar.then(function () {
          Repo.addDoctorTo(c.id, Number(e.target.value))
          toast('Médico adicionado.')
          viewPrestador()
        }).catch(function (err) { showError($('#msg'), err) })
      })
    }
    $$('[data-remove-doctor]').forEach(function (b) {
      b.addEventListener('click', function () {
        const d = Repo.doctor(Number(b.dataset.removeDoctor))
        if (!confirm('Excluir ' + (d.professionalName || 'este médico') + ' deste contratado?')) return
        try {
          Repo.removeDoctorFrom(c.id, d.id)
          toast('Médico excluído deste contratado.')
          viewPrestador()
        } catch (err) { showError($('#msg'), err) }
      })
    })
  }

  function viewDoctorForm(id) {
    const s = id
      ? Repo.doctor(id)
      : { professionalName: '', councilCode: '06', councilNumber: '', councilUf: Db.state.settings.councilUf || '33', cbos: '', contractorCpf: '' }
    if (!s) return go('#prestador')
    if (!id) {
      const c = Repo.current()
      if (c.type === 'cpf' && c.doctorIds.length) return go('#prestador')
    }
    app.innerHTML =
      '<div class="page-head"><div><h1>' + (id ? 'Editar médico' : 'Novo médico') + '</h1><p class="sub">Dados de quem executa o atendimento. Valem em todos os contratados deste médico.</p></div></div>' +
      '<form class="card" id="f" novalidate><div class="grid">' +
      '<label class="field c8">Nome do profissional <span class="req">*</span><input id="pname" maxlength="70" value="' + esc(s.professionalName) + '"></label>' +
      '<label class="field c4">Conselho<select id="council">' + options(TISS.COUNCILS, s.councilCode) + '</select></label>' +
      '<label class="field c4">Número no conselho <span class="req">*</span><input class="code" id="cnumber" maxlength="15" value="' + esc(s.councilNumber) + '"></label>' +
      '<label class="field c2">UF<select id="uf">' + options(TISS.UFS, s.councilUf) + '</select></label>' +
      '<label class="field c6">CBO-S <span class="req">*</span><select id="cbos">' + options(TISS.CBOS.map(function (c) { return { value: c.value, label: c.value + ' — ' + c.label } }), s.cbos, 'Selecione…') + '</select></label>' +
      '<label class="field c6">CPF do médico <span class="req">*</span><input class="code" id="cpf" inputmode="numeric" value="' + esc(s.contractorCpf) + '"><span class="hint">Cada CPF conta como 1 médico na assinatura.</span></label>' +
      '</div><div id="msg"></div><div class="form-actions"><button class="btn solid" type="submit">Salvar</button>' +
      '<a class="btn" href="#prestador">Voltar</a></div></form>'
    $('#f').addEventListener('submit', function (e) {
      e.preventDefault()
      const dadosMedico = {
        professionalName: $('#pname').value.trim(), councilCode: $('#council').value, councilNumber: $('#cnumber').value.trim(),
        councilUf: $('#uf').value, cbos: $('#cbos').value, contractorCpf: $('#cpf').value.trim()
      }
      // Médico que fatura no próprio CPF só pode estar em uma conta do Guias TISS (js/exclusivos.js).
      const atual = Repo.current()
      const porCpf = id
        ? Db.state.contractors.some(function (x) { return x.type === 'cpf' && x.doctorIds.indexOf(id) >= 0 })
        : !!(atual && atual.type === 'cpf')
      const checar = porCpf && window.Exclusivos ? window.Exclusivos.checarCpf(dadosMedico.contractorCpf) : Promise.resolve()
      const botao = e.target.querySelector('button[type="submit"]')
      if (botao) botao.disabled = true
      checar.then(function () {
        Repo.saveDoctor(id, dadosMedico, id ? null : Repo.current().id)
        toast('Dados do médico salvos.')
        go('#prestador')
      }).catch(function (err) {
        if (botao) botao.disabled = false
        showError($('#msg'), err)
      })
    })
  }

  // ---------------------------------------------------------------------------
  // Backup
  // ---------------------------------------------------------------------------

  // ----- Guias perdidas na sincronização antiga: procura nas cópias antigas guardadas neste computador
  // (localStorage, do tempo em que os dados ficavam só no navegador ou na nuvem antiga) guias que não
  // existem mais na conta, e deixa o usuário escolher quais recuperar.
  function copiasAntigas() {
    const email = window.Assinatura && window.Assinatura.email ? window.Assinatura.email() : ''
    const chaves = ['guias-tiss:dados:' + email, 'guias-tiss:base:' + email, 'guias-tiss:dados']
    const out = []
    chaves.forEach(function (k) {
      let t = null
      try { t = localStorage.getItem(k) } catch (e) { /* ok */ }
      if (!t) return
      try { const d = JSON.parse(t); if (d && Array.isArray(d.guides)) out.push(d) } catch (e) { /* ok */ }
    })
    return out
  }
  function chaveGuia(g, ops) {
    const op = Db.byId(ops || [], g.operatorId)
    return [Fmt.normalize(op ? op.name : String(g.operatorId)), String(g.providerGuideNumber || '').trim(), String(g.cardNumber || '').replace(/\D/g, '')].join('|')
  }
  function guiasPerdidas() {
    const atuais = {}
    const uids = {}
    Db.state.guides.forEach(function (g) { atuais[chaveGuia(g, Db.state.operators)] = true; if (g.uid) uids[g.uid] = true })
    const achadas = []
    const vistas = {}
    copiasAntigas().forEach(function (d) {
      d.guides.forEach(function (g) {
        const k = chaveGuia(g, d.operators)
        if ((g.uid && uids[g.uid]) || atuais[k] || vistas[k]) return
        vistas[k] = true
        const p = Db.byId(d.patients || [], g.patientId)
        const op = Db.byId(d.operators || [], g.operatorId)
        achadas.push({ guia: g, paciente: p, convenio: op, copia: d })
      })
    })
    return achadas.sort(function (a, b) { return String(b.guia.serviceDate || '').localeCompare(String(a.guia.serviceDate || '')) })
  }
  function mostrarGuiasPerdidas() {
    const lista = guiasPerdidas()
    const caixa = $('#perdidas')
    if (!lista.length) { caixa.innerHTML = '<p class="empty">Nenhuma guia perdida encontrada neste computador.</p>'; return }
    caixa.innerHTML = '<p style="margin-top:10px"><strong>' + lista.length + (lista.length === 1 ? ' guia encontrada' : ' guias encontradas') + '</strong> neste computador ' + (lista.length === 1 ? 'que não está mais' : 'que não estão mais') + ' na sua conta. ' +
      'Confira e marque as que devem voltar (se alguma foi excluída de propósito, deixe desmarcada).</p>' +
      '<div class="table-wrap"><table class="list"><thead><tr><th></th><th>Nº</th><th>Tipo</th><th>Data</th><th>Beneficiário</th><th>Convênio</th></tr></thead><tbody>' +
      lista.map(function (x, i) {
        return '<tr><td><input type="checkbox" data-perdida="' + i + '" checked></td><td class="mono">' + esc(x.guia.providerGuideNumber || '—') + '</td>' +
          '<td>' + esc(guideTypeLabel(x.guia.guideType)) + '</td><td>' + esc(Fmt.date(x.guia.serviceDate)) + '</td>' +
          '<td>' + esc(x.paciente ? x.paciente.name : '—') + '</td><td>' + esc(x.convenio ? x.convenio.name : '—') + '</td></tr>'
      }).join('') + '</tbody></table></div>' +
      '<div class="form-actions"><button class="btn solid" id="recuperar-perdidas">Recuperar as marcadas</button></div>'
    $('#recuperar-perdidas').addEventListener('click', function () {
      const marcadas = $$('[data-perdida]').filter(function (c) { return c.checked }).map(function (c) { return lista[Number(c.dataset.perdida)] })
      if (!marcadas.length) return toast('Marque ao menos uma guia.', true)
      let voltaram = 0
      const pulos = []
      marcadas.forEach(function (x) {
        const g = Db.clone(x.guia)
        // Convênio: mesmo id e nome; senão, pelo nome.
        let op = Db.byId(Db.state.operators, g.operatorId)
        if (!op || (x.convenio && Fmt.normalize(op.name) !== Fmt.normalize(x.convenio.name))) {
          op = x.convenio ? Db.state.operators.find(function (o) { return Fmt.normalize(o.name) === Fmt.normalize(x.convenio.name) }) : null
        }
        if (!op) { pulos.push(g.providerGuideNumber + ' (convênio não encontrado)'); return }
        g.operatorId = op.id
        if (!Db.byId(Db.state.contractors, g.contractorId)) g.contractorId = Repo.current().id
        const contr = Db.byId(Db.state.contractors, g.contractorId)
        if (!Db.byId(Db.state.doctors, g.doctorId) && contr && contr.doctorIds.length) g.doctorId = contr.doctorIds[0]
        // Beneficiário: pela carteirinha ou nome; senão volta junto.
        if (x.paciente) {
          const card = String(x.paciente.insuranceCardNumber || g.cardNumber || '').replace(/\D/g, '')
          let pa = Db.state.patients.find(function (p) { return card && String(p.insuranceCardNumber || '').replace(/\D/g, '') === card }) ||
            Db.state.patients.find(function (p) { return Fmt.normalize(p.name) === Fmt.normalize(x.paciente.name) })
          if (!pa) {
            pa = Db.clone(x.paciente)
            pa.id = Db.nextId('patient')
            pa.uid = Db.uid()
            if (pa.insuranceOperatorId != null) pa.insuranceOperatorId = op.id
            Db.state.patients.push(pa)
          }
          g.patientId = pa.id
        }
        g.id = Db.nextId('guide')
        g.uid = Db.uid()
        g.loteId = null
        if (g.linkedSadtId != null) g.linkedSadtId = null
        if (g.linkedHonorId != null) g.linkedHonorId = null
        Db.state.guides.push(g)
        voltaram++
      })
      Db.save()
      toast(voltaram + (voltaram === 1 ? ' guia recuperada.' : ' guias recuperadas.') + (pulos.length ? ' Não recuperadas: ' + pulos.join(', ') : ''), !!pulos.length)
      mostrarGuiasPerdidas()
    })
  }

  function viewBackup() {
    const st = Db.state
    let used = 0
    used = Db.texto().length
    app.innerHTML =
      '<div class="page-head"><div><h1>Backup</h1><p class="sub">' + (window.Nuvem ? 'Seus dados ficam na nuvem da sua conta e aparecem em qualquer computador em que você entrar. O backup é uma cópia extra, para guardar onde quiser.' : 'Os dados ficam só neste navegador, neste computador. Salve um backup com frequência.') + '</p></div></div>' +
      '<div class="card"><h2>Seus dados</h2><p class="muted" style="margin-top:6px">' +
      st.contractors.length + (st.contractors.length === 1 ? ' contratado · ' : ' contratados · ') + st.doctors.length + (st.doctors.length === 1 ? ' médico · ' : ' médicos · ') + st.guides.length + ' guias · ' + st.lotes.length + ' lotes · ' + st.patients.length + ' beneficiários · ' +
      st.operators.length + ' convênios · ' +
      st.contractors.reduce(function (n, c) { return n + Object.keys(c.byOperator).reduce(function (m, k) { return m + (c.byOperator[k].prices || []).length }, 0) }, 0) + ' valores cadastrados · ' +
      '<span class="mono">' + (used / 1024).toFixed(0) + ' KB</span> usados</p>' +
      '<div class="form-actions"><button class="btn solid" id="export">Baixar backup</button>' +
      '<label class="btn" for="import-file">Restaurar backup…</label><input type="file" id="import-file" accept=".json,application/json" hidden></div>' +
      '<div id="msg"></div></div>' +
      '<div class="card"><h2>Importar guias de um XML</h2><p class="muted" style="margin-top:6px">' +
      'Tem o arquivo XML de um lote (ENVIO_LOTE_GUIAS) mas perdeu as guias? Importe o XML e as guias (consulta, SP/SADT e honorários) voltam como <strong>pendentes</strong>, prontas para conferir e gerar um novo lote. ' +
      'Para recorrer de glosa de um lote que já foi enviado por outro sistema, use <a href="#lotes">Lotes XML → Registrar lote enviado por fora</a>. ' +
      'O XML não guarda o nome do beneficiário, então ele entra como “Paciente + carteirinha” para você completar depois. Esta importação <strong>soma</strong> à sua conta, não apaga nada.</p>' +
      '<div class="form-actions"><label class="btn solid" for="import-xml-file">Escolher XML…</label>' +
      '<input type="file" id="import-xml-file" accept=".xml,text/xml,application/xml" hidden></div>' +
      '<div id="import-xml-msg"></div></div>' +
      (window.Nuvem ? '<div class="card"><h2>Guias que sumiram</h2><p class="muted" style="margin-top:6px">' +
        'Antes de 02/12/2026, quando duas pessoas salvavam ao mesmo tempo, uma guia podia se perder na nuvem. ' +
        'Se ela foi digitada <strong>neste computador</strong>, a cópia antiga pode ainda estar guardada aqui. Faça a busca em cada computador da clínica.</p>' +
        '<div class="form-actions"><button class="btn" id="procurar-perdidas">Procurar guias perdidas neste computador</button></div><div id="perdidas"></div></div>' : '') +
      '<div class="card"><h2>Apagar tudo</h2><p class="muted" style="margin-top:6px">' + (window.Nuvem ? 'Remove todos os dados da sua conta, na nuvem e em todos os computadores. Baixe um backup antes.' : 'Remove todos os dados deste navegador. Baixe um backup antes.') + '</p>' +
      '<div class="form-actions"><button class="btn danger" id="reset">Apagar todos os dados</button></div></div>'
    if ($('#procurar-perdidas')) $('#procurar-perdidas').addEventListener('click', mostrarGuiasPerdidas)
    $('#export').addEventListener('click', function () {
      const stamp = Fmt.today()
      download('guias-tiss-backup-' + stamp + '.json', Db.exportJson(), 'application/json', false)
      toast('Backup baixado.')
    })
    $('#import-file').addEventListener('change', function (e) {
      const file = e.target.files[0]
      if (!file) return
      if (!confirm('Restaurar o backup "' + file.name + '"? Os dados atuais ' + (window.Nuvem ? 'da sua conta' : 'deste navegador') + ' serão substituídos.')) {
        e.target.value = ''
        return
      }
      const reader = new FileReader()
      reader.onload = function () {
        try {
          Db.importJson(String(reader.result))
          toast('Backup restaurado.')
          viewBackup()
        } catch (err) { showError($('#msg'), err) }
      }
      reader.readAsText(file)
    })
    $('#import-xml-file').addEventListener('change', function (e) {
      const file = e.target.files[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = function () {
        try {
          const r = window.ImportarXml.importar(String(reader.result))
          const nomesTipo = { consulta: 'consulta', sadt: 'SP/SADT', honorarios: 'honorários' }
          const detalhe = Object.keys(r.tipos || {}).map(function (k) { return r.tipos[k] + ' de ' + nomesTipo[k] }).join(', ')
          const partes = [r.criadas + (r.criadas === 1 ? ' guia importada' : ' guias importadas') + (detalhe ? ' (' + detalhe + ')' : '')]
          if (r.repetidas) partes.push(r.repetidas + ' já existiam (puladas)')
          if (r.pacientes) partes.push(r.pacientes + (r.pacientes === 1 ? ' beneficiário criado' : ' beneficiários criados'))
          toast('Pronto! ' + partes.join(', ') + '. Confira os nomes dos beneficiários.')
          go('#guias')
        } catch (err) { showError($('#import-xml-msg'), err) }
      }
      reader.readAsText(file, 'ISO-8859-1')
      e.target.value = ''
    })
    $('#reset').addEventListener('click', function () {
      if (prompt('Para apagar tudo, digite APAGAR') !== 'APAGAR') return
      Db.reset()
      toast('Dados apagados.')
      go('#guias')
    })
  }

  render()
})()
