'use strict';

/**
 * Nome repetido no cadastro: a tela avisa, mas deixa cadastrar; as duas roupas aparecem em cartões separados,
 * cada uma com a sua foto, e cada cartão abre a ficha dela. "Separar outra roupa" corrige cadastros antigos.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { novoSistema, pular } = require('./ajuda');

const OPC = { skip: pular, timeout: 120000 };

test('produtos: nome repetido avisa, cadastra e as duas roupas aparecem separadas, cada uma com a sua ficha', OPC, async () => {
  const sis = await novoSistema({ largura: 1366, altura: 768 });
  const p = sis.pagina;
  try {
    const a = await p.evaluate(async () => {
      const foto = (cor) => { const c = document.createElement('canvas'); c.width = 30; c.height = 40; const x = c.getContext('2d'); x.fillStyle = cor; x.fillRect(0, 0, 30, 40); return c.toDataURL('image/jpeg', 0.9); };
      const [x] = await U.api('/api/produtos/grade', { metodo: 'POST', corpo: { nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 15990,
        variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 2 }] } });
      await U.api(`/api/produtos/${x.id}/foto`, { metodo: 'PUT', corpo: { imagem: foto('#f00') } });
      return x;
    });
    await sis.ir('produtos');

    // Nova peça com o mesmo nome: aparece o aviso, mas dá para cadastrar.
    await p.click('#novo');
    await p.waitForSelector('#f-prod');
    await p.fill('#f-prod [name=nome]', 'vestido floral');
    await p.waitForSelector('#cad-nome-aviso:not([hidden])');
    assert.match(await p.textContent('#cad-nome-aviso'), /Já existe uma peça chamada "Vestido Floral"[\s\S]*outra roupa[\s\S]*pode cadastrar/);
    await p.fill('#f-prod [name=preco_venda]', '229,90');
    await p.fill('#ge-tam-novo', 'G');
    await p.press('#ge-tam-novo', 'Enter');
    await p.evaluate(() => { const i = document.querySelector('.ge-qtd'); i.value = 3; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.click('#f-prod .fp-rodape .btn-primario');
    await p.waitForTimeout(1000);
    const lista = await sis.api('/api/produtos?q=Floral');
    assert.equal(lista.length, 2, 'cadastrou a segunda roupa');
    assert.notEqual(lista[0].modelo, lista[1].modelo);
    const b = lista.find((x) => x.id !== a.id);

    // Dois cartões, cada um com a sua foto/estoque, e cada um abre a sua ficha.
    await p.click('[data-modo="modelos"]');
    await p.fill('#q', 'Vestido Floral');
    await p.waitForTimeout(700);
    const cartoes = p.locator('.pm');
    assert.equal(await cartoes.count(), 2);
    for (const [preco, estoque, temFoto] of [['159,90', '2', true], ['229,90', '3', false]]) {
      const c = cartoes.filter({ hasText: preco });
      assert.equal((await c.locator('.pm-estoque b').textContent()).trim(), estoque);
      assert.equal(await c.locator(`.pm-foto img[src*="/api/produtos/${a.id}/foto"]`).count(), temFoto ? 1 : 0);
      await c.locator('.pm-nome').click();
      await p.waitForSelector('.modal-ficha-produto');
      assert.match(await p.textContent('.pf-preco'), new RegExp(preco));
      await p.keyboard.press('Escape');
      await p.waitForTimeout(300);
    }
    assert.ok(b);

    // "Adicionar tamanhos ou cores nela" leva para a roupa que já existe.
    await p.click('#novo');
    await p.fill('#f-prod [name=nome]', 'Vestido Floral');
    await p.waitForSelector('#cad-nome-aviso:not([hidden])');
    await p.click('[data-nome-acao=adicionar]');
    await p.waitForSelector('text=Adicionar tamanhos/cores — Vestido Floral');
    assert.deepEqual(sis.erros, []);
  } finally {
    await sis.fechar();
  }
});
