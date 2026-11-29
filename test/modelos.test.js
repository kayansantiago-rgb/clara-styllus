'use strict';

/**
 * Cada roupa é um modelo, mesmo com o mesmo nome de outra: a foto, a ficha, a grade e o site de uma não
 * se misturam com os da outra. Tamanhos e cores da mesma roupa continuam juntos.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { novaApi } = require('./ajuda');
const { separarModelosAntigos } = require('../src/db');
const catalogoSite = require('../src/catalogo-site');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('duas roupas com o mesmo nome: cada uma no seu modelo, com a sua foto, ficha e grade', () => {
  const { chamar, db } = novaApi();
  const G = (c) => chamar('POST', '/api/produtos/grade', c);
  // A loja cadastra duas roupas diferentes, as duas chamadas "Vestido Floral" (até o mesmo tamanho e cor).
  const a = G({ nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 15990, variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 2 }] });
  assert.equal(a.status, 200);
  const b = G({ nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 22990, variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 1 }, { tamanho: 'G', cor: 'Rosa', quantidade: 1 }] });
  assert.equal(b.status, 200, 'mesmo nome (e até mesmo tamanho/cor) é outra roupa: pode cadastrar');
  const [va] = a.corpo;
  const [vb, vb2] = b.corpo;
  assert.notEqual(va.modelo, vb.modelo);
  assert.equal(vb.modelo, vb2.modelo, 'os tamanhos da mesma roupa ficam juntos');
  // Cadastro de uma peça só também ganha modelo próprio.
  const c = chamar('POST', '/api/produtos', { nome: 'Vestido Floral', tamanho: 'P', preco_venda: 9990, estoque: 1 }).corpo;
  assert.ok(![va.modelo, vb.modelo].includes(c.modelo));

  chamar('PUT', `/api/produtos/${vb.id}/foto`, { imagem: PNG });
  // Grade e ficha: cada uma só com as suas peças.
  const ga = chamar('GET', `/api/produtos/grade?modelo=${va.modelo}`).corpo;
  const gb = chamar('GET', `/api/produtos/grade?modelo=${vb.modelo}`).corpo;
  assert.equal(ga.total, 2);
  assert.deepEqual(ga.tamanhos, ['M']);
  assert.equal(gb.total, 2);
  assert.deepEqual(gb.tamanhos, ['M', 'G']);
  assert.equal(chamar('GET', `/api/produtos/ficha?modelo=${va.modelo}`).corpo.modelo, va.modelo);
  // Lista de produtos: cada peça diz o seu modelo (a tela agrupa por ele).
  const lista = chamar('GET', '/api/produtos?q=Vestido Floral').corpo;
  assert.equal(new Set(lista.map((p) => p.modelo)).size, 3);

  // Site: três peças separadas, cada uma com a sua foto (só a B tem).
  const { dados } = catalogoSite.montarDados(db, chamar('GET', '/api/config').corpo);
  const floral = dados.pecas.filter((p) => p.nome === 'Vestido Floral');
  assert.equal(floral.length, 3);
  assert.deepEqual(floral.map((p) => p.fotos.length).sort(), [0, 0, 1]);
  assert.equal(floral.find((p) => p.fotos.length).lk, vb.id);

  // Mais tamanhos numa roupa que já existe: com o modelo dela, entram junto; repetido não entra.
  const mais = G({ nome: 'Vestido Floral', preco_venda: 15990, modelo: va.modelo, variantes: [{ tamanho: 'G', cor: 'Rosa', quantidade: 1 }] });
  assert.equal(mais.corpo[0].modelo, va.modelo);
  assert.equal(G({ nome: 'Vestido Floral', modelo: va.modelo, variantes: [{ tamanho: 'M', cor: 'rosa' }] }).status, 409);
  assert.equal(G({ nome: 'X', modelo: 999999, variantes: [{ tamanho: 'M' }] }).status, 400);
});

test('cadastros antigos: junta tamanhos da mesma roupa e separa o que é claramente outra; dá para separar na mão', () => {
  const { chamar, db } = novaApi();
  const P = (c) => chamar('POST', '/api/produtos', c).corpo;
  const v1 = P({ nome: 'Vestido Floral', categoria: 'Vestidos', tamanho: 'P', cor: 'Rosa' });
  const v2 = P({ nome: 'vestido floral ', categoria: 'Vestidos', tamanho: 'M', cor: 'Rosa' }); // outro tamanho: mesma roupa
  const v3 = P({ nome: 'Vestido Floral', categoria: 'Vestidos', tamanho: 'M', cor: 'Rosa' }); // M Rosa de novo: outra roupa
  const v4 = P({ nome: 'Vestido Floral', categoria: 'Infantil', tamanho: 'G', cor: 'Rosa' }); // outra categoria: outra roupa
  const b1 = P({ nome: 'Blusa', tamanho: 'P' });
  // Como era antes de existir o número de modelo:
  db.prepare('UPDATE produtos SET modelo = NULL').run();
  separarModelosAntigos(db);
  const m = (p) => db.prepare('SELECT modelo FROM produtos WHERE id = ?').get(p.id).modelo;
  assert.equal(m(v1), m(v2));
  assert.notEqual(m(v3), m(v1));
  assert.notEqual(m(v4), m(v1));
  assert.notEqual(m(v4), m(v3));
  assert.equal(m(b1), b1.id);

  // Separar na mão: o P e o M que ficaram juntos eram roupas diferentes.
  assert.equal(chamar('POST', '/api/produtos/separar', { ids: [v1.id, v2.id] }).status, 400, 'não pode esvaziar o modelo');
  assert.equal(chamar('POST', '/api/produtos/separar', { ids: [v2.id, b1.id] }).status, 400, 'modelos diferentes');
  const r = chamar('POST', '/api/produtos/separar', { ids: [v2.id] });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.notEqual(m(v2), m(v1));
  assert.equal(m(v2), v2.id);
});
