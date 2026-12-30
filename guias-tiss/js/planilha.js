// Exportar para Excel: monta uma planilha .xlsx de conferência (o "espelho") das guias de um lote ou
// da lista de guias. Feito aqui mesmo, sem biblioteca de fora: um .xlsx é só um .zip com alguns
// arquivos XML dentro. Assim dá para ter cabeçalho em negrito, filtro já ligado, primeira linha
// fixa, carteirinha como texto (sem perder o zero da frente) e datas/valores que o Excel entende.
'use strict'

// ---------------------------------------------------------------------------
// Gerador de .xlsx
// ---------------------------------------------------------------------------

const Xlsx = (function () {
  // Estilos (posição em <cellXfs> no styles.xml).
  const S = { texto: 0, cabecalho: 1, data: 2, dinheiro: 3, inteiro: 4, totalTexto: 5, totalDinheiro: 6, totalInteiro: 7, titulo: 8 }

  function xml(value) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  // Coluna 0 → A, 26 → AA.
  function letra(n) {
    let s = ''
    n += 1
    while (n > 0) {
      const r = (n - 1) % 26
      s = String.fromCharCode(65 + r) + s
      n = Math.floor((n - 1) / 26)
    }
    return s
  }

  // 'AAAA-MM-DD' → número de série de data do Excel (dias desde 30/12/1899).
  function serialData(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '')
    if (!m) return null
    return (Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 86400000
  }

  function celulaTexto(ref, valor, estilo) {
    if (valor === '' || valor == null) return estilo ? '<c r="' + ref + '" s="' + estilo + '"/>' : ''
    return '<c r="' + ref + '" s="' + (estilo || 0) + '" t="inlineStr"><is><t xml:space="preserve">' + xml(valor) + '</t></is></c>'
  }

  function celulaNumero(ref, valor, estilo) {
    if (valor === '' || valor == null || !isFinite(valor)) return '<c r="' + ref + '" s="' + estilo + '"/>'
    return '<c r="' + ref + '" s="' + estilo + '"><v>' + Number(valor) + '</v></c>'
  }

  const ESTILO_TIPO = { text: S.texto, money: S.dinheiro, date: S.data, int: S.inteiro }

  // planilha = { nome, colunas: [{ titulo, largura, tipo: 'text'|'money'|'date'|'int', somar }], linhas: [[...]] }
  // ou, para uma aba de resumo, { nome, pares: [[rótulo, valor, tipo]] }.
  function folha(p) {
    if (p.pares) return folhaPares(p)
    const n = p.linhas.length
    const ultimaCol = letra(p.colunas.length - 1)
    const cols = '<cols>' + p.colunas.map(function (c, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.largura || 14) + '" customWidth="1"/>'
    }).join('') + '</cols>'

    let linhas = '<row r="1">' + p.colunas.map(function (c, i) {
      return celulaTexto(letra(i) + '1', c.titulo, S.cabecalho)
    }).join('') + '</row>'

    p.linhas.forEach(function (linha, li) {
      const r = li + 2
      linhas += '<row r="' + r + '">' + p.colunas.map(function (c, i) {
        const ref = letra(i) + r
        const v = linha[i]
        if (c.tipo === 'date') {
          const serial = serialData(v)
          return serial == null ? celulaTexto(ref, v, S.texto) : celulaNumero(ref, serial, S.data)
        }
        if (c.tipo === 'money' || c.tipo === 'int') return celulaNumero(ref, v, ESTILO_TIPO[c.tipo])
        return celulaTexto(ref, v, S.texto)
      }).join('') + '</row>'
    })

    // Linha de total: SUBTOTAL(109, …) soma só as linhas que o filtro deixou à mostra.
    const temTotal = n > 0 && p.colunas.some(function (c) { return c.somar })
    if (temTotal) {
      const r = n + 3
      linhas += '<row r="' + r + '">' + p.colunas.map(function (c, i) {
        const ref = letra(i) + r
        if (i === 0) return celulaTexto(ref, 'TOTAL (linhas visíveis no filtro)', S.totalTexto)
        if (!c.somar) return '<c r="' + ref + '" s="' + S.totalTexto + '"/>'
        const total = p.linhas.reduce(function (s, l) { return s + (Number(l[i]) || 0) }, 0)
        const estilo = c.tipo === 'int' ? S.totalInteiro : S.totalDinheiro
        return '<c r="' + ref + '" s="' + estilo + '"><f>SUBTOTAL(109,' + letra(i) + '2:' + letra(i) + (n + 1) + ')</f><v>' +
          Math.round(total * 100) / 100 + '</v></c>'
      }).join('') + '</row>'
    }

    const ultimaLinha = Math.max(n + 1, 1)
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<dimension ref="A1:' + ultimaCol + (temTotal ? n + 3 : ultimaLinha) + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"' + (p.primeira ? ' tabSelected="1"' : '') + '>' +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' + cols +
      '<sheetData>' + linhas + '</sheetData>' +
      (n > 0 ? '<autoFilter ref="A1:' + ultimaCol + ultimaLinha + '"/>' : '') +
      '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
      '<pageSetup orientation="landscape" paperSize="9" fitToHeight="0"/>' +
      '</worksheet>'
  }

  function folhaPares(p) {
    let linhas = '<row r="1">' + celulaTexto('A1', p.titulo || p.nome, S.titulo) + '</row>'
    p.pares.forEach(function (par, i) {
      const r = i + 3
      const tipo = par[2] || 'text'
      const ref = 'B' + r
      let valor
      if (tipo === 'money' || tipo === 'int') valor = celulaNumero(ref, par[1], ESTILO_TIPO[tipo])
      else if (tipo === 'date') valor = serialData(par[1]) == null ? celulaTexto(ref, par[1]) : celulaNumero(ref, serialData(par[1]), S.data)
      else valor = celulaTexto(ref, par[1], S.texto)
      linhas += '<row r="' + r + '">' + celulaTexto('A' + r, par[0], S.totalTexto) + valor + '</row>'
    })
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetViews><sheetView workbookViewId="0"' + (p.primeira ? ' tabSelected="1"' : '') + '/></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      '<cols><col min="1" max="1" width="26" customWidth="1"/><col min="2" max="2" width="60" customWidth="1"/></cols>' +
      '<sheetData>' + linhas + '</sheetData>' +
      '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
      '</worksheet>'
  }

  const ESTILOS = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="3">' +
    '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
    '</fonts>' +
    '<fills count="4">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE6F2F1"/><bgColor indexed="64"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left/><right/><top style="thin"><color auto="1"/></top><bottom/><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="9">' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="49" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="4" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="1" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="49" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'

  // Nome de aba: até 31 caracteres, sem : \ / ? * [ ]
  function nomeAba(nome) {
    return String(nome).replace(/[:\\/?*[\]]/g, ' ').slice(0, 31)
  }

  function montarArquivos(planilhas) {
    const abas = planilhas.map(function (p, i) { return Object.assign({}, p, { nome: nomeAba(p.nome), primeira: i === 0 }) })
    const arquivos = []
    arquivos.push(['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      abas.map(function (a, i) {
        return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
      }).join('') +
      '</Types>'])
    arquivos.push(['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>'])
    // O filtro de cada aba precisa do nome oculto _FilterDatabase para o Excel não reclamar.
    const nomes = abas.map(function (a, i) {
      if (a.pares || !a.linhas.length) return ''
      return '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + xml(a.nome.replace(/'/g, "''")) + '\'!$A$1:$' +
        letra(a.colunas.length - 1) + '$' + (a.linhas.length + 1) + '</definedName>'
    }).join('')
    arquivos.push(['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView activeTab="0"/></bookViews><sheets>' +
      abas.map(function (a, i) { return '<sheet name="' + xml(a.nome) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>' }).join('') +
      '</sheets>' + (nomes ? '<definedNames>' + nomes + '</definedNames>' : '') +
      '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'])
    arquivos.push(['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      abas.map(function (a, i) {
        return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'
      }).join('') +
      '<Relationship Id="rId' + (abas.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>'])
    arquivos.push(['xl/styles.xml', ESTILOS])
    abas.forEach(function (a, i) { arquivos.push(['xl/worksheets/sheet' + (i + 1) + '.xml', folha(a)]) })
    return arquivos
  }

  // --- .zip sem compressão (método "store"), que é o que o .xlsx precisa ---

  let tabelaCrc = null
  function crc32(bytes) {
    if (!tabelaCrc) {
      tabelaCrc = new Uint32Array(256)
      for (let n = 0; n < 256; n++) {
        let c = n
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
        tabelaCrc[n] = c >>> 0
      }
    }
    let crc = 0xFFFFFFFF
    for (let i = 0; i < bytes.length; i++) crc = tabelaCrc[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8)
    return (crc ^ 0xFFFFFFFF) >>> 0
  }

  function zip(arquivos, tipo) {
    const enc = new TextEncoder()
    const agora = new Date()
    const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1)
    const dia = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate()
    const partes = []
    const central = []
    let pos = 0
    arquivos.forEach(function (a) {
      const nome = enc.encode(a[0])
      const dados = enc.encode(a[1])
      const crc = crc32(dados)
      const loc = new DataView(new ArrayBuffer(30))
      loc.setUint32(0, 0x04034b50, true)
      loc.setUint16(4, 20, true)
      loc.setUint16(6, 0x0800, true) // nomes em UTF-8
      loc.setUint16(8, 0, true)
      loc.setUint16(10, hora, true)
      loc.setUint16(12, dia, true)
      loc.setUint32(14, crc, true)
      loc.setUint32(18, dados.length, true)
      loc.setUint32(22, dados.length, true)
      loc.setUint16(26, nome.length, true)
      loc.setUint16(28, 0, true)
      partes.push(new Uint8Array(loc.buffer), nome, dados)

      const cen = new DataView(new ArrayBuffer(46))
      cen.setUint32(0, 0x02014b50, true)
      cen.setUint16(4, 20, true)
      cen.setUint16(6, 20, true)
      cen.setUint16(8, 0x0800, true)
      cen.setUint16(10, 0, true)
      cen.setUint16(12, hora, true)
      cen.setUint16(14, dia, true)
      cen.setUint32(16, crc, true)
      cen.setUint32(20, dados.length, true)
      cen.setUint32(24, dados.length, true)
      cen.setUint16(28, nome.length, true)
      cen.setUint32(42, pos, true)
      central.push(new Uint8Array(cen.buffer), nome)
      pos += 30 + nome.length + dados.length
    })
    const tamCentral = central.reduce(function (s, p) { return s + p.length }, 0)
    const fim = new DataView(new ArrayBuffer(22))
    fim.setUint32(0, 0x06054b50, true)
    fim.setUint16(8, arquivos.length, true)
    fim.setUint16(10, arquivos.length, true)
    fim.setUint32(12, tamCentral, true)
    fim.setUint32(16, pos, true)
    return new Blob(partes.concat(central, [new Uint8Array(fim.buffer)]),
      { type: tipo || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  }

  return {
    // Devolve um Blob .xlsx com as abas pedidas.
    gerar: function (planilhas) { return zip(montarArquivos(planilhas)) },
    // .zip simples: [[nome, texto], ...] (usado no recurso de glosa, que os portais pedem compactado).
    zip: function (arquivos) { return zip(arquivos, 'application/zip') },
    _arquivos: montarArquivos
  }
})()

// ---------------------------------------------------------------------------
// Espelho das guias (o conteúdo da planilha)
// ---------------------------------------------------------------------------

const Espelho = (function () {
  function tipoGuia(g) {
    return g.guideType === 'sadt' ? 'SP/SADT' : g.guideType === 'honorarios' ? 'Honorários' : 'Consulta'
  }

  // Mostra código e nome juntos: "1 — Primeira consulta". Se o nome já começa com o código, fica como está.
  function codigoNome(lista, valor) {
    if (valor === '' || valor == null) return ''
    const nome = TISS.label(lista, valor)
    if (nome === valor || String(nome).indexOf(valor + ' ') === 0) return nome
    return valor + ' — ' + nome
  }

  function nomeMedico(g) {
    const d = Repo.doctorOf(g)
    return d ? d.professionalName || '' : ''
  }

  function dataGuia(g) {
    if (g.guideType === 'honorarios' && g.hon) return g.hon.startDate || g.serviceDate
    return g.serviceDate
  }

  function senha(g) {
    if (g.guideType === 'sadt' && g.sadt) return g.sadt.password || ''
    if (g.guideType === 'honorarios' && g.hon) return g.hon.password || ''
    return ''
  }

  // Uma linha por item (procedimento ou despesa) de cada guia.
  function itens(g) {
    if (g.guideType === 'sadt' && g.sadt) {
      const procs = g.sadt.procedures.map(function (p) {
        return { tipo: 'Procedimento', data: p.date || g.serviceDate, tabela: p.tableCode, codigo: p.code, descricao: p.description,
          qtd: p.quantity, unit: p.unitValue, fator: p.factor, total: Calc.sadtItemTotal(p) }
      })
      const desp = (g.sadt.expenses || []).map(function (e) {
        return { tipo: TISS.label(TISS.EXPENSE_TYPES, e.type), data: e.date || g.serviceDate, tabela: e.tableCode, codigo: e.code,
          descricao: e.description, qtd: e.quantity, unit: e.unitValue, fator: e.factor, total: Calc.expenseTotal(e) }
      })
      return procs.concat(desp)
    }
    if (g.guideType === 'honorarios' && g.hon) {
      return g.hon.procedures.map(function (p) {
        return { tipo: 'Procedimento', data: p.date || g.hon.startDate, tabela: p.tableCode, codigo: p.code, descricao: p.description,
          qtd: p.quantity, unit: p.unitValue, fator: p.factor, total: Calc.sadtItemTotal(p) }
      })
    }
    const proc = g.procedure || {}
    const tuss = proc.code && typeof Tuss !== 'undefined' ? Tuss.find(proc.code) : null
    return [{ tipo: 'Procedimento', data: g.serviceDate, tabela: proc.tableCode, codigo: proc.code,
      descricao: proc.description || (tuss ? tuss.name : ''), qtd: 1, unit: proc.value, fator: 1, total: Calc.round2(proc.value) }]
  }

  // comLote: inclui as colunas Convênio e Lote (para a lista de guias, que pode misturar convênios).
  function planilhas(guias, opcoes) {
    const comLote = !!(opcoes && opcoes.comLote)
    const colGuias = [
      { titulo: 'Nº guia prestador', largura: 16 },
      { titulo: 'Nº guia operadora', largura: 16 },
      { titulo: 'Tipo de guia', largura: 12 },
      { titulo: 'Data', largura: 11, tipo: 'date' },
      { titulo: 'Beneficiário', largura: 34 },
      { titulo: 'Carteirinha', largura: 22 },
      { titulo: 'RN', largura: 5 },
      { titulo: 'Médico', largura: 30 }
    ]
    if (comLote) colGuias.push({ titulo: 'Convênio', largura: 22 }, { titulo: 'Lote', largura: 10 })
    colGuias.push(
      { titulo: 'Tipo de atendimento', largura: 22 },
      { titulo: 'Tipo de consulta', largura: 22 },
      { titulo: 'Caráter', largura: 18 },
      { titulo: 'Regime', largura: 18 },
      { titulo: 'Indicação de acidente', largura: 20 },
      { titulo: 'Senha', largura: 14 },
      { titulo: 'Qtd. itens', largura: 9, tipo: 'int', somar: true },
      { titulo: 'Valor da guia', largura: 14, tipo: 'money', somar: true }
    )

    const linhasGuias = []
    const linhasItens = []
    guias.forEach(function (g) {
      const p = Repo.patient(g.patientId)
      const lista = itens(g)
      const sadt = g.guideType === 'sadt' ? g.sadt : null
      const linha = [
        g.providerGuideNumber, g.operatorGuideNumber || '', tipoGuia(g), dataGuia(g), p ? p.name : '', g.cardNumber,
        g.newborn ? 'Sim' : 'Não', nomeMedico(g)
      ]
      if (comLote) {
        const op = Repo.operator(g.operatorId)
        const lote = g.loteId ? Repo.lote(g.loteId) : null
        linha.push(op ? op.name : '', lote ? String(lote.number) : 'Pendente')
      }
      const temConsulta = g.guideType === 'consulta' || (sadt && sadt.serviceType === '04')
      linha.push(
        sadt ? codigoNome(TISS.SADT_SERVICE_TYPES, sadt.serviceType) : '',
        temConsulta ? codigoNome(TISS.CONSULTATION_TYPES, g.consultationType) : '',
        sadt ? codigoNome(TISS.SADT_CHARACTERS, sadt.character) : '',
        g.guideType === 'honorarios' ? '' : codigoNome(TISS.SERVICE_REGIMES, g.serviceRegime),
        g.guideType === 'honorarios' ? '' : codigoNome(TISS.ACCIDENT_INDICATIONS, g.accidentIndication),
        senha(g), lista.length, Calc.guideTotal(g)
      )
      linhasGuias.push(linha)

      lista.forEach(function (it, i) {
        linhasItens.push([
          g.providerGuideNumber, tipoGuia(g), p ? p.name : '', g.cardNumber, i + 1, it.tipo, it.data,
          it.tabela || '', it.codigo || '', it.descricao || '', it.qtd, it.unit, it.fator, it.total
        ])
      })
    })

    const colItens = [
      { titulo: 'Nº guia prestador', largura: 16 },
      { titulo: 'Tipo de guia', largura: 12 },
      { titulo: 'Beneficiário', largura: 34 },
      { titulo: 'Carteirinha', largura: 22 },
      { titulo: 'Item', largura: 6, tipo: 'int' },
      { titulo: 'Tipo do item', largura: 18 },
      { titulo: 'Data de execução', largura: 12, tipo: 'date' },
      { titulo: 'Tabela', largura: 8 },
      { titulo: 'Código', largura: 12 },
      { titulo: 'Descrição', largura: 48 },
      { titulo: 'Quantidade', largura: 11, tipo: 'money' },
      { titulo: 'Valor unitário', largura: 14, tipo: 'money' },
      { titulo: 'Redução/ acréscimo', largura: 11, tipo: 'money' },
      { titulo: 'Valor total', largura: 14, tipo: 'money', somar: true }
    ]

    const abas = []
    if (opcoes && opcoes.resumo) abas.push({ nome: 'Resumo', titulo: opcoes.resumo.titulo, pares: opcoes.resumo.pares })
    abas.push({ nome: 'Guias', colunas: colGuias, linhas: linhasGuias })
    abas.push({ nome: 'Procedimentos', colunas: colItens, linhas: linhasItens })
    return abas
  }

  function baixar(blob, nomeArquivo) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nomeArquivo
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(function () { URL.revokeObjectURL(url) }, 1000)
  }

  function limparNome(texto) {
    return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  }

  // createdAt fica gravado em UTC ('AAAA-MM-DD HH:MM:SS'); mostra no horário de quem baixou.
  function dataHoraLocal(utc) {
    const d = new Date(String(utc).replace(' ', 'T') + 'Z')
    if (Number.isNaN(d.getTime())) return String(utc || '')
    return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  }

  function hoje() {
    const d = new Date()
    const z = function (n) { return String(n).padStart(2, '0') }
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate())
  }

  return {
    planilhas: planilhas,

    // Espelho de um lote: abas Resumo, Guias e Procedimentos.
    lote: function (lote) {
      const op = Repo.operator(lote.operatorId)
      const guias = Repo.loteGuides(lote.id)
      const sum = Repo.loteSummary(lote)
      const r = Repo.loteXml(lote) || { hash: lote.hash || '', fileName: '', xml: '' }
      const resumo = {
        titulo: 'Espelho do lote ' + lote.number + (op ? ' — ' + op.name : ''),
        pares: [
          ['Lote', String(lote.number)],
          ['Convênio', op ? op.name : ''],
          ['Registro ANS', op ? op.ansRegistry : ''],
          ['Versão TISS', op ? op.tissVersion : ''],
          ['Gerado em', dataHoraLocal(lote.createdAt)],
          ['Situação', lote.status === 'enviado' ? 'Enviado' : 'Gerado'],
          ['Arquivo XML', r.fileName],
          ['Hash do XML', r.hash],
          ['Quantidade de guias', sum.guideCount, 'int'],
          ['Valor total do lote', sum.totalValue, 'money'],
          ['', ''],
          ['Como conferir', 'Nas abas Guias e Procedimentos, use as setinhas do cabeçalho para filtrar. A linha TOTAL soma só o que está à mostra.']
        ]
      }
      const blob = Xlsx.gerar(planilhas(guias, { resumo: resumo }))
      baixar(blob, 'Espelho-lote-' + lote.number + (op ? '-' + limparNome(op.name) : '') + '.xlsx')
    },

    // Espelho da lista de guias que está na tela (com os filtros aplicados).
    guias: function (guias) {
      const blob = Xlsx.gerar(planilhas(guias, { comLote: true }))
      baixar(blob, 'Espelho-guias-' + hoje() + '.xlsx')
    }
  }
})()
