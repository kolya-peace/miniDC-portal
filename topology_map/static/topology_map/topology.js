(() => {
    const diagram = document.getElementById('map-diagram');
    if (!diagram) return;
    const layer = diagram.querySelector('.map-lines');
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
        layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
        const groups = new Map(), positions = new Map();
        for (const card of cards) {
            if (card.hidden) continue;
            const rect = card.getBoundingClientRect();
            const point = {x: rect.left + rect.width / 2 - box.left, y: rect.top + rect.height / 2 - box.top, top: rect.top - box.top};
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
        function line(a, b, color, dim, external = false) {
            const el = document.createElementNS(namespace, 'line');
            for (const [k,v] of Object.entries({x1:a.x, y1:a.y, x2:b.x, y2:b.y})) el.setAttribute(k, v);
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
            label.setAttribute('x', (a.x+b.x)/2); label.setAttribute('y', (a.y+b.y)/2 - 7);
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
    if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(diagram);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    schedule();
})();
