'use strict';

/**
 * Produtos com o mesmo nome: cada roupa no seu cartão, com a sua foto; clicar abre a ficha dela (e não a
 * da outra). Na ficha, "Separar outra roupa" corrige cadastros antigos que ficaram juntos.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { novoSistema, pular } = require('./ajuda');

const OPC = { skip: pular, timeout: 120000 };

test('produtos: duas roupas com o mesmo nome ficam em cartões separados e cada uma abre a sua ficha', OPC, async () => {
  const sis = await novoSistema({ largura: 1366, altura: 768 });
  const p = sis.pagina;
  try {
    const ids = await p.evaluate(async () => {
      const foto = (cor) => { const c = document.createElement('canvas'); c.width = 30; c.height = 40; const x = c.getContext('2d'); x.fillStyle = cor; x.fillRect(0, 0, 30, 40); return c.toDataURL('image/jpeg', 0.9); };
      const G = (c) => U.api('/api/produtos/grade', { metodo: 'POST', corpo: c });
      const [a] = await G({ nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 15990, variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 2 }] });
      const [b] = await G({ nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 22990, variantes: [{ tamanho: 'M', cor: 'Azul', quantidade: 1 }, { tamanho: 'G', cor: 'Azul', quantidade: 3 }] });
      await U.api(`/api/produtos/${a.id}/foto`, { metodo: 'PUT', corpo: { imagem: foto('#f00') } });
      await U.api(`/api/produtos/${b.id}/foto`, { metodo: 'PUT', corpo: { imagem: foto('#00f') } });
      return { a: a.id, b: b.id };
    });
    await sis.ir('produtos');
    await p.click('[data-modo="modelos"]');
    await p.fill('#q', 'Vestido Floral');
    await p.waitForTimeout(700);
    const cartoes = p.locator('.pm');
    assert.equal(await cartoes.count(), 2, 'um cartão para cada roupa');
    // Cada cartão com a sua foto e o seu preço; clicar na foto abre a ficha da mesma roupa.
    for (const [preco, id, estoque] of [['159,90', ids.a, '2'], ['229,90', ids.b, '4']]) {
      const c = cartoes.filter({ hasText: preco });
      assert.match(await c.locator('.pm-foto img').getAttribute('src'), new RegExp(`/api/produtos/${id}/foto`));
      assert.equal((await c.locator('.pm-estoque b').textContent()).trim(), estoque);
      await c.locator('.pm-foto').click();
      await p.waitForSelector('.modal-ficha-produto');
      assert.match(await p.textContent('.pf-preco'), new RegExp(preco));
      assert.match(await p.getAttribute('.pf-foto img', 'src'), new RegExp(`/api/produtos/${id}/foto`));
      await p.keyboard.press('Escape');
      await p.waitForTimeout(300);
    }

    // Separar outra roupa: a roupa azul tem M e G; o G vira uma roupa à parte.
    await cartoes.filter({ hasText: '229,90' }).locator('.pm-foto').click();
    await p.waitForSelector('#pf-separar');
    await p.click('#pf-separar');
    const itens = p.locator('.sep-item');
    assert.equal(await itens.count(), 2);
    await itens.filter({ hasText: 'Tam G' }).locator('input').check();
    await p.click('#sep-ok');
    await p.waitForTimeout(800);
    assert.equal(await p.locator('.pm').count(), 3);
    assert.deepEqual(sis.erros, []);
  } finally {
    await sis.fechar();
  }
});
