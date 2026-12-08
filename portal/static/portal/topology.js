(() => {
    const diagram = document.getElementById('topology-diagram');
    if (!diagram) return;
    const layer = diagram.querySelector('.connection-layer');
    const filters = [...document.querySelectorAll('.bridge-filter')];
    const buttons = [...document.querySelectorAll('.topology-controls button')];
    const hosts = [...diagram.querySelectorAll('[data-host]')];
    const notice = document.querySelector('.filter-notice');
    const ns = 'http://www.w3.org/2000/svg';
    let selected = 'all';
    let frame = null;

    function redraw() {
        frame = null;
        layer.replaceChildren();
        const box = diagram.getBoundingClientRect();
        layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
        const groups = new Map();
        for (const host of hosts) {
            if (host.hidden) continue;
            const rect = host.getBoundingClientRect();
            // Учитываем каждый хост один раз на bridge, даже при нескольких интерфейсах.
            const seen = new Set();
            for (const port of host.querySelectorAll('.port[data-bridge-id]')) {
                const id = port.dataset.bridgeId;
                if (seen.has(id)) continue;
                seen.add(id);
                if (!groups.has(id)) groups.set(id, {color: getComputedStyle(port).getPropertyValue('--bridge-color').trim(), points: []});
                groups.get(id).points.push({x: rect.left + rect.width / 2 - box.left, y: rect.top + rect.height / 2 - box.top, top: rect.top - box.top});
            }
        }
        function line(a, b, color, dim) {
            const element = document.createElementNS(ns, 'line');
            for (const [k,v] of Object.entries({x1:a.x, y1:a.y, x2:b.x, y2:b.y, stroke:color})) element.setAttribute(k, v);
            element.classList.add('connection');
            if (dim) element.classList.add('dim');
            layer.append(element);
        }
        for (const [id, group] of groups) {
            const points = group.points, dim = selected !== 'all' && selected !== id;
            if (points.length === 2) line(points[0], points[1], group.color, dim);
            if (points.length >= 3) {
                const hub = {x: points.reduce((v,p) => v + p.x, 0) / points.length, y: Math.max(12, Math.min(...points.map(p => p.top)) - 18)};
                for (const point of points) line(point, hub, group.color, dim);
                const circle = document.createElementNS(ns, 'circle');
                for (const [k,v] of Object.entries({cx:hub.x, cy:hub.y, r:5, fill:group.color})) circle.setAttribute(k, v);
                circle.classList.add('junction');
                if (dim) circle.classList.add('dim');
                layer.append(circle);
            }
            // Для одного хоста нет другого конца линии; информация остаётся в подписи порта.
        }
    }
    function schedule() { if (frame === null) frame = requestAnimationFrame(redraw); }
    function applyFilter(id) {
        selected = id;
        for (const filter of filters) { const active = filter.dataset.filter === id; filter.classList.toggle('active', active); filter.setAttribute('aria-pressed', String(active)); }
        let count = 0;
        for (const host of hosts) {
            const ports = [...host.querySelectorAll('.port[data-bridge-id]')];
            host.hidden = id !== 'all' && !ports.some(port => port.dataset.bridgeId === id);
            for (const port of ports) port.classList.toggle('dim', id !== 'all' && port.dataset.bridgeId !== id);
            if (!host.hidden) count++;
        }
        notice.textContent = id === 'all' ? '' : `Показано хостов: ${count}. Другие подключения этих хостов приглушены.`;
        schedule();
    }
    for (const filter of filters) { filter.hidden = false; filter.addEventListener('click', () => applyFilter(filter.dataset.filter)); }
    for (const button of buttons) { button.hidden = false; button.addEventListener('click', () => { for (const host of hosts) if (!host.hidden) host.querySelector('details').open = button.dataset.action === 'open'; schedule(); }); }
    diagram.addEventListener('toggle', schedule, true);
    window.addEventListener('resize', schedule);
    if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(diagram);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
    schedule();
})();
