'use strict';

/**
 * Cada roupa tem o seu nome e o seu modelo: o cadastro não aceita o nome de outra roupa (foto de uma, ficha
 * da outra). Tamanhos e cores da mesma roupa continuam juntos; cadastros antigos com nome repetido são separados.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { novaApi } = require('./ajuda');
const { separarModelosAntigos } = require('../src/db');
const catalogoSite = require('../src/catalogo-site');

test('nome repetido: o cadastro avisa e não deixa gravar outra roupa com o nome de uma que já existe', () => {
  const { chamar, db } = novaApi();
  const G = (c) => chamar('POST', '/api/produtos/grade', c);
  const a = G({ nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 15990, variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 2 }] });
  assert.equal(a.status, 200);
  const [va] = a.corpo;
  // A tela pergunta enquanto a pessoa digita (sem diferença de maiúsculas, acentos e espaços).
  assert.equal(chamar('GET', '/api/produtos/nome?nome=vestido  florál').corpo.livre, false);
  assert.equal(chamar('GET', '/api/produtos/nome?nome=vestido  florál').corpo.produto.id, va.id);
  assert.equal(chamar('GET', '/api/produtos/nome?nome=Vestido Floral Azul').corpo.livre, true);
  assert.equal(chamar('GET', `/api/produtos/nome?nome=Vestido Floral&modelo=${va.modelo}`).corpo.livre, true, 'a própria roupa não conta');

  // Outra roupa com o mesmo nome: recusado, com a explicação.
  const b = G({ nome: ' vestido FLORAL ', categoria: 'Vestidos', preco_venda: 22990, variantes: [{ tamanho: 'G', cor: 'Azul', quantidade: 1 }] });
  assert.equal(b.status, 409);
  assert.match(b.corpo.erro, /Já existe uma peça chamada "Vestido Floral".*outro nome/);
  assert.equal(chamar('POST', '/api/produtos', { nome: 'Vestido Floral', preco_venda: 9990 }).status, 409);
  assert.equal(chamar('GET', '/api/produtos?q=Floral').corpo.length, 1, 'nada foi gravado');

  // Com outro nome, vira outra roupa, com o seu modelo.
  const c = G({ nome: 'Vestido Floral Azul', preco_venda: 22990, variantes: [{ tamanho: 'G', cor: 'Azul', quantidade: 1 }] });
  assert.equal(c.status, 200);
  assert.notEqual(c.corpo[0].modelo, va.modelo);
  // Mais tamanhos na mesma roupa (com o modelo dela): o nome é o dela, pode.
  const mais = G({ nome: 'Vestido Floral', preco_venda: 15990, modelo: va.modelo, variantes: [{ tamanho: 'G', cor: 'Rosa', quantidade: 1 }] });
  assert.equal(mais.status, 200, JSON.stringify(mais.corpo));
  assert.equal(mais.corpo[0].modelo, va.modelo);
  assert.equal(G({ nome: 'Vestido Floral', modelo: va.modelo, variantes: [{ tamanho: 'M', cor: 'rosa' }] }).status, 409, 'tamanho e cor que ela já tem');

  // Editar: trocar para o nome de outra roupa não pode; mudar só maiúsculas da própria, ou outros campos, pode.
  const azul = c.corpo[0];
  assert.equal(chamar('PUT', `/api/produtos/${azul.id}`, { nome: 'vestido floral' }).status, 409);
  assert.equal(chamar('PUT', `/api/produtos/${azul.id}`, { nome: 'VESTIDO FLORAL AZUL', preco_venda: 21990 }).status, 200);
  assert.equal(chamar('PUT', `/api/produtos/${va.id}`, { preco_venda: 14990 }).status, 200);
  // Peça inativa também segura o nome (para não confundir quando voltar).
  chamar('PUT', `/api/produtos/${azul.id}`, { ativo: false });
  assert.match(chamar('POST', '/api/produtos', { nome: 'Vestido Floral Azul' }).corpo.erro, /\(inativa\)/);

  // Grade e site: cada roupa com as suas peças.
  assert.equal(chamar('GET', `/api/produtos/grade?modelo=${va.modelo}`).corpo.total, 3);
  const { dados } = catalogoSite.montarDados(db, chamar('GET', '/api/config').corpo);
  assert.equal(dados.pecas.filter((p) => p.nome === 'Vestido Floral').length, 1);
});

test('cadastros antigos: junta tamanhos da mesma roupa e separa o que é claramente outra; dá para separar na mão', () => {
  const { chamar, db } = novaApi();
  const P = (c) => chamar('POST', '/api/produtos', c).corpo;
  // Hoje o cadastro não aceita nomes repetidos; antes aceitava. Cria com nomes diferentes e põe o mesmo nome
  // direto no banco, como ficou nas lojas que já tinham cadastrado assim.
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
