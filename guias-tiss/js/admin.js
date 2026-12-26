// Painel da Remasol (admin.html): cadastro dos clientes do Guias TISS.
// Para cada médico/clínica você define o plano, a situação (período grátis, ativo, suspenso)
// e o serviço Faturista com o valor combinado. Quando o médico entrar, ele vê exatamente isso.
// Só entra quem estiver em ADMIN_EMAILS (js/firebase-config.js) com o e-mail confirmado;
// as regras do Firestore (firestore.rules) garantem isso também no servidor.
'use strict'

// "Pular feriados do RJ": vale o que foi salvo no painel; se nunca foi salvo, a lista FERIADOS_RJ_MD5.
function feriadosRJMarcado(c) {
  if (typeof c.feriadosRJ === 'boolean') return c.feriadosRJ
  try {
    return typeof FERIADOS_RJ_MD5 !== 'undefined' && typeof md5 === 'function' && FERIADOS_RJ_MD5.indexOf(md5(String(c.email || c.id || '').trim().toLowerCase())) !== -1
  } catch (e) { return false }
}

;(function () {
  const painel = document.getElementById('painel')
  const contaEl = document.getElementById('conta')
  let auth = null
  let db = null
  let clientes = []
  let acessos = {} // e-mail → lista de aparelhos ({ navegador, sistema, primeiroEm, ultimoEm })
  let filtro = ''

  const $ = function (s, r) { return (r || document).querySelector(s) }
  const $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)) }

  function esc(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  let toastTimer = null
  function toast(texto, erro) {
    const el = document.getElementById('toast')
    el.textContent = texto
    el.className = 'toast show' + (erro ? ' error' : '')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () { el.className = 'toast' }, erro ? 5000 : 2600)
  }

  function erroHtml(err) {
    return '<div class="alert error">' + esc(mensagemErro(err)) + '</div>'
  }

  function ehAdmin(user) {
    return !!(user && user.emailVerified && ADMIN_EMAILS.indexOf(String(user.email).toLowerCase()) >= 0)
  }

  function parseDinheiro(texto) {
    const limpo = String(texto || '').replace(/[^\d,.-]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')
    return limpo ? Number(limpo) : NaN
  }

  function dinheiroCampo(v) {
    return v || v === 0 ? Number(v).toFixed(2).replace('.', ',') : ''
  }

  function dataCampo(valor) {
    const d = paraData(valor)
    if (!d) return ''
    const pad = function (n) { return String(n).padStart(2, '0') }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
  }

  function dataTexto(valor) {
    const d = paraData(valor)
    return d ? d.toLocaleDateString('pt-BR') : ''
  }

  // Contagens gravadas pelo app do cliente (sem dados de pacientes), comparadas com o plano.
  function usoTexto(c) {
    const u = c.uso
    if (!u) return '<br><span class="muted">uso: ainda sem contagem</span>'
    const l = Planos.limites(Object.assign({}, c, { status: 'ativo' }))
    const passou = function (n, max) { return max != null && n > max }
    const parte = function (n, max, um, varios) {
      const t = n + ' ' + (n === 1 ? um : varios) + (max != null ? '/' + max : '')
      return passou(n, max) ? '<strong class="uso-passou">' + esc(t) + '</strong>' : esc(t)
    }
    return '<br><span class="muted uso">' +
      parte(u.medicos, l && (l.medicosCnpj || l.medicos), 'médico', 'médicos') + ' · ' +
      parte(u.convenios, l && l.convenios, 'convênio', 'convênios') + ' · ' +
      esc(u.prestadores + (u.prestadores === 1 ? ' prestador' : ' prestadores')) + ' · ' +
      esc(u.guias + (u.guias === 1 ? ' guia' : ' guias')) +
      (u.atualizadoEm ? ' <span title="Atualizado em ' + esc(dataHoraTexto(u.atualizadoEm)) + '">(' + esc(dataTexto(u.atualizadoEm)) + ')</span>' : '') +
      '</span>'
  }

  // Aparelhos (navegadores) que entraram no login: nos últimos 7 dias e usando agora (últimos 10 min).
  function acessosTexto(c) {
    const lista = acessos[c.id] || []
    if (!lista.length) return '<span class="muted">—</span>'
    const agora = Date.now()
    const ms = function (v) { const d = paraData(v); return d ? d.getTime() : 0 }
    const semana = lista.filter(function (a) { return agora - ms(a.ultimoEm) < 7 * 86400000 })
    const ativos = lista.filter(function (a) { return agora - ms(a.ultimoEm) < 10 * 60000 })
    const atual = typeof VERSAO_APP !== 'undefined' ? VERSAO_APP : ''
    const ordenada = lista.slice().sort(function (a, b) { return ms(b.ultimoEm) - ms(a.ultimoEm) })
    const desatualizados = semana.filter(function (a) { return atual && a.versao !== atual })
    const detalhe = ordenada.map(function (a) {
      return a.navegador + ' · ' + a.sistema + ' — último acesso ' + dataHoraTexto(a.ultimoEm) +
        (atual ? (a.versao === atual ? ' — versão atual' : ' — VERSÃO ANTIGA (precisa Ctrl+F5)') : '')
    }).join('\n')
    return '<span title="' + esc(detalhe) + '">' +
      '<strong>' + semana.length + (semana.length === 1 ? ' aparelho' : ' aparelhos') + '</strong> <span class="muted">(7 dias)</span>' +
      (ativos.length ? '<br><span class="tag teal">' + ativos.length + ' usando agora</span>' : '') +
      (lista.length > semana.length ? '<br><span class="muted">' + lista.length + ' no total</span>' : '') +
      (desatualizados.length ? '<br><span class="tag amber">' + desatualizados.length + ' com versão antiga</span>' : (semana.length ? '<br><span class="muted">todos atualizados</span>' : '')) +
      '<br><button type="button" class="link-btn" data-acessos="' + esc(c.id) + '">ver aparelhos</button>' +
      '</span>'
  }

  // Versão dos termos aceita pelo cliente (TERMOS_VERSAO = a atual, em firebase-config.js).
  function termosTexto(c) {
    if (!c.termosVersao) return '<span class="muted">ainda não aceitou</span>'
    const atual = typeof TERMOS_VERSAO === 'undefined' || c.termosVersao === TERMOS_VERSAO
    return (atual ? '<span class="tag teal">' : '<span class="tag amber">') + 'v' + esc(c.termosVersao) + '</span>' +
      (c.termosAceitoEm ? '<br><span class="muted">em ' + esc(dataHoraTexto(c.termosAceitoEm)) + '</span>' : '') +
      (atual ? '' : '<br><span class="muted">aceita a v' + esc(TERMOS_VERSAO) + ' no próximo acesso</span>')
  }

  function dataHoraTexto(valor) {
    const d = paraData(valor)
    return d ? d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''
  }

  function statusTag(c) {
    const s = c.status || 'teste'
    const label = (Planos.STATUS.find(function (x) { return x.value === s }) || { label: s }).label
    const cor = s === 'ativo' ? 'teal' : s === 'suspenso' ? 'red' : 'amber'
    return '<span class="tag ' + cor + '">' + esc(label) + '</span>'
  }

  // ---------------------------------------------------------------------------
  // Entrar
  // ---------------------------------------------------------------------------

  function telaLogin(aviso) {
    contaEl.innerHTML = ''
    painel.innerHTML =
      '<form class="card admin-login" id="f-login" novalidate>' +
      '<h1>Painel Remasol</h1><p class="muted">Entre com o e-mail da Remasol.</p>' +
      (aviso ? '<div class="alert warn">' + aviso + '</div>' : '') +
      '<div class="grid">' +
      '<label class="field c12">E-mail<input id="l-email" type="email" autocomplete="email"></label>' +
      '<label class="field c12">Senha<input id="l-senha" type="password" autocomplete="current-password"></label>' +
      '</div><div id="l-msg"></div>' +
      '<div class="form-actions"><button class="btn solid" type="submit">Entrar</button></div></form>'
    $('#f-login').addEventListener('submit', function (e) {
      e.preventDefault()
      const botao = e.target.querySelector('button')
      botao.disabled = true
      auth.signInWithEmailAndPassword($('#l-email').value.trim(), $('#l-senha').value)
        .catch(function (err) { $('#l-msg').innerHTML = erroHtml(err) })
        .finally(function () { botao.disabled = false })
    })
  }

  function semPermissao(user) {
    const naoConfirmado = ADMIN_EMAILS.indexOf(String(user.email).toLowerCase()) >= 0 && !user.emailVerified
    painel.innerHTML = '<div class="card admin-login"><h1>Sem acesso</h1>' +
      (naoConfirmado
        ? '<p>O e-mail ' + esc(user.email) + ' ainda não foi confirmado. Abra o link de confirmação que o Guias TISS enviou e entre de novo.</p>' +
          '<div class="form-actions"><button class="btn solid" id="reenviar">Reenviar confirmação</button><button class="btn" id="sair">Sair</button></div>'
        : '<p>A conta ' + esc(user.email) + ' não é de administração.</p><div class="form-actions"><button class="btn" id="sair">Sair</button></div>') +
      '<div id="l-msg"></div></div>'
    $('#sair').addEventListener('click', function () { auth.signOut() })
    if ($('#reenviar')) {
      $('#reenviar').addEventListener('click', function (e) {
        e.target.disabled = true
        user.sendEmailVerification().then(function () { toast('Link de confirmação enviado.') },
          function (err) { $('#l-msg').innerHTML = erroHtml(err) })
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Lista de clientes
  // ---------------------------------------------------------------------------

  function carregar() {
    painel.innerHTML = '<p class="muted">Carregando clientes…</p>'
    return comTempo(db.collection('clientes').get()).then(function (snap) {
      clientes = snap.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()) })
      clientes.sort(function (a, b) { return (a.nome || a.id).localeCompare(b.nome || b.id, 'pt-BR') })
      // Aparelhos que entraram em cada login (subcoleção clientes/{email}/acessos). Se falhar, segue sem.
      return comTempo(db.collectionGroup('acessos').get()).then(function (s) {
        acessos = {}
        s.docs.forEach(function (d) {
          const email = d.ref.parent.parent && d.ref.parent.parent.id
          if (!email) return
          ;(acessos[email] = acessos[email] || []).push(Object.assign({ id: d.id }, d.data()))
        })
      }).catch(function (err) { console.warn('Painel: acessos indisponíveis —', err && err.message); acessos = {} })
    }).then(function () {
      if (clientes.length || painel.innerHTML.indexOf('Carregando') >= 0) telaLista()
    }).catch(function (err) {
      painel.innerHTML = erroHtml(err) + '<button class="btn" id="tentar">Tentar de novo</button>'
      $('#tentar').addEventListener('click', carregar)
    })
  }

  // Contas criadas pelo site depois da última vez que você marcou como vistas.
  // Sem marcação ainda neste navegador, considera os últimos 7 dias.
  const CHAVE_VISTAS = 'guias-tiss:painel:contas-vistas'

  function vistasEm() {
    try {
      const salvo = Number(localStorage.getItem(CHAVE_VISTAS))
      if (salvo) return salvo
    } catch (e) { /* segue com o padrão */ }
    return Date.now() - 7 * 24 * 60 * 60 * 1000
  }

  function contaNova(c) {
    const criada = paraData(c.criadoEm)
    return c.origem === 'site' && !!criada && criada.getTime() > vistasEm()
  }

  // ---------------------------------------------------------------------------
  // Ajuda para quem criou a conta e não usou: depois de DIAS_SEM_USO dias sem nenhum cadastro,
  // o painel mostra a etiqueta e um botão que abre o Gmail com o e-mail de ajuda pronto.
  // ---------------------------------------------------------------------------
  const DIAS_SEM_USO = 10
  const LINK_MANUAL = 'https://guiaxmltiss.com.br/manual'

  function diasDesde(valor) {
    const d = paraData(valor)
    return d ? Math.floor((Date.now() - d.getTime()) / 86400000) : 0
  }

  // Sem uso = o app nunca contou nada, ou contou tudo zero.
  function semUso(c) {
    const u = c.uso
    if (!u) return true
    return !(u.medicos || u.convenios || u.prestadores || u.guias)
  }

  function precisaAjuda(c) {
    return c.status !== 'suspenso' && semUso(c) && diasDesde(c.criadoEm) >= DIAS_SEM_USO
  }

  function fimDoTeste(c) {
    const fim = paraData(c.testeAte)
    if (fim) return fim
    const criada = paraData(c.criadoEm)
    return criada ? new Date(criada.getTime() + DIAS_TESTE * 86400000) : null
  }

  function emailAjuda(c) {
    const primeiroNome = String(c.nome || '').trim().split(/\s+/)[0] || ''
    const nome = primeiroNome ? primeiroNome.charAt(0).toUpperCase() + primeiroNome.slice(1).toLowerCase() : ''
    const fim = fimDoTeste(c)
    const assunto = 'Precisa de ajuda para começar no Guias TISS?'
    const corpo = [
      'Olá' + (nome ? ', ' + nome : '') + '! Tudo bem?',
      '',
      'Aqui é a Renata, da Remasol Fature. Vi que você criou sua conta no Guias TISS há ' + diasDesde(c.criadoEm) +
        ' dias e ainda não começou os cadastros. Quero te ajudar a aproveitar o período grátis.',
      '',
      'Em poucos minutos dá para gerar a primeira guia:',
      '1. Cadastre o prestador (a clínica ou o próprio médico) e o médico.',
      '2. Cadastre o convênio, com o valor da consulta.',
      '3. Cadastre o paciente (pode ser direto na guia).',
      '4. Preencha a guia e, quando juntar as guias, gere o lote XML.',
      '',
      'Preparei um manual com o passo a passo e imagens:',
      LINK_MANUAL,
      '',
      (fim && fim.getTime() > Date.now() ? 'Seu período grátis vai até ' + fim.toLocaleDateString('pt-BR') + '. ' : '') +
        'Se preferir, responda este e-mail ou me chame no WhatsApp (21) 97666-3134 que eu faço o primeiro cadastro junto com você.',
      '',
      'Um abraço,',
      'Renata — Remasol Fature',
      'guiaxmltiss.com.br',
      '',
      'Se não quiser mais receber e-mails como este, é só responder "não quero receber".'
    ].join('\n')
    // Abre na conta de suporte, se ela estiver aberta no navegador (senão o Gmail usa a conta principal).
    const remetente = 'remasolfaturetiss@gmail.com'
    return 'https://mail.google.com/mail/?view=cm&fs=1' +
      (remetente ? '&authuser=' + encodeURIComponent(remetente) : '') +
      '&to=' + encodeURIComponent(c.email || c.id) +
      '&su=' + encodeURIComponent(assunto) +
      '&body=' + encodeURIComponent(corpo)
  }

  function ajudaHtml(c) {
    if (!precisaAjuda(c)) return ''
    return '<br><span class="tag amber" style="margin-top:6px">Sem uso há ' + diasDesde(c.criadoEm) + ' dias</span>' +
      '<br><button type="button" class="btn small" data-ajuda="' + esc(c.id) + '" style="margin-top:6px">E-mail de ajuda</button>' +
      (c.ajudaEmailEm ? '<br><span class="muted">aberto em ' + esc(dataTexto(c.ajudaEmailEm)) + '</span>' : '')
  }

  function telaLista() {
    const ativos = clientes.filter(function (c) { return c.status === 'ativo' })
    const receita = ativos.reduce(function (s, c) { return s + Planos.cobranca(c).total }, 0)
    const comFaturista = clientes.filter(Planos.faturistaAtivo).length
    const termo = filtro.trim().toLowerCase()
    const novas = clientes.filter(contaNova)
    const lista = clientes.filter(function (c) {
      return !termo || (c.nome || '').toLowerCase().indexOf(termo) >= 0 || c.id.indexOf(termo) >= 0
    }).sort(function (a, b) { return Number(contaNova(b)) - Number(contaNova(a)) })

    painel.innerHTML =
      '<div class="page-head"><div><h1>Clientes</h1><p class="sub">Plano, situação e serviço Faturista de cada médico ou clínica.</p></div>' +
      '<div class="actions"><button class="btn solid" id="novo">Cadastrar cliente</button></div></div>' +
      '<div class="admin-numeros">' +
      '<div class="card"><span class="label">Ativos</span><strong>' + ativos.length + '</strong></div>' +
      '<div class="card"><span class="label">Receita mensal (ativos)</span><strong>' + Planos.money(receita) + '</strong></div>' +
      '<div class="card"><span class="label">Em período grátis</span><strong>' + clientes.filter(function (c) { return (c.status || 'teste') === 'teste' }).length + '</strong></div>' +
      '<div class="card"><span class="label">Com Faturista</span><strong>' + comFaturista + '</strong></div>' +
      '</div>' +
      (novas.length
        ? '<div class="alert warn"><strong>' + novas.length + (novas.length === 1 ? ' conta nova' : ' contas novas') + '</strong> criada' + (novas.length === 1 ? '' : 's') + ' pelo site: ' +
          esc(novas.map(function (c) { return c.id }).join(', ')) +
          ' <button type="button" class="link-btn" id="marcar-vistas">Marcar como vistas</button></div>'
        : '') +
      '<div class="filters"><label class="field">Buscar<input id="busca" placeholder="Nome ou e-mail" value="' + esc(filtro) + '"></label></div>' +
      '<div class="table-wrap">' + (lista.length
        ? '<table class="list"><thead><tr><th>Cliente</th><th>Plano</th><th>Faturista</th><th class="num">Total/mês</th><th>Situação</th><th>Criada em</th><th>Confirmou</th><th>Termos</th><th>Acessos</th></tr></thead><tbody>' +
          lista.map(function (c) {
            const plano = Planos.doCliente(c)
            const fat = Planos.faturistaAtivo(c)
            return '<tr><td><strong>' + esc(c.nome || '—') + '</strong>' + (contaNova(c) ? ' <span class="tag amber">Nova</span>' : '') + '<br><span class="mono muted">' + esc(c.id) + '</span>' +
              '<br><button class="btn small" data-editar="' + esc(c.id) + '" style="margin-top:6px">Editar</button>' + ajudaHtml(c) + '</td>' +
              '<td>' + (plano ? esc(plano.nome) + (plano.id === 'personalizado' || plano.id === 'sobmedida' ? '<br><span class="muted">' + esc(Planos.limitesTexto(plano)) + '</span>' : '') : '<span class="muted">—</span>') + usoTexto(c) +
                (c.planoSolicitado && c.plano !== 'sobmedida' ? '<br><span class="muted">pediu: ' + esc(Planos.limitesTexto(c.planoSolicitado)) + '</span>' : '') + '</td>' +
              '<td>' + (fat ? Planos.money(c.faturista.valor) + '<br><span class="muted">' + (c.faturista.incluiPlataforma ? 'inclui plataforma' : 'somado ao plano') + '</span>' +
                (Planos.limites(c) && Planos.limites(c).personalizado ? '<br><span class="muted">' + esc(Planos.limitesTexto(Planos.limites(c))) + '</span>' : '') : '<span class="muted">—</span>') + '</td>' +
              '<td class="num">' + Planos.money(Planos.cobranca(c).total) + '</td>' +
              '<td>' + statusTag(c) + (c.status === 'teste' && c.testeAte ? '<br><span class="muted">até ' + esc(dataTexto(c.testeAte)) + '</span>' : '') + (c.status === 'ativo' && c.pagoAte ? '<br><span class="muted">pago até ' + esc(dataTexto(c.pagoAte)) + (c.formaPagamento === 'assinatura' ? ' · cartão automático' : '') + '</span>' : '') + '</td>' +
              '<td class="nowrap">' + (c.criadoEm ? esc(dataTexto(c.criadoEm)) : '<span class="muted">—</span>') + '</td>' +
              '<td>' + (c.aceitoEm ? esc(dataTexto(c.aceitoEm)) : c.origem === 'site' ? '<span class="muted">criou sozinho</span>' : '<span class="muted">ainda não entrou</span>') + '</td>' +
              '<td>' + termosTexto(c) + '</td>' +
              '<td>' + acessosTexto(c) + '</td></tr>'
          }).join('') + '</tbody></table>'
        : '<p class="empty">' + (clientes.length ? 'Nenhum cliente encontrado.' : 'Nenhum cliente ainda. Clique em "Cadastrar cliente".') + '</p>') +
      '</div>' +
      '<h2 style="margin-top:28px">Prestadores cadastrados</h2>' +
      '<p class="sub">Cada CNPJ de contratado e cada médico que fatura no próprio CPF fica preso à conta que o cadastrou, mesmo depois de excluído. ' +
      'Consulte aqui de quem é e libere só quando a troca for legítima (por exemplo, a clínica mudou de faturista).</p>' +
      '<form id="f-prestador" class="filters"><label class="field">CNPJ ou CPF<input id="p-doc" inputmode="numeric" placeholder="00.000.000/0000-00 ou 000.000.000-00"></label>' +
      '<button class="btn" type="submit">Consultar</button></form>' +
      '<div id="p-res"></div>'

    $('#novo').addEventListener('click', function () { telaForm(null) })
    $$('[data-ajuda]').forEach(function (b) {
      b.addEventListener('click', function () {
        const c = clientes.find(function (x) { return x.id === b.dataset.ajuda })
        if (!c) return
        window.open(emailAjuda(c), '_blank', 'noopener')
        // Guarda a data para você saber que já mandou (o envio em si é você que confirma no Gmail).
        comTempo(db.collection('clientes').doc(c.id).update({ ajudaEmailEm: firebase.firestore.FieldValue.serverTimestamp() }))
          .then(function () { c.ajudaEmailEm = new Date(); telaLista() })
          .catch(function (err) { toast(mensagemErro(err), true) })
      })
    })
    $$('[data-acessos]').forEach(function (b) {
      b.addEventListener('click', function () {
        const td = b.closest('td')
        let caixa = td.querySelector('.acessos-lista')
        if (caixa) { caixa.remove(); return }
        const el = td.querySelector('[title]')
        caixa = document.createElement('div')
        caixa.className = 'acessos-lista'
        caixa.textContent = (el && el.title) || 'Sem registros.'
        td.appendChild(caixa)
      })
    })
    if ($('#marcar-vistas')) {
      $('#marcar-vistas').addEventListener('click', function () {
        try { localStorage.setItem(CHAVE_VISTAS, String(Date.now())) } catch (e) { toast('Este navegador não guardou a marcação.', true) }
        telaLista()
      })
    }
    $('#busca').addEventListener('input', function (e) {
      filtro = e.target.value
      const pos = e.target.selectionStart
      telaLista()
      const campo = $('#busca'); campo.focus(); campo.setSelectionRange(pos, pos)
    })
    $$('[data-editar]').forEach(function (b) {
      b.addEventListener('click', function () {
        telaForm(clientes.find(function (c) { return c.id === b.dataset.editar }))
      })
    })
    $('#f-prestador').addEventListener('submit', function (e) {
      e.preventDefault()
      consultarPrestador($('#p-doc').value)
    })
  }

  // ---------------------------------------------------------------------------
  // Prestadores cadastrados (coleção "exclusivos", ver js/exclusivos.js)
  // ---------------------------------------------------------------------------

  // Mesmo código embaralhado que o app usa: SHA-256 de "guias-tiss:cnpj:<14 dígitos>" ou "guias-tiss:cpf:<11 dígitos>".
  function chavePrestador(chave) {
    const bytes = new TextEncoder().encode('guias-tiss:' + chave)
    return crypto.subtle.digest('SHA-256', bytes).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2) }).join('')
    })
  }

  function consultarPrestador(texto) {
    const res = $('#p-res')
    const n = String(texto || '').replace(/\D/g, '')
    if (n.length !== 14 && n.length !== 11) {
      res.innerHTML = '<div class="alert warn">Digite um CNPJ (14 números) ou um CPF (11 números).</div>'
      return
    }
    const chave = (n.length === 14 ? 'cnpj:' : 'cpf:') + n
    const nome = n.length === 14
      ? 'CNPJ ' + n.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
      : 'CPF ' + n.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
    res.innerHTML = '<p class="muted">Consultando…</p>'
    let id = ''
    chavePrestador(chave).then(function (h) {
      id = h
      return comTempo(db.collection('exclusivos').doc(id).get())
    }).then(function (doc) {
      if (!doc.exists) {
        res.innerHTML = '<div class="alert">' + esc(nome) + ' está livre: nenhuma conta cadastrou.</div>'
        return
      }
      const dono = doc.data().dono || ''
      const cliente = clientes.find(function (c) { return c.id === dono })
      res.innerHTML = '<div class="alert warn">' + esc(nome) + ' pertence à conta <strong>' + esc(dono) + '</strong>' +
        (cliente && cliente.nome ? ' (' + esc(cliente.nome) + ')' : '') +
        (doc.data().criadoEm ? ', registrado em ' + esc(dataTexto(doc.data().criadoEm)) : '') + '. ' +
        '<button type="button" class="btn small" id="p-liberar">Liberar para outra conta</button></div>'
      $('#p-liberar').addEventListener('click', function () {
        if (!confirm('Liberar o ' + nome + '? Ele poderá ser cadastrado por outra conta. Se ainda estiver na conta ' + dono + ', ela reserva de novo na próxima vez que entrar.')) return
        comTempo(db.collection('exclusivos').doc(id).delete()).then(function () {
          toast(nome + ' liberado.')
          res.innerHTML = '<div class="alert">' + esc(nome) + ' liberado.</div>'
        }).catch(function (err) { res.innerHTML = erroHtml(err) })
      })
    }).catch(function (err) { res.innerHTML = erroHtml(err) })
  }

  // ---------------------------------------------------------------------------
  // Formulário do cliente
  // ---------------------------------------------------------------------------

  function telaForm(c) {
    const novo = !c
    c = c || { status: 'ativo', faturista: { ativo: false, valor: '', incluiPlataforma: true } }
    const fat = c.faturista || { ativo: false, valor: '', incluiPlataforma: true }

    painel.innerHTML =
      '<div class="page-head"><div><h1>' + (novo ? 'Cadastrar cliente' : esc(c.nome || c.id)) + '</h1>' +
      '<p class="sub">' + (novo
        ? 'Use o mesmo e-mail com que o médico vai criar a conta. Quando ele entrar, verá o plano e o valor abaixo.'
        : 'Alterações valem na próxima vez que o cliente abrir o Guias TISS.') + '</p></div></div>' +
      '<form class="card" id="f" novalidate>' +
      '<div class="form-section">Cliente</div><div class="grid">' +
      '<label class="field c6">E-mail do médico <span class="req">*</span><input id="email" type="email" value="' + esc(novo ? '' : c.id) + '"' + (novo ? '' : ' disabled') + '>' +
      (novo ? '' : '<span class="hint">Para trocar o e-mail, cadastre de novo e exclua este.</span>') + '</label>' +
      '<label class="field c6">Nome (médico ou clínica)<input id="nome" maxlength="80" value="' + esc(c.nome) + '"></label>' +
      '</div>' +
      '<div class="form-section">Plano</div>' +
      (c.planoSolicitado ? '<p class="pedido-monte"><strong>Pedido do cliente (Monte seu plano):</strong> ' + esc(Planos.limitesTexto(c.planoSolicitado)) +
        (c.planoSolicitado.pedidoEm ? ' · em ' + esc(dataHoraTexto(c.planoSolicitado.pedidoEm)) : '') +
        '. Para fechar, escolha "Personalizado", ponha o valor e confira os limites.</p>' : '') +
      '<div class="grid">' +
      '<label class="field c6">Plano<select id="plano"><option value="">— sem plano —</option>' +
      Planos.lista.map(function (p) {
        return '<option value="' + p.id + '"' + (c.plano === p.id ? ' selected' : '') + '>' + esc(p.nome + ' — ' + Planos.money(p.mensal) + ' — ' + Planos.limitesTexto(p)) + '</option>'
      }).join('') + '<option value="personalizado"' + (c.plano === 'personalizado' ? ' selected' : '') + '>Personalizado — valor e limites combinados com o cliente</option>' +
      (c.plano === 'sobmedida' ? '<option value="sobmedida" selected>Sob medida — aguardando a sua proposta</option>' : '') +
      '</select><span class="hint">Define os limites de médicos e convênios.</span></label>' +
      '<label class="field c3">Situação<select id="status">' + Planos.STATUS.map(function (s) {
        return '<option value="' + s.value + '"' + ((c.status || 'teste') === s.value ? ' selected' : '') + '>' + esc(s.label) + '</option>'
      }).join('') + '</select></label>' +
      '<div class="grid c12" id="pers-campos" style="margin:0">' +
      '<label class="field c3">Valor por mês (R$) <span class="req">*</span><input id="pers-valor" class="code" inputmode="decimal" placeholder="400,00" value="' + esc(dinheiroCampo(c.personalizadoValor)) + '"></label>' +
      '<label class="field c3">Prestadores<input id="pers-prestadores" class="code" type="number" min="1" step="1" inputmode="numeric" value="' + esc(c.personalizadoPrestadores != null ? c.personalizadoPrestadores : (c.planoSolicitado ? c.planoSolicitado.prestadores : '')) + '"><span class="hint">Vazio = sem limite</span></label>' +
      '<label class="field c3">Médicos<input id="pers-medicos" class="code" type="number" min="1" step="1" inputmode="numeric" value="' + esc(c.personalizadoMedicos != null ? c.personalizadoMedicos : (c.planoSolicitado ? c.planoSolicitado.medicos : '')) + '"><span class="hint">Vazio = sem limite</span></label>' +
      '<label class="field c3">Convênios<input id="pers-convenios" class="code" type="number" min="1" step="1" inputmode="numeric" value="' + esc(c.personalizadoConvenios != null ? c.personalizadoConvenios : (c.planoSolicitado ? c.planoSolicitado.convenios : '')) + '"><span class="hint">Vazio = sem limite</span></label>' +
      '</div>' +
      '<label class="field c3" id="teste-wrap">Período grátis até<input id="testeAte" type="date" value="' + esc(dataCampo(c.testeAte)) + '"><span class="hint">Vazio = ' + DIAS_TESTE + ' dias da criação da conta</span></label>' +
      '</div>' +
      '<div class="form-section">Preferências das guias</div><div class="grid">' +
      '<label class="field c6">Tipo de atendimento padrão (SP/SADT)<select id="padrao-tipo">' +
      [['', 'Padrão do sistema (23 — Exame)'], ['03', '03 — Outras terapias'], ['23', '23 — Exame'], ['04', '04 — Consulta'], ['02', '02 — Pequena cirurgia'],
        ['13', '13 — Pequenos atendimentos'], ['08', '08 — Quimioterapia'], ['09', '09 — Radioterapia'], ['10', '10 — Terapia renal substitutiva (TRS)'], ['01', '01 — Remoção']]
        .map(function (o) { return '<option value="' + o[0] + '"' + ((c.padraoTipoAtendimento || '') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>' }).join('') +
      '</select><span class="hint">Toda guia SP/SADT nova (e as feitas por modelo) já vem com este tipo; dá para trocar na guia.</span></label>' +
      '<label class="check c6" style="align-self:center"><input type="checkbox" id="feriados-rj"' + (feriadosRJMarcado(c) ? ' checked' : '') + '>Pular feriados do RJ nas sessões repetidas (além dos domingos)</label>' +
      '</div>' +
      '<div class="form-section">Serviço ' + esc(Planos.FATURISTA.nome) + '</div>' +
      '<label class="check"><input type="checkbox" id="fat-ativo"' + (fat.ativo ? ' checked' : '') + '>Este cliente contratou o serviço ' + esc(Planos.FATURISTA.nome) + '</label>' +
      '<div class="grid" id="fat-campos" style="margin-top:12px">' +
      '<label class="field c4">Valor combinado por mês (R$) <span class="req">*</span><input id="fat-valor" class="code" inputmode="decimal" placeholder="830,00" value="' + esc(dinheiroCampo(fat.valor)) + '"></label>' +
      '<div class="field c8"><span>Como cobrar</span>' +
      '<label class="check"><input type="radio" name="fat-modo" value="inclui"' + (fat.incluiPlataforma !== false ? ' checked' : '') + '>O valor já inclui a plataforma (cobra só o Faturista)</label>' +
      '<label class="check"><input type="radio" name="fat-modo" value="soma"' + (fat.incluiPlataforma === false ? ' checked' : '') + '>Somar ao valor do plano</label></div>' +
      '<label class="field c4">Médicos liberados<input id="fat-medicos" class="code" type="number" min="1" step="1" inputmode="numeric" value="' + esc(fat.medicos) + '"><span class="hint" id="fat-medicos-hint"></span></label>' +
      '<label class="field c4">Convênios liberados<input id="fat-convenios" class="code" type="number" min="1" step="1" inputmode="numeric" value="' + esc(fat.convenios) + '"><span class="hint" id="fat-convenios-hint"></span></label>' +
      '</div>' +
      '<div class="form-section">Pagamento</div><div class="grid">' +
      '<label class="field c12">Link de assinatura do Mercado Pago (opcional)<input id="link" type="url" placeholder="https://www.mercadopago.com.br/subscriptions/checkout?preapproval_plan_id=…" value="' + esc(c.linkPagamento) + '" list="links-prontos">' +
      '<datalist id="links-prontos">' + Planos.LINKS_FATURISTA.map(function (l) {
        return '<option value="' + esc(l.link) + '">Faturista ' + esc(Planos.money(l.valor)) + '</option>'
      }).join('') + '</datalist>' +
      '<span class="hint">Use para valores combinados (ex.: Faturista). Vazio = o cliente usa o link do plano.</span></label></div>' +
      '<div class="form-section">Observação (só você vê)</div>' +
      '<label class="field"><textarea id="obs" rows="2" maxlength="500">' + esc(c.observacao) + '</textarea></label>' +
      '<div class="admin-previa" id="previa"></div>' +
      '<div id="msg"></div><div class="form-actions"><button class="btn solid" type="submit">Salvar</button>' +
      '<button class="btn" type="button" id="voltar">Voltar</button>' +
      (novo ? '' : '<button class="btn danger" type="button" id="excluir">Excluir cadastro</button>') + '</div></form>'

    // Vazio = null (segue o plano). Inválido = NaN, recusado ao salvar.
    function quantidade(texto) {
      const limpo = String(texto).trim()
      if (!limpo) return null
      return /^[1-9]\d*$/.test(limpo) ? Number(limpo) : NaN
    }

    function ler() {
      const valorTexto = $('#fat-valor').value
      return {
        nome: $('#nome').value.trim(),
        plano: $('#plano').value || null,
        status: $('#status').value,
        testeAte: $('#testeAte').value,
        observacao: $('#obs').value.trim(),
        linkPagamento: $('#link').value.trim(),
        padraoTipoAtendimento: $('#padrao-tipo').value || null,
        feriadosRJ: $('#feriados-rj').checked,
        personalizado: {
          valor: parseDinheiro($('#pers-valor').value),
          medicos: quantidade($('#pers-medicos').value),
          prestadores: quantidade($('#pers-prestadores').value),
          convenios: quantidade($('#pers-convenios').value)
        },
        faturista: {
          ativo: $('#fat-ativo').checked,
          valor: parseDinheiro(valorTexto),
          valorTexto: valorTexto,
          incluiPlataforma: $('input[name="fat-modo"]:checked').value === 'inclui',
          medicos: quantidade($('#fat-medicos').value),
          convenios: quantidade($('#fat-convenios').value)
        }
      }
    }

    function atualizar() {
      const d = ler()
      const pronto = d.faturista.ativo && Planos.LINKS_FATURISTA.find(function (l) { return l.valor === d.faturista.valor })
      if (pronto && !$('#link').value.trim()) $('#link').value = pronto.link
      $('#fat-campos').hidden = !d.faturista.ativo
      $('#teste-wrap').hidden = d.status !== 'teste'
      $('#pers-campos').hidden = d.plano !== 'personalizado'
      const previa = { plano: d.plano, personalizadoValor: Number.isNaN(d.personalizado.valor) ? 0 : d.personalizado.valor, personalizadoMedicos: d.personalizado.medicos, personalizadoConvenios: d.personalizado.convenios, personalizadoPrestadores: d.personalizado.prestadores, planoSolicitado: c.planoSolicitado, faturista: Object.assign({}, d.faturista, { valor: Number.isNaN(d.faturista.valor) ? 0 : d.faturista.valor }) }
      const conta = Planos.cobranca(previa)
      const planoEscolhido = Planos.doCliente(previa)
      const vazio = function (campo, nome) {
        return 'Vazio = ' + (planoEscolhido ? planoEscolhido[campo] + ' (do plano)' : nome + ' sem limite')
      }
      $('#fat-medicos-hint').textContent = vazio('medicos', 'médicos')
      $('#fat-convenios-hint').textContent = vazio('convenios', 'convênios')
      const limitesPrevia = Planos.limites(previa)
      $('#previa').innerHTML = '<span class="label">O cliente vai ver</span>' + (conta.linhas.length
        ? '<table><tbody>' + conta.linhas.map(function (l) { return '<tr><td>' + esc(l.texto) + '</td><td>' + Planos.money(l.valor) + '</td></tr>' }).join('') +
          '</tbody><tfoot><tr><td>Total por mês</td><td>' + Planos.money(conta.total) + '</td></tr></tfoot></table>' +
          (limitesPrevia ? '<p class="muted">Pode cadastrar: ' + esc(Planos.limitesTexto(limitesPrevia)) + '</p>' : '<p class="muted">Pode cadastrar: médicos e convênios sem limite</p>')
        : '<p class="muted">Escolha um plano ou marque o serviço Faturista.</p>')
    }
    $('#f').addEventListener('input', atualizar)
    $('#f').addEventListener('change', atualizar)
    atualizar()

    $('#voltar').addEventListener('click', telaLista)

    $('#f').addEventListener('submit', function (e) {
      e.preventDefault()
      const msg = $('#msg')
      const d = ler()
      const email = novo ? $('#email').value.trim().toLowerCase() : c.id
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return (msg.innerHTML = erroHtml({ message: 'Informe um e-mail válido.' }))
      if (novo && clientes.some(function (x) { return x.id === email })) return (msg.innerHTML = erroHtml({ message: 'Este e-mail já está cadastrado. Use "Editar" na lista.' }))
      if (d.faturista.ativo && (Number.isNaN(d.faturista.valor) || d.faturista.valor <= 0)) return (msg.innerHTML = erroHtml({ message: 'Informe o valor combinado do Faturista.' }))
      if (d.faturista.ativo && !d.faturista.incluiPlataforma && !d.plano) return (msg.innerHTML = erroHtml({ message: 'Para somar o Faturista ao plano, escolha um plano.' }))
      if (d.faturista.ativo && (Number.isNaN(d.faturista.medicos) || Number.isNaN(d.faturista.convenios))) return (msg.innerHTML = erroHtml({ message: 'Médicos e convênios liberados precisam ser números inteiros a partir de 1. Deixe vazio para seguir o plano.' }))
      if (d.linkPagamento && !/^https:\/\/([a-z0-9-]+\.)*(mercadopago\.com\.br|mpago\.la|mpago\.li)\//i.test(d.linkPagamento)) return (msg.innerHTML = erroHtml({ message: 'O link de pagamento precisa ser do Mercado Pago (mercadopago.com.br ou mpago.la).' }))
      if (d.plano === 'personalizado' && (Number.isNaN(d.personalizado.valor) || !(d.personalizado.valor > 0))) return (msg.innerHTML = erroHtml({ message: 'Informe o valor por mês do plano personalizado.' }))
      if (d.plano === 'personalizado' && (Number.isNaN(d.personalizado.medicos) || Number.isNaN(d.personalizado.convenios) || Number.isNaN(d.personalizado.prestadores))) return (msg.innerHTML = erroHtml({ message: 'Prestadores, médicos e convênios do plano personalizado precisam ser números inteiros a partir de 1, ou vazios (sem limite).' }))
      if (!d.plano && !d.faturista.ativo) return (msg.innerHTML = erroHtml({ message: 'Escolha um plano ou marque o serviço Faturista.' }))

      const dados = {
        email: email,
        nome: d.nome,
        plano: d.plano,
        status: d.status,
        testeAte: d.status === 'teste' && d.testeAte ? firebase.firestore.Timestamp.fromDate(new Date(d.testeAte + 'T23:59:59')) : null,
        observacao: d.observacao,
        linkPagamento: d.linkPagamento,
        padraoTipoAtendimento: d.padraoTipoAtendimento,
        feriadosRJ: d.feriadosRJ,
        personalizadoValor: d.plano === 'personalizado' ? Math.round(d.personalizado.valor * 100) / 100 : null,
        personalizadoMedicos: d.plano === 'personalizado' ? d.personalizado.medicos : null,
        personalizadoConvenios: d.plano === 'personalizado' ? d.personalizado.convenios : null,
        personalizadoPrestadores: d.plano === 'personalizado' ? d.personalizado.prestadores : null,
        faturista: d.faturista.ativo
          ? { ativo: true, valor: Math.round(d.faturista.valor * 100) / 100, incluiPlataforma: d.faturista.incluiPlataforma, medicos: d.faturista.medicos, convenios: d.faturista.convenios }
          : { ativo: false },
        atualizadoEm: firebase.firestore.FieldValue.serverTimestamp()
      }
      if (novo) {
        dados.origem = 'remasol'
        dados.criadoEm = firebase.firestore.FieldValue.serverTimestamp()
      }
      const botao = e.target.querySelector('button[type="submit"]')
      botao.disabled = true
      comTempo(docCliente(db, email).set(dados, { merge: true }))
        .then(function () { toast('Cliente salvo.'); return carregar() })
        .catch(function (err) { botao.disabled = false; msg.innerHTML = erroHtml(err) })
    })

    if (!novo) {
      $('#excluir').addEventListener('click', function () {
        if (!confirm('Excluir o cadastro de ' + (c.nome || c.id) + '? A conta de login do médico continua existindo; na próxima entrada ele volta ao período grátis.')) return
        docCliente(db, c.id).delete()
          .then(function () { toast('Cadastro excluído.'); return carregar() })
          .catch(function (err) { $('#msg').innerHTML = erroHtml(err) })
      })
    }
  }

  // ---------------------------------------------------------------------------
  // Início
  // ---------------------------------------------------------------------------

  if (!loginAtivo()) {
    painel.innerHTML = '<div class="alert warn">O login do Guias TISS ainda não está configurado (js/firebase-config.js).</div>'
    return
  }

  obterDb().then(function (banco) {
    db = banco
    auth = firebase.auth()
    auth.onAuthStateChanged(function (user) {
      if (!user) return telaLogin()
      contaEl.innerHTML = '<span class="mono">' + esc(user.email) + '</span> <button class="link-btn" id="sair-topo">Sair</button>'
      $('#sair-topo').addEventListener('click', function () { auth.signOut() })
      if (!ehAdmin(user)) return semPermissao(user)
      carregar()
    })
  }).catch(function (err) { painel.innerHTML = erroHtml(err) })
})()
