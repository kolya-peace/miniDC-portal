(() => {
    const diagram = document.getElementById('map-diagram');
    if (!diagram) return;
    const layer = diagram.querySelector('.map-lines');
    const viewport = document.getElementById('map-viewport');
    const shell = document.getElementById('map-shell');
    const toolbar = [...document.querySelectorAll('[data-map-action]')];
    const panzoom = typeof Panzoom === 'function' ? Panzoom(diagram, {
        maxScale: 3, minScale: 0.1, canvas: true, excludeClass: 'panzoom-exclude'
    }) : null;
    if (!panzoom) {
        viewport.style.overflow = 'auto';
        console.warn('Panzoom не найден: схема доступна с прокруткой.');
    }

    const cards = [...diagram.querySelectorAll('.map-card')];
    const filters = [...document.querySelectorAll('.bridge-filters button')];
    const actions = [...document.querySelectorAll('.map-actions button')];
    const status = document.querySelector('.map-status');
    const links = JSON.parse(document.getElementById('map-external-links').textContent);
    const namespace = 'http://www.w3.org/2000/svg';
    let selected = 'all';
    let frame = null;

    function redraw() {
        frame = null;
        layer.replaceChildren();
        const box = diagram.getBoundingClientRect();
        const scale = panzoom ? panzoom.getScale() : 1;
        layer.setAttribute('viewBox', `0 0 ${diagram.offsetWidth} ${diagram.offsetHeight}`);
        const groups = new Map(), positions = new Map();
        for (const card of cards) {
            if (card.hidden) continue;
            const rect = card.getBoundingClientRect();
            const point = {x: (rect.left + rect.width / 2 - box.left) / scale, y: (rect.top + rect.height / 2 - box.top) / scale, top: (rect.top - box.top) / scale, width: rect.width / scale, height: rect.height / scale};
            positions.set(card.dataset.itemId, point);
            const seen = new Set();
            for (const port of card.querySelectorAll('[data-bridge-id]')) {
                const id = port.dataset.bridgeId;
                if (seen.has(id)) continue;
                seen.add(id);
                if (!groups.has(id)) groups.set(id, {color: getComputedStyle(port).getPropertyValue('--marker').trim(), points: []});
                groups.get(id).points.push(point);
            }
        }
        // Пересечение луча из центра карточки с её прямоугольной границей.
        function edgePoint(card, target) {
            if (!card.width || !card.height) return card; // Вспомогательный узел звезды.
            const dx = target.x - card.x, dy = target.y - card.y;
            if (!dx && !dy) return {x: card.x, y: card.y};
            const ratio = Math.min(dx ? card.width / 2 / Math.abs(dx) : Infinity,
                                   dy ? card.height / 2 / Math.abs(dy) : Infinity);
            return {x: card.x + dx * ratio, y: card.y + dy * ratio};
        }
        function line(a, b, color, dim, external = false) {
            const start = edgePoint(a, b), end = edgePoint(b, a);
            const el = document.createElementNS(namespace, 'line');
            for (const [k,v] of Object.entries({x1:start.x, y1:start.y, x2:end.x, y2:end.y})) el.setAttribute(k, v);
            if (color) el.setAttribute('stroke', color);
            el.classList.add('map-line');
            if (dim) el.classList.add('dim');
            if (external) el.classList.add('external');
            layer.append(el);
        }
        for (const [id, group] of groups) {
            const points = group.points, dim = selected !== 'all' && selected !== id;
            if (points.length === 2) line(points[0], points[1], group.color, dim);
            if (points.length >= 3) {
                const hub = {x: points.reduce((v,p) => v+p.x, 0)/points.length, y: Math.max(12, Math.min(...points.map(p => p.top)) - 18)};
                for (const point of points) line(point, hub, group.color, dim);
                const circle = document.createElementNS(namespace, 'circle');
                for (const [k,v] of Object.entries({cx:hub.x,cy:hub.y,r:5,fill:group.color})) circle.setAttribute(k, v);
                circle.classList.add('map-junction');
                if (dim) circle.classList.add('dim');
                layer.append(circle);
            }
        }
        // Внешние связи задаются явно в админке и не предполагаются автоматически.
        for (const link of links) {
            const a = positions.get(link.from), b = positions.get(link.to);
            if (!a || !b) continue;
            line(a, b, null, selected !== 'all', true);
            const label = document.createElementNS(namespace, 'text');
            label.setAttribute('x', (edgePoint(a,b).x+edgePoint(b,a).x)/2); label.setAttribute('y', (edgePoint(a,b).y+edgePoint(b,a).y)/2 - 7);
            label.setAttribute('text-anchor', 'middle'); label.classList.add('map-line-label');
            label.textContent = link.label; // Не интерпретируем данные из админки как HTML.
            layer.append(label);
        }
    }
    function schedule() { if (frame === null) frame = requestAnimationFrame(redraw); }
    function applyFilter(id) {
        selected = id;
        for (const filter of filters) filter.setAttribute('aria-pressed', String(filter.dataset.filter === id));
        let count = 0;
        for (const card of cards) {
            const ports = [...card.querySelectorAll('[data-bridge-id]')];
            card.hidden = id !== 'all' && !ports.some(port => port.dataset.bridgeId === id);
            for (const port of ports) port.classList.toggle('dim', id !== 'all' && port.dataset.bridgeId !== id);
            if (!card.hidden) count++;
        }
        // Пустые визуальные области временно скрываются, чтобы не оставлять пустые колонки.
        for (const group of diagram.querySelectorAll('.map-group')) group.hidden = ![...group.querySelectorAll('.map-card')].some(card => !card.hidden);
        for (const level of diagram.querySelectorAll('.map-level')) level.hidden = ![...level.querySelectorAll('.map-card')].some(card => !card.hidden);
        status.textContent = id === 'all' ? '' : `Показано объектов: ${count}. Внешние объекты без выбранного bridge скрыты.`;
        schedule();
    }
    for (const filter of filters) { filter.hidden = false; filter.addEventListener('click', () => applyFilter(filter.dataset.filter)); }
    for (const action of actions) { action.hidden = false; action.addEventListener('click', () => { for (const card of cards) if (!card.hidden) card.querySelector('details').open = action.dataset.action === 'open'; schedule(); }); }
    diagram.addEventListener('toggle', schedule, true);
    window.addEventListener('resize', schedule);
    if ('ResizeObserver' in window) {
        const observer = new ResizeObserver(schedule);
        observer.observe(diagram);
        observer.observe(viewport);
        for (const element of diagram.querySelectorAll('.map-group, .map-card')) observer.observe(element);
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    // Показываем управление после подключения Panzoom. Без библиотеки остаётся прокрутка.
    if (panzoom) {
        for (const button of toolbar) button.hidden = false;
        const control = action => document.querySelector(`[data-map-action="${action}"]`);
        function fit() {
            const width = diagram.offsetWidth, height = diagram.offsetHeight;
            if (!width || !height) return;
            const zoom = Math.max(0.1, Math.min(1, (viewport.clientWidth - 32) / width, (viewport.clientHeight - 32) / height));
            panzoom.zoom(zoom, {animate: false});
            requestAnimationFrame(() => {
                const v = viewport.getBoundingClientRect(), d = diagram.getBoundingClientRect();
                const old = panzoom.getPan();
                panzoom.pan(old.x + ((v.left + v.width/2) - (d.left + d.width/2)) / zoom,
                            old.y + ((v.top + v.height/2) - (d.top + d.height/2)) / zoom,
                            {animate: false});
                schedule();
            });
        }
        control('zoom-in').addEventListener('click', () => panzoom.zoomIn());
        control('zoom-out').addEventListener('click', () => panzoom.zoomOut());
        control('fit').addEventListener('click', fit);
        control('fullscreen').addEventListener('click', async () => {
            if (document.fullscreenElement === shell) {
                await document.exitFullscreen();
            } else if (shell.classList.contains('is-expanded')) {
                shell.classList.remove('is-expanded');
                control('fullscreen').textContent = 'На весь экран';
                requestAnimationFrame(fit);
            } else {
                try {
                    if (!shell.requestFullscreen) throw new Error('Fullscreen недоступен');
                    await shell.requestFullscreen();
                } catch (_) {
                    shell.classList.add('is-expanded');
                    control('fullscreen').textContent = 'Свернуть';
                    requestAnimationFrame(fit);
                }
            }
        });
        document.addEventListener('fullscreenchange', () => {
            control('fullscreen').textContent = document.fullscreenElement === shell ? 'Свернуть' : 'На весь экран';
            requestAnimationFrame(fit);
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape' && shell.classList.contains('is-expanded')) {
                shell.classList.remove('is-expanded');
                control('fullscreen').textContent = 'На весь экран';
                requestAnimationFrame(fit);
            }
        });
        // Встроенную прокрутку колёсиком не перехватываем: масштаб меняют кнопки.
        requestAnimationFrame(fit);
    }
    schedule();
})();
