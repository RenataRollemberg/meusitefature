// Um mesmo prestador não pode estar em duas contas do Guias TISS:
// - cada CNPJ de contratado (clínica) fica em uma conta só;
// - cada médico que fatura no próprio CPF (contratado por CPF) fica em uma conta só.
// O mesmo médico pode estar em várias clínicas (contratados por CNPJ) de contas diferentes.
//
// A reserva fica na coleção "exclusivos" do Firestore: o nome do documento é um código embaralhado
// (SHA-256) do CNPJ/CPF, e dentro só o e-mail da conta dona. O número em si não é gravado.
'use strict'

window.Exclusivos = typeof loginAtivo === 'function' && loginAtivo() ? (function () {
  let email = ''
  let db = null
  let timer = null
  const avisados = {}

  function digitos(v) { return String(v || '').replace(/\D/g, '') }
  function chaveCache() { return 'guias-tiss:exclusivos:' + email }
  function lerCache() { try { return JSON.parse(localStorage.getItem(chaveCache()) || '[]') } catch (e) { return [] } }
  function gravarCache(lista) { try { localStorage.setItem(chaveCache(), JSON.stringify(lista)) } catch (e) { /* ok */ } }

  function hash(chave) {
    const bytes = new TextEncoder().encode('guias-tiss:' + chave)
    return crypto.subtle.digest('SHA-256', bytes).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2) }).join('')
    })
  }

  // Chaves que a conta usa hoje: CNPJ de cada contratado por CNPJ e CPF do médico de cada contratado por CPF.
  function chavesDaConta() {
    const lista = []
    Db.state.contractors.forEach(function (c) {
      if (c.type === 'cnpj') {
        const n = digitos(c.cnpj)
        if (n.length === 14) lista.push('cnpj:' + n)
      } else if (c.doctorIds.length) {
        const d = Db.byId(Db.state.doctors, c.doctorIds[0])
        const n = d ? digitos(d.contractorCpf) : ''
        if (n.length === 11) lista.push('cpf:' + n)
      }
    })
    return lista.filter(function (k, i) { return lista.indexOf(k) === i })
  }

  function texto(chave) {
    const n = chave.split(':')[1]
    return chave.indexOf('cnpj:') === 0
      ? 'O CNPJ ' + n.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
      : 'O médico com CPF ' + n.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') + ' (contratado por CPF)'
  }
  function mensagem(chave) {
    return texto(chave) + ' já está cadastrado em outra conta do Guias TISS. Cada prestador só pode estar em uma conta. ' +
      'Se ele é seu, fale com o suporte: remasolfaturetiss@gmail.com.'
  }

  // Reserva a chave para esta conta. Resolve true (livre ou já é desta conta) ou false (é de outra conta).
  // Sem internet, deixa seguir (true): a sincronização confere depois.
  function reservar(chave) {
    if (!db || !email) return Promise.resolve(true)
    return hash(chave).then(function (id) {
      return comTempo(db.collection('exclusivos').doc(id).set({
        dono: email,
        criadoEm: firebase.firestore.FieldValue.serverTimestamp()
      }), 10000)
    }).then(function () {
      const cache = lerCache()
      if (cache.indexOf(chave) < 0) { cache.push(chave); gravarCache(cache) }
      return true
    }).catch(function (err) {
      return !(err && err.code === 'permission-denied')
    })
  }

  function liberar(chave) {
    return hash(chave).then(function (id) {
      return comTempo(db.collection('exclusivos').doc(id).delete(), 10000)
    }).then(function () {
      gravarCache(lerCache().filter(function (k) { return k !== chave }))
    }).catch(function () { /* tenta de novo na próxima */ })
  }

  // Confere tudo o que a conta usa: reserva o que falta e libera o que saiu.
  function sincronizar() {
    if (!db || !email) return
    const quer = chavesDaConta()
    const tem = lerCache()
    tem.filter(function (k) { return quer.indexOf(k) < 0 }).forEach(liberar)
    quer.filter(function (k) { return tem.indexOf(k) < 0 }).forEach(function (k) {
      reservar(k).then(function (ok) {
        if (ok || avisados[k]) return
        avisados[k] = true
        window.dispatchEvent(new CustomEvent('guias-tiss:aviso', { detail: mensagem(k) }))
      })
    })
  }

  return {
    iniciar: function (user) {
      email = String(user.email || '').trim().toLowerCase()
      return obterDb().then(function (banco) { db = banco; sincronizar() }).catch(function () { /* sem internet */ })
    },
    agendar: function () {
      clearTimeout(timer)
      timer = setTimeout(sincronizar, 3000)
    },
    // Antes de salvar um contratado por CNPJ.
    checarCnpj: function (cnpj) {
      const n = digitos(cnpj)
      if (n.length !== 14) return Promise.resolve()
      return reservar('cnpj:' + n).then(function (ok) { if (!ok) throw new Error(mensagem('cnpj:' + n)) })
    },
    // Antes de pôr um médico em um contratado por CPF (ou mudar o CPF dele).
    checarCpf: function (cpf) {
      const n = digitos(cpf)
      if (n.length !== 11) return Promise.resolve()
      return reservar('cpf:' + n).then(function (ok) { if (!ok) throw new Error(mensagem('cpf:' + n)) })
    }
  }
})() : null
