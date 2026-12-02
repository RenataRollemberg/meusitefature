// Atualização automática: de tempos em tempos confere se saiu versão nova do Guias TISS (js/versao.js).
// Se saiu, recarrega a página sozinho, quando ninguém estiver no meio de um formulário e tudo já
// estiver salvo na nuvem. Assim nenhum computador fica usando versão antiga.
'use strict'

;(function () {
  const INTERVALO = 5 * 60 * 1000
  const atual = typeof VERSAO_APP !== 'undefined' ? VERSAO_APP : ''
  let novaVersao = ''
  let faixa = null

  function lerVersaoPublicada() {
    return fetch('js/versao.js?x=' + Date.now(), { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('sem versão')
      return r.text()
    }).then(function (texto) {
      const m = texto.match(/VERSAO_APP\s*=\s*'([^']+)'/)
      return m ? m[1] : ''
    })
  }

  // Formulário aberto (nova guia, edição, cadastro…): a rota tem "/" (ex.: #guia/nova, #convenio/3).
  function noMeioDeFormulario() {
    const rota = decodeURIComponent(location.hash.replace(/^#\/?/, ''))
    return /\//.test(rota) || !!document.querySelector('.acesso-bloqueio')
  }

  function mostrarFaixa(texto) {
    if (!faixa) {
      faixa = document.createElement('div')
      faixa.className = 'faixa-atualizacao'
      faixa.setAttribute('role', 'status')
      document.body.appendChild(faixa)
    }
    faixa.textContent = texto
  }

  function recarregar() {
    // Evita repetir sem parar se o servidor ainda estiver entregando a versão antiga.
    try {
      const chave = 'guias-tiss:atualizou-para'
      const antes = JSON.parse(sessionStorage.getItem(chave) || '{}')
      if (antes.v === novaVersao && Date.now() - antes.em < 30 * 60 * 1000) return
      sessionStorage.setItem(chave, JSON.stringify({ v: novaVersao, em: Date.now() }))
    } catch (e) { /* segue */ }
    mostrarFaixa('Nova versão do Guias TISS — atualizando…')
    const pronto = window.Nuvem ? window.Nuvem.enviarAgora() : Promise.resolve()
    Promise.resolve(pronto).then(function () {
      // Endereço com ?v= novo: o navegador busca a página de novo em vez de usar a guardada.
      const url = location.pathname + '?v=' + encodeURIComponent(novaVersao) + location.hash
      location.replace(url)
    })
  }

  function tentarAtualizar() {
    if (!novaVersao) return
    if (noMeioDeFormulario() || (window.Nuvem && window.Nuvem.pendente())) {
      mostrarFaixa('Há uma nova versão do Guias TISS. Ela será aplicada quando você terminar o que está fazendo.')
      return
    }
    recarregar()
  }

  function conferir() {
    if (document.visibilityState === 'hidden' && novaVersao) return
    lerVersaoPublicada().then(function (v) {
      if (v && atual && v !== atual) { novaVersao = v; tentarAtualizar() }
    }).catch(function () { /* sem internet: confere na próxima */ })
  }

  setInterval(conferir, INTERVALO)
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') conferir() })
  // Ao sair de um formulário, aplica a atualização que estava esperando.
  window.addEventListener('hashchange', function () { if (novaVersao) setTimeout(tentarAtualizar, 500) })
  setTimeout(conferir, 60 * 1000)
})()
