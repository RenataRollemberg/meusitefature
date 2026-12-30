// Importa um lote TISS (ENVIO_LOTE_GUIAS) a partir do arquivo XML — guias de consulta, SP/SADT e
// honorários —, recriando convenio, contratado, medico, beneficiarios e guias na conta. As guias entram
// como PENDENTES (fora de lote), ou dentro de um lote já enviado (opção comoLoteEnviado, para recorrer
// de glosa). O XML nao guarda o nome do paciente: ele entra como "Paciente <carteira>".
'use strict'

window.ImportarXml = (function () {
  const NS = 'http://www.ans.gov.br/padroes/tiss/schemas'

  // Primeiro valor de uma tag dentro de um no (busca nos descendentes).
  function um(no, tag) {
    const e = no.getElementsByTagNameNS(NS, tag)
    return e.length ? (e[0].textContent || '').trim() : ''
  }
  function digits(v) { return String(v || '').replace(/\D/g, '') }

  function acharOuCriarOperadora(ans, versao) {
    const reg = digits(ans)
    let op = Db.state.operators.find(function (o) { return digits(o.ansRegistry) === reg })
    if (op) return op
    op = {
      id: Db.nextId('operator'), uid: Db.uid(), createdAt: Fmt.nowUtc(),
      name: 'Convênio ' + reg, ansRegistry: reg, tissVersion: versao || '4.01.00',
      providerCode: '', contractorIdType: 'codigo', lastLoteNumber: 0,
      allowDuplicateGuideNumbers: false, sequentialGuideNumbers: false, prices: []
    }
    Db.state.operators.push(op)
    return op
  }

  function acharOuCriarMedico(prof) {
    const num = digits(prof.numero)
    let d = num && Db.state.doctors.find(function (x) { return digits(x.councilNumber) === num })
    if (d) return d
    d = {
      id: Db.nextId('doctor'), uid: Db.uid(),
      professionalName: prof.nome || 'Médico',
      contractorCpf: '', councilCode: prof.conselho || '06',
      councilNumber: prof.numero || '', councilUf: prof.uf || '', cbos: prof.cbos || ''
    }
    Db.state.doctors.push(d)
    return d
  }

  function acharOuCriarContratado(ident, cnes, medico) {
    const cnpjD = digits(ident.cnpj)
    const cpfD = digits(ident.cpf)
    let c = Db.state.contractors.find(function (x) {
      if (x.doctorIds.indexOf(medico.id) < 0) return false
      if (ident.idType === 'cnpj') return x.type === 'cnpj' && digits(x.cnpj) === cnpjD
      if (ident.idType === 'cpf') return x.type === 'cpf' && digits(medico.contractorCpf) === cpfD
      return true // 'codigo': reutiliza o contratado que ja tem esse medico
    })
    if (!c) {
      c = {
        id: Db.nextId('contractor'), uid: Db.uid(),
        type: ident.idType === 'cnpj' ? 'cnpj' : (ident.idType === 'cpf' ? 'cpf' : 'cnpj'),
        name: ident.idType === 'cnpj' ? '' : (medico.professionalName || ''),
        cnpj: ident.idType === 'cnpj' ? (ident.cnpj || '') : '',
        cnes: cnes || '', doctorIds: [medico.id], byOperator: {}
      }
      Db.state.contractors.push(c)
    } else {
      if (c.doctorIds.indexOf(medico.id) < 0) c.doctorIds.push(medico.id)
      if (cnes && !digits(c.cnes)) c.cnes = cnes
    }
    if (ident.idType === 'cpf' && cpfD) medico.contractorCpf = ident.cpf
    return c
  }

  function ligar(contratado, operadora, ident) {
    if (!contratado.byOperator[operadora.id]) {
      contratado.byOperator[operadora.id] = {
        idType: ident.idType,
        code: ident.idType === 'codigo' ? (ident.code || '') : '',
        prices: []
      }
    }
  }

  function acharOuCriarPaciente(carteira, operadora) {
    let p = Db.state.patients.find(function (x) {
      return x.insuranceCardNumber === carteira && x.insuranceOperatorId === operadora.id
    })
    if (p) return p
    p = {
      id: Db.nextId('patient'), uid: Db.uid(), createdAt: Fmt.nowUtc(),
      name: 'Paciente ' + carteira, cpf: '', birthDate: '', phone: '',
      insuranceOperatorId: operadora.id, insuranceCardNumber: carteira,
      notes: 'Importado de XML — confira o nome.'
    }
    Db.state.patients.push(p)
    return p
  }

  // ---- leitura por filhos diretos (as mesmas tags aparecem em lugares diferentes da guia)
  function filhos(no, tag) {
    return no ? Array.prototype.filter.call(no.children, function (c) { return c.localName === tag }) : []
  }
  function f(no, tag) { return filhos(no, tag)[0] || null }
  function t(no, tag) { const e = f(no, tag); return e ? (e.textContent || '').trim() : '' }
  function caminho(no) {
    for (let i = 1; i < arguments.length && no; i++) no = f(no, arguments[i])
    return no
  }
  function n(v, padrao) { const x = Number(String(v || '').replace(',', '.')); return Number.isFinite(x) && v !== '' ? x : (padrao === undefined ? 0 : padrao) }
  function hora(v) { return v ? String(v).slice(0, 5) : '' }

  // codigoPrestadorNaOperadora | cpfContratado | cnpjContratado → identificação do contratado
  function identDe(no) {
    if (!no) return { idType: 'codigo', code: '' }
    const cpf = t(no, 'cpfContratado'), cnpj = t(no, 'cnpjContratado')
    if (cpf) return { idType: 'cpf', cpf: cpf }
    if (cnpj) return { idType: 'cnpj', cnpj: cnpj }
    return { idType: 'codigo', code: t(no, 'codigoPrestadorNaOperadora') || t(no, 'codigoNaOperadora') || t(no, 'codigonaOperadora') }
  }

  function descricaoTuss(codigo, veio) {
    if (veio) return veio
    const tuss = (typeof Tuss !== 'undefined' && Tuss.find) ? Tuss.find(codigo) : null
    return tuss ? tuss.name : ''
  }

  function itemDe(pe, dataPadrao) {
    const proc = f(pe, 'procedimento')
    const codigo = t(proc, 'codigoProcedimento')
    const total = n(t(pe, 'valorTotal'))
    let unit = n(t(pe, 'valorUnitario'))
    const qtd = Math.max(1, Math.round(n(t(pe, 'quantidadeExecutada'), 1)))
    const fator = n(t(pe, 'reducaoAcrescimo'), 1)
    if (!unit && total) unit = Math.round(total / qtd / (fator || 1) * 100) / 100
    return {
      date: t(pe, 'dataExecucao') || dataPadrao || '', startTime: hora(t(pe, 'horaInicial')), endTime: hora(t(pe, 'horaFinal')),
      tableCode: t(proc, 'codigoTabela') || '22', code: codigo, description: descricaoTuss(codigo, t(proc, 'descricaoProcedimento')),
      quantity: qtd, accessRoute: t(pe, 'viaAcesso'), technique: t(pe, 'tecnicaUtilizada'), factor: fator, unitValue: unit, role: ''
    }
  }

  function despesaDe(d) {
    const s = f(d, 'servicosExecutados')
    return {
      type: t(d, 'codigoDespesa') || '03', date: t(s, 'dataExecucao'), startTime: hora(t(s, 'horaInicial')), endTime: hora(t(s, 'horaFinal')),
      tableCode: t(s, 'codigoTabela') || '19', code: t(s, 'codigoProcedimento'), description: t(s, 'descricaoProcedimento'),
      quantity: n(t(s, 'quantidadeExecutada'), 1), unit: t(s, 'unidadeMedida') || '036', factor: n(t(s, 'reducaoAcrescimo'), 1),
      unitValue: n(t(s, 'valorUnitario')), anvisa: t(s, 'registroANVISA'), manufacturerRef: t(s, 'codigoRefFabricante'),
      operatingPermit: t(s, 'autorizacaoFuncionamento')
    }
  }

  // Cada tipo de guia → { tipo, ans, numero, carteira, data, ident, cnes, prof, dados }
  function lerConsulta(g) {
    const proc = caminho(g, 'dadosAtendimento', 'procedimento')
    const codigo = t(proc, 'codigoProcedimento')
    const prof = f(g, 'profissionalExecutante')
    return {
      tipo: 'consulta', ans: t(f(g, 'cabecalhoConsulta'), 'registroANS'), numero: t(f(g, 'cabecalhoConsulta'), 'numeroGuiaPrestador'),
      carteira: t(f(g, 'dadosBeneficiario'), 'numeroCarteira'), data: t(f(g, 'dadosAtendimento'), 'dataAtendimento'),
      ident: identDe(f(g, 'contratadoExecutante')), cnes: t(f(g, 'contratadoExecutante'), 'CNES'),
      prof: { nome: t(prof, 'nomeProfissional'), conselho: t(prof, 'conselhoProfissional'), numero: t(prof, 'numeroConselhoProfissional'), uf: t(prof, 'UF'), cbos: t(prof, 'CBOS') },
      dados: {
        guideType: 'consulta', operatorGuideNumber: t(g, 'numeroGuiaOperadora'),
        newborn: t(f(g, 'dadosBeneficiario'), 'atendimentoRN') === 'S',
        accidentIndication: t(g, 'indicacaoAcidente') || '9',
        serviceRegime: t(f(g, 'dadosAtendimento'), 'regimeAtendimento') || '01',
        consultationType: t(f(g, 'dadosAtendimento'), 'tipoConsulta') || '1',
        procedure: { tableCode: t(proc, 'codigoTabela') || '22', code: codigo, description: descricaoTuss(codigo, ''), value: n(t(proc, 'valorProcedimento')) },
        sadt: null, hon: null, observation: t(g, 'observacao')
      }
    }
  }

  function lerSadt(g) {
    const cab = f(g, 'cabecalhoGuia'), aut = f(g, 'dadosAutorizacao'), sol = f(g, 'dadosSolicitante'), sc = f(g, 'dadosSolicitacao')
    const exe = f(g, 'dadosExecutante'), at = f(g, 'dadosAtendimento')
    const procs = filhos(f(g, 'procedimentosExecutados'), 'procedimentoExecutado')
    const desp = filhos(f(g, 'outrasDespesas'), 'despesa')
    const equipe = procs.length ? f(procs[0], 'equipeSadt') : null
    const profSol = f(sol, 'profissionalSolicitante')
    // Médico executante: o da equipe SADT; sem equipe, o próprio solicitante.
    const prof = equipe
      ? { nome: t(equipe, 'nomeProf'), conselho: t(equipe, 'conselho'), numero: t(equipe, 'numeroConselhoProfissional'), uf: t(equipe, 'UF'), cbos: t(equipe, 'CBOS') }
      : { nome: t(profSol, 'nomeProfissional'), conselho: t(profSol, 'conselhoProfissional'), numero: t(profSol, 'numeroConselhoProfissional'), uf: t(profSol, 'UF'), cbos: t(profSol, 'CBOS') }
    const identExe = identDe(f(exe, 'contratadoExecutante'))
    const identSol = identDe(f(sol, 'contratadoSolicitante'))
    const mesmoSol = JSON.stringify(identSol) === JSON.stringify(identExe) && digits(t(profSol, 'numeroConselhoProfissional')) === digits(prof.numero)
    const primeiraData = procs.length ? t(procs[0], 'dataExecucao') : (desp.length ? t(f(desp[0], 'servicosExecutados'), 'dataExecucao') : '')
    const itens = procs.map(function (p) { return itemDe(p, primeiraData) })
    const sadt = {
      mainGuideNumber: t(cab, 'guiaPrincipal'), authorizationDate: t(aut, 'dataAutorizacao'), password: t(aut, 'senha'), passwordValidity: t(aut, 'dataValidadeSenha'),
      requester: {
        sameAsExecutor: mesmoSol, contractorIdType: identSol.idType,
        contractorId: identSol.idType === 'cpf' ? identSol.cpf : identSol.idType === 'cnpj' ? identSol.cnpj : identSol.code,
        contractorName: t(sol, 'nomeContratadoSolicitante'),
        professionalName: t(profSol, 'nomeProfissional'), councilCode: t(profSol, 'conselhoProfissional') || '06',
        councilNumber: t(profSol, 'numeroConselhoProfissional'), councilUf: t(profSol, 'UF') || '33', cbos: t(profSol, 'CBOS')
      },
      requestDate: t(sc, 'dataSolicitacao'), character: t(sc, 'caraterAtendimento') || '1', clinicalIndication: t(sc, 'indicacaoClinica'),
      specialCoverage: t(sc, 'indCobEspecial'), serviceType: t(at, 'tipoAtendimento') || '23',
      identifyExecutor: !!equipe, executorRole: equipe ? t(equipe, 'grauPart') : '',
      procedures: itens, expenses: desp.map(despesaDe)
    }
    const primeiro = itens[0] || { tableCode: '22', code: '', description: '' }
    return {
      tipo: 'sadt', ans: t(cab, 'registroANS'), numero: t(cab, 'numeroGuiaPrestador'),
      carteira: t(f(g, 'dadosBeneficiario'), 'numeroCarteira'), data: primeiraData,
      ident: identExe, cnes: t(exe, 'CNES'), prof: prof,
      dados: {
        guideType: 'sadt', operatorGuideNumber: t(aut, 'numeroGuiaOperadora'),
        newborn: t(f(g, 'dadosBeneficiario'), 'atendimentoRN') === 'S',
        accidentIndication: t(at, 'indicacaoAcidente') || '9', serviceRegime: t(at, 'regimeAtendimento') || '01',
        consultationType: t(at, 'tipoConsulta') || '1',
        procedure: { tableCode: primeiro.tableCode, code: primeiro.code, description: primeiro.description, value: Calc.sadtGuideTotal(sadt) },
        sadt: sadt, hon: null, observation: t(g, 'observacao')
      }
    }
  }

  function lerHonorarios(g, origem) {
    const cab = f(g, 'cabecalhoGuia'), local = f(g, 'localContratado'), exe = f(g, 'dadosContratadoExecutante'), inter = f(g, 'dadosInternacao')
    const procs = filhos(f(g, 'procedimentosRealizados'), 'procedimentoRealizado')
    const profsDe = function (p) { return filhos(p, 'profissionais') }
    const primeiro = procs.length && profsDe(procs[0]).length ? profsDe(procs[0])[0] : null
    const codExe = t(exe, 'codigonaOperadora')
    const numDoc = primeiro ? digits(t(primeiro, 'numeroConselhoProfissional')) : ''
    const prof = primeiro
      ? { nome: t(primeiro, 'nomeProfissional'), conselho: t(primeiro, 'conselhoProfissional'), numero: t(primeiro, 'numeroConselhoProfissional'), uf: t(primeiro, 'UF'), cbos: t(primeiro, 'CBO') }
      : { nome: '', conselho: '06', numero: '', uf: '', cbos: '' }
    const papelMedico = primeiro ? t(primeiro, 'grauParticipacao') || '00' : '00'
    const equipe = {}
    const itens = procs.map(function (p) {
      const it = itemDe(p, t(inter, 'dataInicioFaturamento'))
      profsDe(p).forEach(function (pr) {
        const num = digits(t(pr, 'numeroConselhoProfissional'))
        if (num === numDoc) {
          const papel = t(pr, 'grauParticipacao')
          if (papel && papel !== papelMedico) it.role = papel
          return
        }
        if (equipe[num]) return
        const cod = f(pr, 'codProfissional')
        const cpf = t(cod, 'cpfContratado')
        equipe[num] = {
          role: t(pr, 'grauParticipacao') || '01', idType: cpf ? 'cpf' : 'codigo', id: cpf || t(cod, 'codigoPrestadorNaOperadora'),
          name: t(pr, 'nomeProfissional'), councilCode: t(pr, 'conselhoProfissional') || '06', councilNumber: t(pr, 'numeroConselhoProfissional'),
          councilUf: t(pr, 'UF') || '33', cbos: t(pr, 'CBO')
        }
      })
      return it
    })
    const codLocal = f(local, 'codigoContratado')
    const cnpjLocal = t(codLocal, 'cnpjLocalExecutante')
    const hon = {
      requestGuideNumber: t(g, 'guiaSolicInternacao'), password: t(g, 'senha'),
      hospitalIdType: cnpjLocal ? 'cnpj' : 'codigo', hospitalId: cnpjLocal || t(codLocal, 'codigoNaOperadora'),
      hospitalName: t(local, 'nomeContratado'), hospitalCnes: t(local, 'cnes'),
      executorCode: codExe, startDate: t(inter, 'dataInicioFaturamento'), endDate: t(inter, 'dataFimFaturamento'),
      issueDate: t(g, 'dataEmissaoGuia'), role: papelMedico, procedures: itens,
      team: Object.keys(equipe).map(function (k) { return equipe[k] }), expenses: [], sadtServiceType: '03', linkedSadtId: null
    }
    const p0 = itens[0] || { tableCode: '22', code: '', description: '' }
    // O honorário identifica o executante pelo código na operadora; sem ele, usa o do cabeçalho do lote.
    const ident = codExe ? { idType: 'codigo', code: codExe } : origem
    return {
      tipo: 'honorarios', ans: t(cab, 'registroANS'), numero: t(cab, 'numeroGuiaPrestador'),
      carteira: t(f(g, 'beneficiario'), 'numeroCarteira'), data: hon.startDate,
      ident: ident, cnes: t(exe, 'cnesContratadoExecutante'), prof: prof,
      dados: {
        guideType: 'honorarios', operatorGuideNumber: t(g, 'numeroGuiaOperadora'),
        newborn: t(f(g, 'beneficiario'), 'atendimentoRN') === 'S',
        accidentIndication: '9', serviceRegime: '01', consultationType: '1',
        procedure: { tableCode: p0.tableCode, code: p0.code, description: p0.description, value: Calc.honorTotal(hon) },
        sadt: null, hon: hon, observation: t(g, 'observacao')
      }
    }
  }

  // opcoes.comoLoteEnviado: cria também o lote, já como enviado, com o número e o arquivo originais
  // (para recorrer de glosa de um lote que saiu por outro sistema).
  function importar(xmlText, opcoes) {
    opcoes = opcoes || {}
    const doc = new DOMParser().parseFromString(xmlText, 'text/xml')
    if (doc.getElementsByTagName('parsererror').length) {
      throw new Error('Arquivo XML inválido ou danificado.')
    }
    const raiz = doc.documentElement
    const tipo = um(raiz, 'tipoTransacao')
    if (tipo && tipo !== 'ENVIO_LOTE_GUIAS') {
      throw new Error('Este XML não é um lote de envio de guias (tipo: ' + tipo + ').')
    }
    const padrao = um(raiz, 'Padrao') || '4.01.00'
    const numeroLote = um(raiz, 'numeroLote')
    const origem = identDe(caminho(raiz, 'cabecalho', 'origem', 'identificacaoPrestador'))
    if (origem.idType === 'codigo' && !origem.code) {
      const o = caminho(raiz, 'cabecalho', 'origem', 'identificacaoPrestador')
      if (t(o, 'CPF')) Object.assign(origem, { idType: 'cpf', cpf: t(o, 'CPF') })
      else if (t(o, 'CNPJ')) Object.assign(origem, { idType: 'cnpj', cnpj: t(o, 'CNPJ') })
    }
    const lidas = []
    Array.prototype.forEach.call(raiz.getElementsByTagNameNS(NS, 'guiaConsulta'), function (g) { lidas.push(lerConsulta(g)) })
    Array.prototype.forEach.call(raiz.getElementsByTagNameNS(NS, 'guiaSP-SADT'), function (g) { lidas.push(lerSadt(g)) })
    Array.prototype.forEach.call(raiz.getElementsByTagNameNS(NS, 'guiaHonorarios'), function (g) { lidas.push(lerHonorarios(g, origem)) })
    if (!lidas.length) throw new Error('Não encontrei guias (consulta, SP/SADT ou honorários) neste XML.')

    const antesPacientes = Db.state.patients.length
    const operadoras = {}, medicos = {}, tipos = {}
    const ids = []
    let criadas = 0, repetidas = 0, emOutroLote = 0, ultimoContratado = null, ultimaOperadora = null

    lidas.forEach(function (l) {
      const operadora = acharOuCriarOperadora(l.ans || um(raiz, 'registroANS'), padrao)
      operadoras[operadora.id] = true
      ultimaOperadora = operadora
      const medico = acharOuCriarMedico(l.prof)
      medicos[medico.id] = true
      const ident = (l.ident.idType === 'codigo' && !l.ident.code) ? origem : l.ident
      const contratado = acharOuCriarContratado(ident, l.cnes, medico)
      ligar(contratado, operadora, ident)
      ultimoContratado = contratado
      const paciente = acharOuCriarPaciente(l.carteira, operadora)
      tipos[l.tipo] = (tipos[l.tipo] || 0) + 1

      // Já importada = mesma guia de verdade: mesmo número, mesma carteirinha e mesma data.
      // (Há médicos que repetem a numeração todo mês; número igual sozinho não quer dizer guia igual.)
      const existe = Db.state.guides.find(function (x) {
        return x.operatorId === operadora.id && x.contractorId === contratado.id && x.guideType === l.tipo &&
          x.providerGuideNumber === l.numero && x.cardNumber === l.carteira && x.serviceDate === l.data
      })
      if (existe) {
        repetidas++
        if (opcoes.comoLoteEnviado) {
          if (existe.loteId === null) ids.push(existe.id)
          else emOutroLote++
        }
        return
      }
      const guia = Object.assign({
        id: Db.nextId('guide'), uid: Db.uid(), loteId: null, createdAt: Fmt.nowUtc(),
        contractorId: contratado.id, doctorId: medico.id, operatorId: operadora.id, patientId: paciente.id,
        providerGuideNumber: l.numero, cardNumber: l.carteira, serviceDate: l.data,
        // Anotação interna (não vai para o XML, diferente da observação da guia).
        importadaDe: numeroLote ? 'lote ' + numeroLote : 'XML', observation: ''
      }, l.dados)
      Db.state.guides.push(guia)
      ids.push(guia.id)
      criadas++
    })

    let lote = null
    if (opcoes.comoLoteEnviado) {
      if (emOutroLote) throw new Error(emOutroLote + ' guia(s) deste XML já estão em outro lote do Guias TISS. Abra esse lote para recorrer.')
      if (!ids.length) throw new Error('Nenhuma guia nova para registrar.')
      const conteudo = xmlText.replace(/^\uFEFF/, '')
      const hash = um(raiz, 'hash')
      lote = Repo.registrarLoteExterno(ids, {
        numero: numeroLote, envioData: um(raiz, 'dataRegistroTransacao'),
        xml: { xml: conteudo, hash: hash, fileName: (opcoes.nomeArquivo || (digits(numeroLote).padStart(20, '0') + '_' + hash + '.xml')) }
      })
    }

    if (ultimoContratado) Repo.setCurrent(ultimoContratado.id)
    Db.save()

    return {
      criadas: criadas, repetidas: repetidas, tipos: tipos,
      pacientes: Db.state.patients.length - antesPacientes,
      operadoras: Object.keys(operadoras).length,
      medicos: Object.keys(medicos).length,
      lote: numeroLote, loteRegistrado: lote, operadora: ultimaOperadora
    }
  }

  return { importar: importar }
})()
