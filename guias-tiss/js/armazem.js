// Cópia dos dados no navegador, no IndexedDB (aceita centenas de MB; o localStorage para em 5–10 MB).
// Guarda um valor por chave. Se o IndexedDB não funcionar (navegador antigo, modo privado), usa a memória.
'use strict'

window.Armazem = (function () {
  const NOME = 'guias-tiss'
  const LOJA = 'contas'
  let banco = null
  const memoria = {}

  function abrir() {
    if (banco) return banco
    banco = new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error('sem IndexedDB'))
      const req = indexedDB.open(NOME, 1)
      req.onupgradeneeded = function () { req.result.createObjectStore(LOJA) }
      req.onsuccess = function () { resolve(req.result) }
      req.onerror = function () { reject(req.error) }
      req.onblocked = function () { reject(new Error('IndexedDB bloqueado')) }
    })
    return banco
  }

  function ler(chave) {
    return abrir().then(function (db) {
      return new Promise(function (resolve, reject) {
        const req = db.transaction(LOJA, 'readonly').objectStore(LOJA).get(chave)
        req.onsuccess = function () { resolve(req.result === undefined ? null : req.result) }
        req.onerror = function () { reject(req.error) }
      })
    }).catch(function () { return chave in memoria ? memoria[chave] : null })
  }

  function gravar(chave, valor) {
    memoria[chave] = valor
    return abrir().then(function (db) {
      return new Promise(function (resolve, reject) {
        const tx = db.transaction(LOJA, 'readwrite')
        tx.objectStore(LOJA).put(valor, chave)
        tx.oncomplete = function () { resolve(true) }
        tx.onerror = function () { reject(tx.error) }
        tx.onabort = function () { reject(tx.error) }
      })
    }).catch(function () { return false })
  }

  return { ler: ler, gravar: gravar }
})()
