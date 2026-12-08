(() => {
    const diagram = document.getElementById('topology-diagram');
    if (!diagram) return;
    const layer = diagram.querySelector('.connection-layer');
    const filters = [...document.querySelectorAll('.bridge-filter')];
    const buttons = [...document.querySelectorAll('.topology-controls button')];
    const hosts = [...diagram.querySelectorAll('[data-host]')];
    const bridges = [...diagram.querySelectorAll('.bridge-node')];
    const notice = document.querySelector('.filter-notice');
    const namespace = 'http://www.w3.org/2000/svg';
    let selected = 'all';
    let frame = null;

    function redraw() {
        frame = null;
        layer.replaceChildren();
        const box = diagram.getBoundingClientRect();
        layer.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
        for (const host of hosts) {
            if (host.hidden) continue;
            for (const port of host.querySelectorAll('.port[data-bridge-id]')) {
                const node = document.getElementById(`bridge-${port.dataset.bridgeId}`);
                if (!node) continue;
                const a = node.getBoundingClientRect();
                const b = port.getBoundingClientRect();
                const x1 = a.right - box.left, y1 = a.top + a.height / 2 - box.top;
                const x2 = b.left - box.left, y2 = b.top + b.height / 2 - box.top;
                const middle = x1 + (x2 - x1) / 2;
                const line = document.createElementNS(namespace, 'path');
                line.setAttribute('d', `M ${x1} ${y1} H ${middle} V ${y2} H ${x2}`);
                line.setAttribute('stroke', getComputedStyle(node).getPropertyValue('--bridge-color').trim());
                line.classList.add('connection');
                if (selected !== 'all' && selected !== port.dataset.bridgeId) line.classList.add('dim');
                layer.append(line);
            }
        }
    }
    function schedule() { if (frame === null) frame = requestAnimationFrame(redraw); }
    function applyFilter(id) {
        selected = id;
        for (const filter of filters) {
            const active = filter.dataset.filter === id;
            filter.classList.toggle('active', active);
            filter.setAttribute('aria-pressed', String(active));
        }
        for (const bridge of bridges) bridge.classList.toggle('dim', id !== 'all' && bridge.dataset.bridgeId !== id);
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
