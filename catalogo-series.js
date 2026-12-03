const TVMAZE = 'https://api.tvmaze.com';
const KITSU = 'https://kitsu.io/api/edge/anime';
const JIKAN = 'https://api.jikan.moe/v4';
const LIMITE_KITSU = 20;

async function leerJSON(url, signal, headers) {
    const limite = AbortSignal.timeout(8000);
    const res = await fetch(url, {
        signal: signal ? AbortSignal.any([signal, limite]) : limite,
        headers,
    });
    if (!res.ok) {
        const error = new Error(`El catálogo respondió con HTTP ${res.status}.`);
        error.status = res.status;
        throw error;
    }
    return res.json();
}

function lista(datos) {
    if (!Array.isArray(datos)) throw new Error('El catálogo devolvió datos incompletos.');
    return datos;
}

async function paginaJikan(texto, pagina, signal) {
    const url = new URL(texto ? `${JIKAN}/anime` : `${JIKAN}/seasons/now`);
    url.searchParams.set('page', pagina);
    if (texto) url.searchParams.set('q', texto);
    const datos = await leerJSON(url, signal);
    return {
        fuente: 'Jikan',
        siguiente: datos.pagination?.has_next_page ? pagina + 1 : null,
        fichas: lista(datos.data).map(item => ({
            id: item.mal_id, titulo: item.title, imagen: item.images?.jpg?.image_url,
            episodios: item.episodes, anio: item.year || item.aired?.prop?.from?.year,
        })),
    };
}

async function paginaKitsu(texto, pagina, signal) {
    const url = new URL(KITSU);
    url.searchParams.set('page[limit]', LIMITE_KITSU);
    url.searchParams.set('page[offset]', (pagina - 1) * LIMITE_KITSU);
    if (texto) {
        url.searchParams.set('filter[text]', texto);
    } else {
        url.searchParams.set('filter[status]', 'current');
        url.searchParams.set('sort', '-startDate');
    }
    const datos = await leerJSON(url, signal, { Accept: 'application/vnd.api+json' });
    return {
        fuente: 'Kitsu',
        siguiente: datos.links?.next ? pagina + 1 : null,
        fichas: lista(datos.data).map(({ id, attributes }) => ({
            id, titulo: attributes.canonicalTitle, imagen: attributes.posterImage?.small,
            episodios: attributes.episodeCount, anio: attributes.startDate?.slice(0, 4),
        })),
    };
}

async function paginaTV(texto, pagina, signal) {
    let series;
    let siguiente = null;
    if (texto) {
        const url = new URL(`${TVMAZE}/search/shows`);
        url.searchParams.set('q', texto);
        series = lista(await leerJSON(url, signal)).map(resultado => resultado.show);
    } else {
        // El índice de TVmaze agrupa 250 IDs por página. La página 0 es la más antigua.
        if (pagina === null) {
            const indice = await leerJSON(`${TVMAZE}/updates/shows`, signal);
            const ultimoId = Object.keys(indice).reduce((max, id) => Math.max(max, Number(id)), 0);
            if (!ultimoId) throw new Error('TVmaze devolvió un índice de series vacío.');
            pagina = Math.floor(ultimoId / 250);
        }
        series = lista(await leerJSON(`${TVMAZE}/shows?page=${pagina}`, signal))
            .sort((a, b) => b.id - a.id);
        siguiente = pagina > 0 ? pagina - 1 : null;
    }
    return {
        fuente: 'TVmaze', siguiente,
        fichas: series.map(item => ({
            id: item.id, titulo: item.name, imagen: item.image?.medium,
            anio: item.premiered?.slice(0, 4),
        })),
    };
}

export async function cargarPagina(fuente, texto, pagina, signal) {
    if (fuente === 'TVmaze') return paginaTV(texto, pagina, signal);
    if (fuente === 'Jikan') {
        try {
            return await paginaJikan(texto, pagina ?? 1, signal);
        } catch (error) {
            // Solo cambiar de proveedor antes de mostrar la primera página.
            if (signal?.aborted || pagina !== null ||
                (error.status && error.status !== 429 && error.status < 500)) throw error;
        }
    }
    return paginaKitsu(texto, pagina ?? 1, signal);
}

export async function prepararImportacion(fuente, ficha, usuario) {
    let temporadas;
    if (fuente === 'TVmaze') {
        const episodios = lista(await leerJSON(`${TVMAZE}/shows/${ficha.id}/episodes`));
        temporadas = {};
        for (const episodio of episodios) {
            if (Number.isInteger(episodio.season) && episodio.season > 0) {
                temporadas[episodio.season] = (temporadas[episodio.season] || 0) + 1;
            }
        }
    } else {
        // Tanto Jikan como Kitsu ya incluyen el conteo en la ficha de la búsqueda.
        temporadas = { 1: ficha.episodios ?? 0 };
    }
    return {
        user_id: usuario, title: ficha.titulo,
        media_type: fuente === 'TVmaze' ? 'Serie' : 'Anime',
        cover_image_url: ficha.imagen || null,
        total_seasons: Math.max(1, ...Object.keys(temporadas).map(Number)),
        total_episodes: temporadas, status: 'pendiente',
    };
}
