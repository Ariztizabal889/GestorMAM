function configurarOrdenBiblioteca(usuario, mostrar, recargar) {
    const selector = document.getElementById('orden-biblioteca');
    const clave = `orden-biblioteca:${usuario}`;

    function restaurar() {
        selector.value = localStorage.getItem(clave) || 'actividad';
        if (!selector.value) selector.value = 'actividad';
    }

    restaurar();
    selector.addEventListener('change', () => {
        localStorage.setItem(clave, selector.value);
        mostrar();
    });
    window.addEventListener('pageshow', evento => {
        // El historial puede restaurar los controles de formulario después de pageshow.
        setTimeout(() => {
            const modoAnterior = selector.value;
            restaurar();
            if (evento.persisted) recargar();
            else if (modoAnterior !== selector.value) mostrar();
        }, 0);
    });
    window.addEventListener('storage', evento => {
        if (evento.key === clave) {
            restaurar();
            recargar();
        }
    });
}

function activarActividadSiCambioCapitulo(usuario, anterior, cambios) {
    if (anterior.media_type !== 'Serie' && anterior.media_type !== 'Anime') return;
    const temporada = Number(anterior.current_season ?? 1);
    const episodio = Number(anterior.current_episode ?? 0);
    if (Number(cambios.current_season ?? temporada) === temporada &&
        Number(cambios.current_episode ?? episodio) === episodio) return;

    localStorage.setItem(`orden-biblioteca:${usuario}`, 'actividad');
    const selector = document.getElementById('orden-biblioteca');
    if (selector) selector.value = 'actividad';
}

function ordenarBiblioteca(items) {
    const modo = document.getElementById('orden-biblioteca').value;
    const fecha = item => Date.parse(item.created_at);
    const porIngreso = modo === 'ingreso-reciente' || modo === 'ingreso-antiguo';
    document.getElementById('aviso-fecha-ingreso').hidden =
        !porIngreso || !items.some(item => !Number.isFinite(fecha(item)));

    // La API ya entrega los registros por actividad, también para las fechas desconocidas o empatadas.
    if (!porIngreso) return items;
    const sentido = modo === 'ingreso-antiguo' ? 1 : -1;
    return [...items].sort((a, b) => {
        const primera = fecha(a);
        const segunda = fecha(b);
        if (!Number.isFinite(primera)) return Number.isFinite(segunda) ? 1 : 0;
        if (!Number.isFinite(segunda)) return -1;
        return sentido * (primera - segunda);
    });
}
