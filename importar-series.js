import { cargarPagina, prepararImportacion } from './catalogo-series.js';

const tabla = document.querySelector('#tabla-body');
const plantilla = document.querySelector('#fila-serie');
const entrada = document.querySelector('#input-q');
const estado = document.querySelector('#loader-text');
const accion = document.querySelector('#cargar-mas');
const enlaceFuente = document.querySelector('#fuente');
const sitios = { Jikan: 'https://jikan.moe/', Kitsu: 'https://kitsu.io/', TVmaze: 'https://www.tvmaze.com/' };
let modo = 'anime';
let busqueda;
let reintentarJikanDesde = 0;

async function importar(fuente, ficha, boton, aviso) {
    const usuario = localStorage.getItem('user_id');
    if (!usuario) {
        window.location.assign('login.html');
        return;
    }
    boton.disabled = true;
    boton.textContent = 'Añadiendo…';
    aviso.textContent = '';
    let guardando = false;
    try {
        const datos = await prepararImportacion(fuente, ficha, usuario);
        guardando = true;
        const res = await fetch('https://gestormam.onrender.com/media/', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(datos), signal: AbortSignal.timeout(90000),
        });
        if (!res.ok) {
            const error = new Error('No se pudo guardar');
            error.status = res.status;
            throw error;
        }
        boton.textContent = '¡Añadido!';
        boton.classList.replace('bg-blue-600', 'bg-green-500');
    } catch (error) {
        const motivo = error.status ? ` (HTTP ${error.status})` : '';
        aviso.textContent = guardando ? `No se pudo guardar${motivo}.` : `No se pudieron cargar los episodios${motivo}.`;
        if (guardando && !error.status) aviso.textContent = 'No se pudo confirmar el guardado. Comprueba tu biblioteca antes de reintentar.';
        boton.textContent = 'Reintentar';
        boton.disabled = false;
    }
}

function mostrarFichas(fichas, fuente) {
    const filas = document.createDocumentFragment();
    for (const ficha of fichas) {
        const fila = plantilla.content.cloneNode(true);
        fila.querySelector('[data-titulo]').textContent = ficha.titulo;
        fila.querySelector('[data-episodios]').textContent = ficha.episodios ?? '—';
        fila.querySelector('[data-anio]').textContent = ficha.anio || '—';
        const imagen = fila.querySelector('img');
        if (ficha.imagen) imagen.src = ficha.imagen;
        else imagen.hidden = true;
        const boton = fila.querySelector('button');
        const aviso = fila.querySelector('[role="status"]');
        boton.addEventListener('click', () => importar(fuente, ficha, boton, aviso));
        filas.appendChild(fila);
    }
    tabla.appendChild(filas);
}

async function cargar() {
    const actual = busqueda;
    if (actual.cargando || actual.fin) return;
    actual.cargando = true;
    actual.error = false;
    accion.hidden = true;
    estado.textContent = 'Buscando…';
    try {
        const datos = await cargarPagina(actual.fuente, actual.texto, actual.pagina, actual.control.signal);
        if (actual !== busqueda) return;
        mostrarFichas(datos.fichas, datos.fuente);
        if (actual.fuente === 'Jikan' && datos.fuente === 'Kitsu') reintentarJikanDesde = Date.now() + 60000;
        actual.fuente = datos.fuente;
        actual.pagina = datos.siguiente;
        actual.fin = datos.siguiente === null;
        enlaceFuente.textContent = datos.fuente;
        enlaceFuente.href = sitios[datos.fuente];
        enlaceFuente.hidden = false;
        estado.textContent = !tabla.rows.length ? 'Sin resultados.' : actual.fin ? 'Fin de los resultados.' : '';
        accion.textContent = 'Cargar más';
        accion.hidden = actual.fin;
    } catch (error) {
        if (actual !== busqueda) return;
        actual.error = true;
        if (actual.pagina === null && actual.fuente === 'Kitsu') {
            reintentarJikanDesde = 0;
            actual.fuente = 'Jikan';
        }
        estado.textContent = error.status === 429 ? 'El catálogo ha limitado las consultas. Espera un momento.'
            : 'No se pudo cargar esta página del catálogo.';
        accion.textContent = 'Reintentar';
        accion.hidden = false;
    } finally {
        actual.cargando = false;
    }
}

function iniciarBusqueda() {
    busqueda?.control.abort();
    const anime = Date.now() < reintentarJikanDesde ? 'Kitsu' : 'Jikan';
    busqueda = {
        fuente: modo === 'anime' ? anime : 'TVmaze', texto: entrada.value.trim(),
        pagina: null, control: new AbortController(),
    };
    tabla.replaceChildren();
    enlaceFuente.hidden = true;
    cargar();
}

function cambiarModo(nuevo) {
    modo = nuevo;
    entrada.value = '';
    for (const boton of document.querySelectorAll('[data-modo]')) {
        const activo = boton.dataset.modo === modo;
        boton.setAttribute('aria-pressed', String(activo));
        boton.classList.toggle('bg-blue-600', activo);
        boton.classList.toggle('text-white', activo);
        boton.classList.toggle('text-slate-500', !activo);
    }
    iniciarBusqueda();
}

document.querySelectorAll('[data-modo]').forEach(boton => {
    boton.addEventListener('click', () => cambiarModo(boton.dataset.modo));
});
document.querySelector('#buscar').addEventListener('submit', evento => {
    evento.preventDefault();
    iniciarBusqueda();
});
accion.addEventListener('click', cargar);
window.addEventListener('scroll', () => {
    if (!busqueda.error && window.innerHeight + window.scrollY >= document.body.offsetHeight - 500) cargar();
}, { passive: true });
if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark');
cambiarModo(modo);
