// Junta duas versões dos dados da mesma conta (por exemplo, duas pessoas salvando guias ao mesmo
// tempo em computadores diferentes), registro por registro, em vez de uma apagar a outra.
//
// base   = a última versão que este navegador recebeu da nuvem (o ponto de partida comum)
// local  = o que está neste navegador agora
// remoto = o que está na nuvem agora
//
// Regras:
// - Registro mudado só de um lado: fica a mudança. Mudado dos dois lados: fica o deste navegador.
// - Registro apagado de um lado e não mexido do outro: fica apagado.
// - Dois registros NOVOS com o mesmo id (cada computador deu o próximo número): os dois ficam; o deste
//   navegador ganha um id novo e as referências a ele (guia → paciente, lote → guias etc.) são acertadas.
// - Guias novas com o mesmo número de guia no mesmo convênio/contratado: a deste navegador ganha o
//   próximo número livre. O mesmo vale para o número de lote.
'use strict'

window.Mesclar = (function () {
  const LISTAS = [
    ['contractors', 'contractor'], ['doctors', 'doctor'], ['operators', 'operator'],
    ['patients', 'patient'], ['guides', 'guide'], ['lotes', 'lote']
  ]

  function igual(a, b) { return JSON.stringify(a) === JSON.stringify(b) }
  function copia(x) { return JSON.parse(JSON.stringify(x)) }
  function porId(lista) {
    const m = {}
    ;(lista || []).forEach(function (x) { m[x.id] = x })
    return m
  }

  // Os dois registros com o mesmo id são o mesmo registro?
  function mesmoRegistro(l, r, b, temBase) {
    if (l.uid && r.uid) return l.uid === r.uid
    if (b) return true // já existia antes: é o mesmo, mudado dos dois lados
    if (!temBase) return true // sem base para comparar, trata como o mesmo
    return igual(l, r)
  }

  // Troca ids nas referências de um registro, conforme o mapa de trocas de cada tipo.
  function trocarRefs(lista, x, mapa) {
    const t = function (tipo, v) { return v != null && mapa[tipo][v] != null ? mapa[tipo][v] : v }
    if (lista === 'guides') {
      x.operatorId = t('operator', x.operatorId)
      x.contractorId = t('contractor', x.contractorId)
      x.doctorId = t('doctor', x.doctorId)
      x.patientId = t('patient', x.patientId)
      x.loteId = t('lote', x.loteId)
      if (x.linkedSadtId != null) x.linkedSadtId = t('guide', x.linkedSadtId)
      if (x.linkedHonorId != null) x.linkedHonorId = t('guide', x.linkedHonorId)
      if (x.glosa) {
        if (x.glosa.loteId != null) x.glosa.loteId = t('lote', x.glosa.loteId)
        if (x.glosa.reapresentacaoLoteId != null) x.glosa.reapresentacaoLoteId = t('lote', x.glosa.reapresentacaoLoteId)
      }
    } else if (lista === 'contractors') {
      x.doctorIds = (x.doctorIds || []).map(function (id) { return t('doctor', id) })
      const novo = {}
      Object.keys(x.byOperator || {}).forEach(function (k) { novo[t('operator', Number(k))] = x.byOperator[k] })
      x.byOperator = novo
    } else if (lista === 'patients') {
      if (x.insuranceOperatorId != null) x.insuranceOperatorId = t('operator', x.insuranceOperatorId)
    } else if (lista === 'lotes') {
      x.operatorId = t('operator', x.operatorId)
      x.contractorId = t('contractor', x.contractorId)
      // Lote congelado (glosa) guarda os ids das guias enviadas e das guias de cada recurso.
      if (x.guiasEnviadas) x.guiasEnviadas = x.guiasEnviadas.map(function (id) { return t('guide', id) })
      ;(x.recursos || []).forEach(function (r) { (r.guias || []).forEach(function (g) { g.guideId = t('guide', g.guideId) }) })
    }
  }

  function juntar(b, l, r) {
    l = copia(l)
    r = copia(r)
    const seq = {}
    LISTAS.forEach(function (p) {
      const tipo = p[1]
      const ids = (l[p[0]] || []).concat(r[p[0]] || []).map(function (x) { return Number(x.id) || 0 })
      seq[tipo] = Math.max((l.seq && l.seq[tipo]) || 0, (r.seq && r.seq[tipo]) || 0, ids.length ? Math.max.apply(null, ids) : 0)
    })

    // 1. Registros novos dos dois lados com o mesmo id: o deste navegador ganha id novo.
    const mapa = {}
    const trocados = []
    LISTAS.forEach(function (p) {
      const nome = p[0], tipo = p[1]
      mapa[tipo] = {}
      const rm = porId(r[nome]), bm = porId(b && b[nome])
      const ruid = {}
      ;(r[nome] || []).forEach(function (x) { if (x.uid) ruid[x.uid] = x.id })
      ;(l[nome] || []).forEach(function (x) {
        // O mesmo registro já está na nuvem com outro id (trocado numa junção anterior): usa aquele id.
        if (x.uid && ruid[x.uid] != null && ruid[x.uid] !== x.id) { mapa[tipo][x.id] = ruid[x.uid]; return }
        const outro = rm[x.id]
        if (outro && !mesmoRegistro(x, outro, bm[x.id], !!b)) {
          seq[tipo] += 1
          mapa[tipo][x.id] = seq[tipo]
          trocados.push({ lista: nome, de: x.id, para: seq[tipo], uid: x.uid })
        }
      })
    })
    LISTAS.forEach(function (p) {
      const nome = p[0], tipo = p[1]
      ;(l[nome] || []).forEach(function (x) {
        if (mapa[tipo][x.id] != null) x.id = mapa[tipo][x.id]
        trocarRefs(nome, x, mapa)
      })
    })

    // 2. Junta registro por registro.
    const out = {}
    Object.keys(r).concat(Object.keys(l)).forEach(function (k) {
      if (k in out || k === 'seq' || LISTAS.some(function (p) { return p[0] === k })) return
      out[k] = b && k in b && igual(l[k], b[k]) ? r[k] : (k in l ? l[k] : r[k])
    })
    const novosLocais = {}
    LISTAS.forEach(function (p) {
      const nome = p[0]
      const lm = porId(l[nome]), rm = porId(r[nome]), bm = porId(b && b[nome])
      const lista = []
      novosLocais[nome] = {}
      ;(r[nome] || []).forEach(function (x) {
        const loc = lm[x.id], ant = bm[x.id]
        if (loc) {
          if (igual(loc, x)) lista.push(x)
          else if (ant && igual(loc, ant)) lista.push(x)
          else lista.push(loc)
        } else if (!(ant && igual(x, ant))) lista.push(x) // não foi apagado aqui (ou mudou na nuvem)
      })
      ;(l[nome] || []).forEach(function (x) {
        if (rm[x.id]) return
        const ant = bm[x.id]
        if (ant && igual(x, ant)) return // apagado na nuvem e não mexido aqui
        lista.push(x)
        if (!ant) novosLocais[nome][x.id] = true
      })
      out[nome] = lista
    })
    out.seq = Object.assign({}, r.seq || {}, l.seq || {}, seq)

    // 3. Número de lote: contador por convênio nunca volta; lote novo daqui com número repetido ganha outro.
    const opPorId = porId(out.operators)
    ;(out.operators || []).forEach(function (o) {
      const lo = porId(l.operators)[o.id], ro = porId(r.operators)[o.id]
      o.lastLoteNumber = Math.max(o.lastLoteNumber || 0, (lo && lo.lastLoteNumber) || 0, (ro && ro.lastLoteNumber) || 0)
    })
    const renumerados = []
    ;(out.lotes || []).forEach(function (lote) {
      if (!novosLocais.lotes[lote.id]) return
      const repetido = out.lotes.some(function (x) { return x !== lote && x.operatorId === lote.operatorId && String(x.number) === String(lote.number) })
      const op = opPorId[lote.operatorId]
      if (repetido && op) {
        op.lastLoteNumber = Math.max(op.lastLoteNumber || 0, Number(lote.number) || 0) + 1
        renumerados.push({ tipo: 'lote', id: lote.id, de: lote.number, para: String(op.lastLoteNumber) })
        lote.number = String(op.lastLoteNumber)
        lote.hash = ''
      }
    })

    // 4. Guia nova daqui com o mesmo número de outra (mesmo convênio e contratado): próximo número livre.
    ;(out.guides || []).forEach(function (g) {
      if (!novosLocais.guides[g.id] || !/^\d+$/.test(String(g.providerGuideNumber || ''))) return
      const repetida = out.guides.some(function (x) {
        return x !== g && x.operatorId === g.operatorId && x.contractorId === g.contractorId && x.providerGuideNumber === g.providerGuideNumber
      })
      if (!repetida) return
      let max = 0
      out.guides.forEach(function (x) {
        if (x.operatorId === g.operatorId && /^\d+$/.test(String(x.providerGuideNumber || ''))) max = Math.max(max, Number(x.providerGuideNumber))
      })
      const novo = String(max + 1)
      renumerados.push({ tipo: 'guia', id: g.id, de: g.providerGuideNumber, para: novo })
      g.providerGuideNumber = novo
    })

    return { dados: out, trocados: trocados, renumerados: renumerados }
  }

  return { juntar: juntar }
})()
