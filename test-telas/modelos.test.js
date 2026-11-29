'use strict';

/**
 * Nome repetido no cadastro: a tela avisa enquanto digita, não deixa salvar e oferece "Adicionar tamanhos ou
 * cores nela". Na ficha, "Separar outra roupa" corrige cadastros antigos e já abre a separada para trocar o nome.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { novoSistema, pular } = require('./ajuda');

const OPC = { skip: pular, timeout: 120000 };

test('produtos: nome repetido avisa e não salva; separar outra roupa pede um nome novo', OPC, async () => {
  const sis = await novoSistema({ largura: 1366, altura: 768 });
  const p = sis.pagina;
  try {
    await p.evaluate(async () => {
      const foto = (cor) => { const c = document.createElement('canvas'); c.width = 30; c.height = 40; const x = c.getContext('2d'); x.fillStyle = cor; x.fillRect(0, 0, 30, 40); return c.toDataURL('image/jpeg', 0.9); };
      const [a] = await U.api('/api/produtos/grade', { metodo: 'POST', corpo: { nome: 'Vestido Floral', categoria: 'Vestidos', preco_venda: 15990,
        variantes: [{ tamanho: 'M', cor: 'Rosa', quantidade: 2 }, { tamanho: 'G', cor: 'Rosa', quantidade: 1 }] } });
      await U.api(`/api/produtos/${a.id}/foto`, { metodo: 'PUT', corpo: { imagem: foto('#f00') } });
    });
    await sis.ir('produtos');

    // Nova peça com o mesmo nome (escrito diferente): aviso na hora e não salva.
    await p.click('#novo');
    await p.waitForSelector('#f-prod');
    await p.fill('#f-prod [name=nome]', 'vestido floral');
    await p.waitForSelector('#cad-nome-aviso:not([hidden])');
    assert.match(await p.textContent('#cad-nome-aviso'), /Já existe uma peça chamada "Vestido Floral"/);
    await p.fill('#f-prod [name=preco_venda]', '199,90');
    await p.locator('#f-prod button[type=submit]').first().click();
    await p.waitForTimeout(600);
    assert.equal(await p.isVisible('#f-prod'), true, 'continua no cadastro');
    assert.equal((await sis.api('/api/produtos?q=Floral')).length, 2, 'nada novo foi gravado');
    // Com outro nome, o aviso some.
    await p.fill('#f-prod [name=nome]', 'Vestido Floral Azul');
    await p.waitForSelector('#cad-nome-aviso', { state: 'hidden' });
    // "Adicionar tamanhos ou cores nela" leva para a roupa que já existe.
    await p.fill('#f-prod [name=nome]', 'Vestido Floral');
    await p.waitForSelector('#cad-nome-aviso:not([hidden])');
    await p.click('[data-nome-acao=adicionar]');
    await p.waitForSelector('text=Adicionar tamanhos/cores — Vestido Floral');
    await p.keyboard.press('Escape');

    // Separar outra roupa (cadastro antigo misturado): o G vira outra roupa e abre para trocar o nome.
    await p.click('[data-modo="modelos"]');
    await p.fill('#q', 'Vestido Floral');
    await p.waitForTimeout(700);
    await p.locator('.pm-foto').first().click();
    await p.waitForSelector('#pf-separar');
    await p.click('#pf-separar');
    await p.locator('.sep-item', { hasText: 'Tam G' }).locator('input').check();
    await p.click('#sep-ok');
    await p.waitForSelector('text=Editar peça');
    await p.fill('#f-prod [name=nome]', 'Vestido Floral Estampado');
    await p.waitForTimeout(500);
    assert.equal(await p.isHidden('#cad-nome-aviso'), true);
    await p.locator('#f-prod button[type=submit]').first().click();
    await p.waitForTimeout(800);
    const lista = await sis.api('/api/produtos?q=Vestido Floral');
    assert.deepEqual(lista.map((x) => x.nome).sort(), ['Vestido Floral', 'Vestido Floral Estampado']);
    assert.notEqual(lista[0].modelo, lista[1].modelo);
    assert.deepEqual(sis.erros, []);
  } finally {
    await sis.fechar();
  }
});
