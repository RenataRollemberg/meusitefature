// Importa um lote TISS (ENVIO_LOTE_GUIAS) a partir do arquivo XML, recriando convenio,
// contratado, medico, beneficiarios e guias na conta. Util para quem tem o XML mas perdeu
// as guias. As guias entram como PENDENTES (fora de lote), prontas para conferir e gerar
// um novo lote. O XML nao guarda o nome do paciente: ele entra como "Paciente <carteira>".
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

  function importar(xmlText) {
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
    const consultas = raiz.getElementsByTagNameNS(NS, 'guiaConsulta')
    const outras = raiz.getElementsByTagNameNS(NS, 'guiaSP-SADT').length +
      raiz.getElementsByTagNameNS(NS, 'guiaHonorarios').length

    if (!consultas.length) {
      if (outras) {
        throw new Error('Este XML tem apenas guias de SP/SADT ou honorários. Por enquanto, a importação lê só guias de consulta.')
      }
      throw new Error('Não encontrei guias de consulta neste XML.')
    }

    const antesPacientes = Db.state.patients.length
    const operadoras = {}, medicos = {}
    let criadas = 0, repetidas = 0, ultimoContratado = null, puladasOutras = outras

    for (let i = 0; i < consultas.length; i++) {
      const g = consultas[i]
      const ans = um(g, 'registroANS') || um(raiz, 'registroANS')
      const operadora = acharOuCriarOperadora(ans, padrao)
      operadoras[operadora.id] = true

      const medico = acharOuCriarMedico({
        nome: um(g, 'nomeProfissional'), conselho: um(g, 'conselhoProfissional'),
        numero: um(g, 'numeroConselhoProfissional'), uf: um(g, 'UF'), cbos: um(g, 'CBOS')
      })
      medicos[medico.id] = true

      const cod = um(g, 'codigoPrestadorNaOperadora')
      const cpf = um(g, 'cpfContratado')
      const cnpj = um(g, 'cnpjContratado')
      let ident
      if (cpf) ident = { idType: 'cpf', cpf: cpf }
      else if (cnpj) ident = { idType: 'cnpj', cnpj: cnpj }
      else ident = { idType: 'codigo', code: cod }

      const contratado = acharOuCriarContratado(ident, um(g, 'CNES'), medico)
      ligar(contratado, operadora, ident)
      ultimoContratado = contratado

      const carteira = um(g, 'numeroCarteira')
      const paciente = acharOuCriarPaciente(carteira, operadora)

      const numeroGuia = um(g, 'numeroGuiaPrestador')
      // Já importada = mesma guia de verdade: mesmo número, mesma carteirinha e mesma data.
      // (Há médicos que repetem a numeração todo mês; número igual sozinho não quer dizer guia igual.)
      const dataAtend = um(g, 'dataAtendimento')
      const existe = Db.state.guides.find(function (x) {
        return x.operatorId === operadora.id && x.contractorId === contratado.id &&
          x.providerGuideNumber === numeroGuia && x.cardNumber === carteira && x.serviceDate === dataAtend
      })
      if (existe) { repetidas++; continue }

      const codProc = um(g, 'codigoProcedimento')
      const tuss = (typeof Tuss !== 'undefined' && Tuss.find) ? Tuss.find(codProc) : null

      Db.state.guides.push({
        id: Db.nextId('guide'), uid: Db.uid(), loteId: null, createdAt: Fmt.nowUtc(),
        guideType: 'consulta',
        contractorId: contratado.id, doctorId: medico.id,
        operatorId: operadora.id, patientId: paciente.id,
        providerGuideNumber: numeroGuia,
        operatorGuideNumber: um(g, 'numeroGuiaOperadora'),
        cardNumber: carteira,
        newborn: um(g, 'atendimentoRN') === 'S',
        serviceDate: um(g, 'dataAtendimento'),
        accidentIndication: um(g, 'indicacaoAcidente') || '9',
        serviceRegime: um(g, 'regimeAtendimento') || '01',
        consultationType: um(g, 'tipoConsulta') || '1',
        procedure: {
          tableCode: um(g, 'codigoTabela') || '22',
          code: codProc,
          description: tuss ? tuss.name : '',
          value: Number(um(g, 'valorProcedimento')) || 0
        },
        sadt: null, hon: null,
        observation: numeroLote ? ('Importada do XML do lote ' + numeroLote + '.') : 'Importada de XML.'
      })
      criadas++
    }

    if (ultimoContratado) Repo.setCurrent(ultimoContratado.id)
    Db.save()

    return {
      criadas: criadas, repetidas: repetidas,
      pacientes: Db.state.patients.length - antesPacientes,
      operadoras: Object.keys(operadoras).length,
      medicos: Object.keys(medicos).length,
      lote: numeroLote, puladasOutras: puladasOutras
    }
  }

  return { importar: importar }
})()
