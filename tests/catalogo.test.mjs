import assert from 'node:assert/strict';
import test from 'node:test';
import { cargarPagina, prepararImportacion } from '../catalogo-series.js';

function simular(t, responder) {
    const consultas = [];
    t.mock.method(globalThis, 'fetch', async (entrada, opciones) => {
        const url = new URL(entrada);
        consultas.push(url);
        return responder(url, opciones);
    });
    return consultas;
}

test('un 429 de Jikan con cuerpo no JSON usa Kitsu y conserva ese catálogo al paginar', async t => {
    const consultas = simular(t, url => {
        if (url.host === 'api.jikan.moe') return new Response('Ocupado', { status: 429 });
        assert.equal(url.searchParams.get('filter[text]'), "Série d'été");
        const offset = url.searchParams.get('page[offset]');
        return Response.json({
            data: [{ id: '3', attributes: { canonicalTitle: "Série d'été", episodeCount: 26 } }],
            links: { next: offset === '0' ? '/siguiente' : null },
        });
    });
    const primera = await cargarPagina('Jikan', "Série d'été", null);
    const segunda = await cargarPagina(primera.fuente, "Série d'été", primera.siguiente);
    assert.equal(primera.fuente, 'Kitsu');
    assert.equal(segunda.siguiente, null);
    assert.deepEqual(consultas.map(url => url.searchParams.get('page[offset]')), [null, '0', '20']);
    const datos = await prepararImportacion(primera.fuente, primera.fichas[0], 'usuario');
    assert.equal(datos.title, "Série d'été");
    assert.deepEqual(datos.total_episodes, { 1: 26 });
    assert.equal(consultas.length, 3);
});

test('el catálogo inicial muestra la temporada actual y usa la paginación de Jikan', async t => {
    const consultas = simular(t, url => {
        assert.equal(url.pathname, '/v4/seasons/now');
        return Response.json({
            data: [{ mal_id: 4, title: 'Serie sin portada', episodes: null }],
            pagination: { has_next_page: url.searchParams.get('page') === '1' },
        });
    });
    const primera = await cargarPagina('Jikan', '', null);
    const segunda = await cargarPagina('Jikan', '', primera.siguiente);
    assert.equal(segunda.siguiente, null);
    const datos = await prepararImportacion('Jikan', segunda.fichas[0], 'usuario');
    assert.equal(datos.cover_image_url, null);
    assert.deepEqual(datos.total_episodes, { 1: 0 });
    assert.equal(consultas.length, 2);
});

test('un fallo en la segunda página permite reintentar la misma página de Jikan', async t => {
    const consultas = simular(t, () => consultas.length === 1
        ? new Response('', { status: 503 })
        : Response.json({ data: [], pagination: { has_next_page: false } }));
    await assert.rejects(cargarPagina('Jikan', 'anime', 2), { status: 503 });
    assert.equal((await cargarPagina('Jikan', 'anime', 2)).siguiente, null);
    assert.deepEqual(consultas.map(url => [url.host, url.searchParams.get('page')]),
        [['api.jikan.moe', '2'], ['api.jikan.moe', '2']]);
});

test('cancelar o recibir un error de consulta no inicia una búsqueda en otro proveedor', async t => {
    const consultas = simular(t, (url, { signal }) => {
        signal.throwIfAborted();
        return new Response('', { status: 400 });
    });
    await assert.rejects(cargarPagina('Jikan', 'serie', null, AbortSignal.abort()), { name: 'AbortError' });
    await assert.rejects(cargarPagina('Jikan', 'serie', null), { status: 400 });
    assert.ok(consultas.every(url => url.host === 'api.jikan.moe'));
});

test('TVmaze empieza por las incorporaciones recientes y permite llegar hasta la página cero', async t => {
    const consultas = simular(t, url => {
        if (url.pathname === '/updates/shows') return Response.json({ 2: 100, 251: 400, 252: 300 });
        return Response.json(url.searchParams.get('page') === '1'
            ? [{ id: 251, name: 'Primera' }, { id: 252, name: 'Segunda' }]
            : [{ id: 2, name: 'Anterior' }]);
    });
    const primera = await cargarPagina('TVmaze', '', null);
    assert.deepEqual(primera.fichas.map(ficha => ficha.titulo), ['Segunda', 'Primera']);
    assert.equal(primera.siguiente, 0);
    const ultima = await cargarPagina('TVmaze', '', primera.siguiente);
    assert.equal(ultima.siguiente, null);
    assert.deepEqual(consultas.map(url => url.search), ['', '?page=1', '?page=0']);
});

test('la búsqueda de TVmaze termina en una página y conserva el total por temporada al importar', async t => {
    const consultas = simular(t, url => {
        if (url.pathname.endsWith('/episodes')) {
            return Response.json([{ season: 1 }, { season: 1 }, { season: 2 }]);
        }
        assert.equal(url.searchParams.get('q'), 'A & B');
        return Response.json([{ show: { id: 8, name: 'A & B', premiered: '2020-05-09' } }]);
    });
    const pagina = await cargarPagina('TVmaze', 'A & B', null);
    assert.equal(pagina.siguiente, null);
    assert.equal(pagina.fichas[0].anio, '2020');
    const datos = await prepararImportacion('TVmaze', pagina.fichas[0], 'usuario');
    assert.deepEqual(datos.total_episodes, { 1: 2, 2: 1 });
    assert.equal(datos.total_seasons, 2);
    assert.equal(consultas[1].pathname, '/shows/8/episodes');
});

test('si faltan los episodios de TVmaze se informa el error antes de guardar', async t => {
    simular(t, () => Response.json({ error: 'incompleto' }));
    await assert.rejects(prepararImportacion('TVmaze', { id: 2 }, 'usuario'), /datos incompletos/);
});
