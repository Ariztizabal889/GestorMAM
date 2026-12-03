const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const codigo = fs.readFileSync(path.join(__dirname, '../orden-biblioteca.js'), 'utf8');

test('panel, biblioteca y detalle cargan el código compartido y sus scripts son válidos', () => {
    for (const pagina of ['index.html', 'biblioteca.html', 'detalle.html']) {
        const html = fs.readFileSync(path.join(__dirname, '..', pagina), 'utf8');
        assert.ok(html.includes('<script src="orden-biblioteca.js"></script>'));
        for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
            new vm.Script(script, { filename: pagina });
        }
    }
});

function pagina(almacenamiento = new Map()) {
    const eventos = {};
    const selector = { value: 'actividad', addEventListener: (tipo, fn) => { eventos[tipo] = fn; } };
    const aviso = {};
    const contexto = vm.createContext({
        document: { getElementById: id => id === 'orden-biblioteca' ? selector : aviso },
        setTimeout: fn => fn(),
        window: { addEventListener: (tipo, fn) => { eventos[tipo] = fn; } },
        localStorage: { getItem: clave => almacenamiento.get(clave), setItem: (clave, valor) => almacenamiento.set(clave, valor) }
    });
    vm.runInContext(codigo, contexto);
    return { eventos, selector, aviso, contexto };
}

test('los dos órdenes de ingreso conservan las fechas desconocidas al final y la lista original', () => {
    const { contexto, selector, aviso } = pagina();
    const actividad = [
        { id: 'antigua', created_at: '2024-01-01T12:00:00Z' }, { id: 'sin-fecha', created_at: null },
        { id: 'nueva', created_at: '2025-01-01T09:00:00-05:00' }, { id: 'sin-columna' }
    ];
    assert.equal(contexto.ordenarBiblioteca(actividad), actividad);
    assert.equal(aviso.hidden, true);
    for (const [modo, conocidos] of [['ingreso-antiguo', ['antigua', 'nueva']], ['ingreso-reciente', ['nueva', 'antigua']]]) {
        selector.value = modo;
        const resultado = contexto.ordenarBiblioteca(actividad);
        assert.deepEqual(Array.from(resultado, item => item.id), [...conocidos, 'sin-fecha', 'sin-columna']);
        assert.equal(aviso.hidden, false);
        assert.equal(actividad[0].id, 'antigua');
    }
});

test('cada usuario conserva su selección y volver a la página restaura la preferencia y recarga', () => {
    const almacenamiento = new Map();
    const panel = pagina(almacenamiento);
    let mostradas = 0;
    let recargas = 0;
    panel.contexto.configurarOrdenBiblioteca('ana', () => ++mostradas, () => ++recargas);
    panel.selector.value = 'ingreso-reciente';
    panel.eventos.change();
    assert.equal(mostradas, 1);
    const biblioteca = pagina(almacenamiento);
    biblioteca.contexto.configurarOrdenBiblioteca('ana', () => {}, () => {});
    assert.equal(biblioteca.selector.value, 'ingreso-reciente');
    biblioteca.selector.value = 'ingreso-antiguo';
    biblioteca.eventos.change();
    panel.eventos.pageshow({ persisted: false });
    assert.equal(recargas, 0);
    assert.equal(mostradas, 2);
    assert.equal(panel.selector.value, 'ingreso-antiguo');
    panel.eventos.pageshow({ persisted: true });
    assert.equal(panel.selector.value, 'ingreso-antiguo');
    assert.equal(recargas, 1);
    const otra = pagina(almacenamiento);
    otra.contexto.configurarOrdenBiblioteca('otra', () => {}, () => {});
    assert.equal(otra.selector.value, 'actividad');
});

test('solo un cambio real de episodio o temporada activa la actividad del usuario que guarda', () => {
    const almacenamiento = new Map([['orden-biblioteca:ana', 'ingreso-antiguo'], ['orden-biblioteca:luis', 'ingreso-reciente']]);
    const { contexto, selector } = pagina(almacenamiento);
    contexto.configurarOrdenBiblioteca('ana', () => {}, () => {});
    const guardar = contexto.activarActividadSiCambioCapitulo;
    const ficha = { media_type: 'Anime', current_season: 1, current_episode: 3 };
    guardar('ana', ficha, { title: 'Nuevo título' });
    guardar('ana', ficha, { current_season: '1', current_episode: '3' });
    guardar('ana', { ...ficha, media_type: 'Libro' }, { current_episode: 4 });
    assert.equal(almacenamiento.get('orden-biblioteca:ana'), 'ingreso-antiguo');
    guardar('ana', ficha, { current_episode: 4 });
    assert.equal(almacenamiento.get('orden-biblioteca:ana'), 'actividad');
    assert.equal(selector.value, 'actividad');
    almacenamiento.set('orden-biblioteca:ana', 'ingreso-reciente');
    guardar('ana', ficha, { current_season: 2, current_episode: 3 });
    assert.equal(almacenamiento.get('orden-biblioteca:ana'), 'actividad');
    assert.equal(almacenamiento.get('orden-biblioteca:luis'), 'ingreso-reciente');
});
