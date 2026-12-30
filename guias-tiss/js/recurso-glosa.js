// Lê o demonstrativo de análise de conta (XML TISS que o convênio devolve: DEMONSTRATIVO_ANALISE_CONTA)
// e devolve, por protocolo, as guias com o valor glosado e os códigos de glosa de cada item.
'use strict'

window.Demonstrativo = (function () {
  function filhos(el, nome) {
    return el ? Array.prototype.filter.call(el.children, function (c) { return c.localName === nome }) : []
  }
  function filho(el, nome) { return filhos(el, nome)[0] || null }
  function texto(el, nome) {
    const f = el && el.getElementsByTagNameNS('*', nome)[0]
    return f ? f.textContent.trim() : ''
  }
  function textoFilho(el, nome) {
    const f = filho(el, nome)
    return f ? f.textContent.trim() : ''
  }
  function num(v) {
    const n = Number(String(v || '').replace(',', '.'))
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
  }
  function unicos(lista) {
    return lista.filter(function (x, i) { return x && lista.indexOf(x) === i })
  }

  function lerGuia(rg) {
    const motivos = filhos(rg, 'motivoGlosaGuia')
    const itens = filhos(rg, 'detalhesGuia').map(function (d) {
      const proc = filho(d, 'procedimento')
      const glosas = filhos(d, 'relacaoGlosa')
      const informado = num(textoFilho(d, 'valorInformado'))
      const liberado = num(textoFilho(d, 'valorLiberado'))
      // O mesmo valor costuma vir repetido em cada código de glosa; o glosado do item é informado − liberado.
      let glosado = Math.round((informado - liberado) * 100) / 100
      if (!(glosado > 0)) glosado = glosas.reduce(function (m, x) { return Math.max(m, num(textoFilho(x, 'valorGlosa'))) }, 0)
      return {
        seq: Number(textoFilho(d, 'sequencialItem')) || 1,
        tabela: textoFilho(proc, 'codigoTabela'),
        codigo: textoFilho(proc, 'codigoProcedimento'),
        descricao: textoFilho(proc, 'descricaoProcedimento'),
        data: textoFilho(d, 'dataRealizacao'),
        informado: informado, liberado: liberado, glosado: glosado,
        codigos: unicos(glosas.map(function (x) { return textoFilho(x, 'tipoGlosa') }))
      }
    })
    const codigos = unicos(motivos.map(function (m) { return textoFilho(m, 'codigoGlosa') })
      .concat([].concat.apply([], itens.map(function (i) { return i.codigos }))))
    const somaItens = Math.round(itens.reduce(function (s, i) { return s + i.glosado }, 0) * 100) / 100
    const glosado = num(textoFilho(rg, 'valorGlosaGuia')) || somaItens
    return {
      numero: textoFilho(rg, 'numeroGuiaPrestador'),
      numeroOperadora: textoFilho(rg, 'numeroGuiaOperadora'),
      carteira: textoFilho(rg, 'numeroCarteira'),
      codigos: codigos,
      descricao: motivos[0] ? textoFilho(motivos[0], 'descricaoGlosa') : '',
      valorInformado: num(textoFilho(rg, 'valorInformadoGuia')),
      valorLiberado: num(textoFilho(rg, 'valorLiberadoGuia')),
      valorGlosado: glosado,
      itens: itens
    }
  }

  return {
    // texto do XML → { operadora, registroANS, protocolos: [{ numeroLote, protocolo, dataProtocolo, guias, valor* }] }
    ler: function (xml) {
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      if (doc.getElementsByTagName('parsererror').length) throw new Error('O arquivo não é um XML válido.')
      const tipo = texto(doc, 'tipoTransacao')
      const dem = doc.getElementsByTagNameNS('*', 'demonstrativoAnaliseConta')[0]
      if (!dem) {
        throw new Error(tipo === 'ENVIO_LOTE_GUIAS'
          ? 'Este arquivo é um lote de guias, não um demonstrativo. Escolha o demonstrativo de análise de conta que o convênio devolveu.'
          : 'Não encontrei o demonstrativo de análise de conta neste arquivo (' + (tipo || 'tipo desconhecido') + ').')
      }
      const protocolos = Array.prototype.map.call(dem.getElementsByTagNameNS('*', 'dadosProtocolo'), function (p) {
        return {
          numeroLote: textoFilho(p, 'numeroLotePrestador'),
          protocolo: textoFilho(p, 'numeroProtocolo'),
          dataProtocolo: textoFilho(p, 'dataProtocolo'),
          guias: filhos(p, 'relacaoGuias').map(lerGuia),
          valorInformado: num(textoFilho(p, 'valorInformadoProtocolo')),
          valorLiberado: num(textoFilho(p, 'valorLiberadoProtocolo')),
          valorGlosado: num(textoFilho(p, 'valorGlosaProtocolo'))
        }
      })
      if (!protocolos.length) throw new Error('O demonstrativo não tem nenhum protocolo.')
      return { operadora: texto(dem, 'nomeOperadora'), registroANS: texto(dem, 'registroANS'), protocolos: protocolos }
    }
  }
})()
