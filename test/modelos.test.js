'use strict';

/**
 * Cada roupa é um modelo, mesmo com o mesmo nome de outra: a foto, a ficha, a grade e o site de uma não se
 * misturam com os da outra. Tamanhos e cores da mesma roupa continuam juntos; cadastros antigos são separados.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { novaApi } = require('./ajuda');
const { separarModelosAntigos, separarPorCadastro } = require('../src/db');
const catalogoSite = require('../src/catalogo-site');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('nome repetido: avisa, mas pode cadastrar; cada roupa fica no seu modelo, com a sua foto, ficha e grade', () => {
  const { chamar, db } = novaApi();
  const G = (c) => chamar('POST', '/api/produtos/grade', c);
  const a = G({ nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 15990, variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 2 }] });
  const [va] = a.corpo;
  // A tela pergunta enquanto a pessoa digita (sem diferença de maiúsculas, acentos e espaços), só para avisar.
  assert.equal(chamar('GET', '/api/produtos/nome?nome=vestido  florál').corpo.livre, false);
  assert.equal(chamar('GET', '/api/produtos/nome?nome=vestido  florál').corpo.produto.id, va.id);
  assert.equal(chamar('GET', '/api/produtos/nome?nome=Vestido Floral Azul').corpo.livre, true);
  assert.equal(chamar('GET', `/api/produtos/nome?nome=Vestido Floral&modelo=${va.modelo}`).corpo.livre, true, 'a própria roupa não conta');

  // Outra roupa com o mesmo nome (até o mesmo tamanho e cor): cadastra, e fica separada.
  const b = G({ nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 22990, variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 1 }, { tamanho: 'G', cor: 'Rosa', quantidade: 1 }] });
  assert.equal(b.status, 200, JSON.stringify(b.corpo));
  const [vb, vb2] = b.corpo;
  assert.notEqual(va.modelo, vb.modelo);
  assert.equal(vb.modelo, vb2.modelo, 'os tamanhos da mesma roupa ficam juntos');
  const c = chamar('POST', '/api/produtos', { nome: 'Vestido Floral', tamanho: 'P', preco_venda: 9990, estoque: 1 }).corpo;
  assert.ok(![va.modelo, vb.modelo].includes(c.modelo));

  chamar('PUT', `/api/produtos/${vb.id}/foto`, { imagem: PNG });
  const ga = chamar('GET', `/api/produtos/grade?modelo=${va.modelo}`).corpo;
  const gb = chamar('GET', `/api/produtos/grade?modelo=${vb.modelo}`).corpo;
  assert.equal(ga.total, 2);
  assert.deepEqual(ga.tamanhos, ['M']);
  assert.equal(gb.total, 2);
  assert.deepEqual(gb.tamanhos, ['M', 'G']);
  assert.equal(new Set(chamar('GET', '/api/produtos?q=Vestido Floral').corpo.map((p) => p.modelo)).size, 3);

  // Site: três peças separadas, cada uma com a sua foto (só a B tem).
  const { dados } = catalogoSite.montarDados(db, chamar('GET', '/api/config').corpo);
  const floral = dados.pecas.filter((p) => p.nome === 'Vestido Floral');
  assert.equal(floral.length, 3);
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
  // Cria com nomes diferentes e põe o mesmo nome direto no banco, como ficou nas lojas que já tinham cadastrado.
  const v1 = P({ nome: 'Vestido Floral 1', categoria: 'Vestidos', tamanho: 'P', cor: 'Rosa' });
  const v2 = P({ nome: 'Vestido Floral 2', categoria: 'Vestidos', tamanho: 'M', cor: 'Rosa' }); // outro tamanho: mesma roupa
  const v3 = P({ nome: 'Vestido Floral 3', categoria: 'Vestidos', tamanho: 'M', cor: 'Rosa' }); // M Rosa de novo: outra roupa
  const v4 = P({ nome: 'Vestido Floral 4', categoria: 'Infantil', tamanho: 'G', cor: 'Rosa' }); // outra categoria: outra roupa
  const b1 = P({ nome: 'Blusa', tamanho: 'P' });
  db.prepare(`UPDATE produtos SET nome = 'Vestido Floral' WHERE nome LIKE 'Vestido Floral %'`).run();
  db.prepare(`UPDATE produtos SET nome = 'vestido floral ' WHERE id = ?`).run(v2.id);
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

test('roupas já cadastradas com o mesmo nome em outro momento e com outro preço: separadas ao atualizar', () => {
  const { chamar, db } = novaApi();
  const G = (c) => chamar('POST', '/api/produtos/grade', c).corpo;
  // O caso da loja: um vestido cadastrado (P e M), depois OUTRO vestido com o mesmo nome (G, outro preço),
  // e mais tarde o GG do primeiro (mesmo preço e categoria: "mais tamanhos" da mesma roupa).
  const a = G({ nome: 'Vestido Floral A', categoria: 'Vestidos', preco_venda: 15990, variantes: [{ tamanho: 'P', quantidade: 1 }, { tamanho: 'M', quantidade: 1 }] });
  const b = G({ nome: 'Vestido Floral B', categoria: 'Vestidos', preco_venda: 22990, variantes: [{ tamanho: 'G', quantidade: 1 }] });
  const gg = G({ nome: 'Vestido Floral C', categoria: 'Vestidos', preco_venda: 15990, variantes: [{ tamanho: 'GG', quantidade: 1 }] });
  // Como estava no banco: tudo com o mesmo nome e no mesmo modelo (cadastros em horários diferentes).
  db.prepare(`UPDATE produtos SET nome = 'Vestido Floral', modelo = ?`).run(a[0].id);
  db.prepare(`UPDATE produtos SET criado_em = '2026-11-01 10:00:00' WHERE id IN (?, ?)`).run(a[0].id, a[1].id);
  db.prepare(`UPDATE produtos SET criado_em = '2026-11-20 15:30:00' WHERE id = ?`).run(b[0].id);
  db.prepare(`UPDATE produtos SET criado_em = '2026-11-25 09:00:00' WHERE id = ?`).run(gg[0].id);
  separarPorCadastro(db);
  const m = (id) => db.prepare('SELECT modelo FROM produtos WHERE id = ?').get(id).modelo;
  assert.equal(m(a[1].id), m(a[0].id));
  assert.equal(m(gg[0].id), m(a[0].id), 'o GG (mesmo preço e categoria) continua na mesma roupa');
  assert.notEqual(m(b[0].id), m(a[0].id), 'o outro vestido (outro preço) vira roupa à parte');
  assert.equal(m(b[0].id), b[0].id);
  // A tela agrupa por modelo: duas roupas.
  assert.equal(new Set(chamar('GET', '/api/produtos?q=Vestido Floral').corpo.map((p) => p.modelo)).size, 2);
});
