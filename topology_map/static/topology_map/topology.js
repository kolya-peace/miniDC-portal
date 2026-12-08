(() => {
    const world = document.getElementById('map-diagram');
    const viewport = document.getElementById('map-viewport');
    const shell = document.getElementById('map-shell');
    if (!world || !viewport || !shell) return;
    // Поддерживаем старую разметку с уровнями и новую разметку свободной карты.
    const legacy = world.querySelector('.map-levels');
    let adaptedLegacy = false;
    if (legacy) {
        const flat = document.createElement('div');
        flat.className = 'map-buckets';
        for (const [index, group] of [...legacy.querySelectorAll('.map-group')].entries()) {
            const heading = group.querySelector('h4');
            if (!heading || heading.textContent.trim() === 'Без группы') {
                for (const card of [...group.querySelectorAll('.map-card')]) flat.append(card);
            } else {
                group.dataset.layoutKey = group.dataset.layoutKey || `legacy-group-${index}`;
                flat.append(group);
            }
        }
        // На случай старого шаблона без групп.
        for (const card of [...legacy.querySelectorAll('.map-card')]) flat.append(card);
        legacy.replaceWith(flat);
        adaptedLegacy = true;
    }
    let layer = world.querySelector('.map-lines');
    if (!layer) {
        layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        layer.classList.add('map-lines'); layer.setAttribute('aria-hidden', 'true'); world.prepend(layer);
    }
    const cards = [...world.querySelectorAll('.map-card')];
    const groups = [...world.querySelectorAll('.map-group')];
    cards.forEach((card, index) => {
        card.dataset.itemId = card.dataset.itemId || `legacy-item-${index}`;
        card.dataset.layoutKey = card.dataset.layoutKey || card.dataset.itemId;
        card.classList.add('panzoom-exclude');
    });
    groups.forEach((group, index) => { group.dataset.layoutKey = group.dataset.layoutKey || `legacy-group-${index}`; });
    const elements = [...groups, ...cards];
    const filters = [...document.querySelectorAll('.bridge-filters button')];
    const actions = [...document.querySelectorAll('.map-actions button')];
    let bar = shell.querySelector('.map-toolbar');
    if (!bar) { bar = document.createElement('div'); bar.className = 'map-toolbar'; shell.prepend(bar); }
    for (const [name, title] of [['zoom-in','+'],['zoom-out','−'],['fit','К объектам'],['fullscreen','На весь экран']]) {
        if (!bar.querySelector(`[data-map-action="${name}"]`)) {
            const button = document.createElement('button'); button.type = 'button'; button.dataset.mapAction = name;
            button.textContent = title; bar.append(button);
        }
    }
    const toolbar = [...bar.querySelectorAll('[data-map-action]')];
    const control = name => bar.querySelector(`[data-map-action="${name}"]`);
    let status = shell.querySelector('.map-status') || document.querySelector('.map-status');
    if (!status) { status = document.createElement('p'); status.className = 'map-status'; status.setAttribute('role','status'); bar.after(status); }
    function readJSON(id, fallback) {
        const element = document.getElementById(id);
        if (!element) return fallback;
        try { return JSON.parse(element.textContent); }
        catch (error) { console.warn(`MiniDC: некорректный JSON ${id}`, error); return fallback; }
    }
    const rawExternal = readJSON('map-external-links', []);
    const external = Array.isArray(rawExternal) ? rawExternal : [];
    const rawSaved = readJSON('map-layout', null);
    const hasSharedLayout = !adaptedLegacy && rawSaved && typeof rawSaved === 'object' && Number.isInteger(rawSaved.revision) && rawSaved.positions && typeof rawSaved.positions === 'object' && !Array.isArray(rawSaved.positions);
    const saved = hasSharedLayout ? rawSaved : {revision:0, positions:{}};
    const ns = 'http://www.w3.org/2000/svg';
    const canEdit = Boolean(hasSharedLayout && world.dataset.editable === 'true' && world.dataset.saveUrl && document.querySelector('#map-csrf input[name=csrfmiddlewaretoken]') && control('edit') && control('save') && control('cancel'));
    for (const name of ['edit','save','cancel']) { const button=control(name); if(button)button.hidden=true; }
    const MIN_SCALE = 0.65;
    const panzoom = typeof Panzoom === 'function' ? Panzoom(world, {minScale:MIN_SCALE, maxScale:3, noBind:true, excludeClass:'panzoom-exclude'}) : null;
    let revision = saved.revision, editing = false, selected = 'all', frame = null, saving = false;
    const positions = Object.assign({}, saved.positions);
    const junctions = new Map(), junctionHandles = new Map();
    const handleLayer = document.createElement('div');
    handleLayer.className = 'map-junction-handles'; world.append(handleLayer);

    function junctionSnapshot(id, pointOnly) {
        return {id, pointOnly, hub:{...junctions.get(id).hub},
            members:new Set(junctions.get(id).members),
            rects:new Map(elements.map(el=>[el, {...positions[el.dataset.layoutKey]}]))};
    }
    function moveJunction(snapshot, dx, dy) {
        const proposed = new Map(), {hub, members, rects} = snapshot;
        dx=Math.round(dx); dy=Math.round(dy);
        const nextHub={x:Math.round(hub.x+dx), y:Math.round(hub.y+dy)};
        if (Math.abs(nextHub.x)>20000 || Math.abs(nextHub.y)>20000) return;
        if (!snapshot.pointOnly) {
            for (const card of members) {
                if (!card.closest('.map-group')) {
                    const p=rects.get(card); proposed.set(card,{...p,x:p.x+dx,y:p.y+dy});
                }
            }
            for (const group of groups) {
                const children=[...group.querySelectorAll('.map-card')];
                if (!children.some(card=>members.has(card))) continue;
                const base=rects.get(group);
                if (children.every(card=>members.has(card))) {
                    proposed.set(group,{...base,x:base.x+dx,y:base.y+dy});
                    continue;
                }
                // Grow a partially selected group without moving unrelated children in world space.
                const local=children.map(card=>{
                    const p=rects.get(card);
                    return {card,p:{...p,x:p.x+(members.has(card)?dx:0),y:p.y+(members.has(card)?dy:0)}};
                });
                const sx=Math.min(0,...local.map(({p})=>p.x-20));
                const sy=Math.min(0,...local.map(({p})=>p.y-45));
                const w=Math.max(base.w-sx,...local.map(({card,p})=>p.x-sx+card.offsetWidth+20));
                const h=Math.max(base.h-sy,...local.map(({card,p})=>p.y-sy+card.offsetHeight+55));
                proposed.set(group,{...base,x:base.x+sx,y:base.y+sy,w:Math.ceil(w),h:Math.ceil(h)});
                for (const {card,p} of local) proposed.set(card,{...p,x:p.x-sx,y:p.y-sy});
            }
        }
        // Commit the entire move together; never distort spacing by clamping individual cards.
        if ([...proposed.values()].some(p=>Math.abs(p.x)>20000 || Math.abs(p.y)>20000 || p.w>5000 || p.h>5000)) {
            status.textContent='Достигнут предел размера группы или координат. Переместите точку отдельно с Alt.';
            return;
        }
        for (const [el,p] of proposed) setRect(el,p);
        positions[`junction-${snapshot.id}`]=nextHub;
        schedule();
    }
    function makeJunctionHandle(id) {
        const button=document.createElement('button');
        button.type='button';button.className='map-junction-handle panzoom-exclude';
        button.dataset.junctionId=id;button.hidden=true;
        button.addEventListener('pointerdown',event=>{
            if (!editing || saving || event.button!==0) return;
            event.preventDefault();event.stopPropagation();
            const snapshot=junctionSnapshot(id,event.altKey), x=event.clientX,y=event.clientY;
            const scale=panzoom?panzoom.getScale():1;
            button.setPointerCapture(event.pointerId);
            const move=e=>{if(e.pointerId===event.pointerId)moveJunction(snapshot,(e.clientX-x)/scale,(e.clientY-y)/scale);};
            const stop=()=>{
                button.removeEventListener('pointermove',move);button.removeEventListener('pointerup',stop);
                button.removeEventListener('pointercancel',stop);button.removeEventListener('lostpointercapture',stop);
            };
            button.addEventListener('pointermove',move);button.addEventListener('pointerup',stop);
            button.addEventListener('pointercancel',stop);button.addEventListener('lostpointercapture',stop);
        });
        button.addEventListener('keydown',event=>{
            if (!editing || saving || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
            event.preventDefault();event.stopPropagation();
            const step=event.shiftKey?40:10;
            moveJunction(junctionSnapshot(id,event.altKey),event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,
                event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0);
        });
        handleLayer.append(button);junctionHandles.set(id,button);return button;
    }
    if (!panzoom) { viewport.style.overflow = 'auto'; status.textContent = 'Panzoom не найден: доступна обычная прокрутка.'; }
    else {
        viewport.style.overflow = 'hidden';
        if (!hasSharedLayout) status.textContent = 'Навигация доступна. Страница использует прежний шаблон: общее сохранение расположения здесь недоступно.';
    }
    world.classList.add('map-ready');

    function setRect(element, value) {
        element.style.left = `${value.x}px`; element.style.top = `${value.y}px`;
        element.style.width = `${value.w}px`; element.style.minHeight = `${value.h}px`;
        positions[element.dataset.layoutKey] = value;
    }
    // Впервые открытые объекты раскладываются по сетке, пока администратор не сохранит свои координаты.
    let nextGroupY = 50, freeIndex = 0;
    for (const element of elements) {
        const key = element.dataset.layoutKey;
        let value = positions[key];
        if (!value || !['x','y','w','h'].every(k => Number.isFinite(value[k])) || value.w < 100 || value.h < 50) value = null;
        if (!value) {
            if (element.classList.contains('map-group')) {
                const children = element.querySelectorAll('.map-card').length;
                value = {x:50, y:nextGroupY, w:600, h:Math.max(220, 100 + Math.ceil(children/2)*180)};
            } else if (element.closest('.map-group')) {
                const siblings = [...element.parentElement.querySelectorAll('.map-card')], i = siblings.indexOf(element);
                value = {x:20 + (i%2)*280, y:45 + Math.floor(i/2)*170, w:240, h:90};
            } else {
                const i = freeIndex++;
                value = {x:50 + (i%3)*330, y: nextGroupY + Math.floor(i/3)*180, w:260, h:90};
            }
        }
        setRect(element, value);
        if (element.classList.contains('map-group')) nextGroupY = Math.max(nextGroupY, value.y + value.h + 80);
    }

    function sizeWorld() {
        let width = 1100, height = 700;
        for (const element of [...groups, ...cards.filter(el => !el.closest('.map-group'))]) {
            width = Math.max(width, element.offsetLeft + element.offsetWidth + 100);
            height = Math.max(height, element.offsetTop + element.offsetHeight + 100);
        }
        world.style.width = `${Math.ceil(width)}px`; world.style.height = `${Math.ceil(height)}px`;
    }
    // Прямые линии начинаются на границах, а не в центре карточек.
    function edge(card, target) {
        const dx = target.x-card.x, dy = target.y-card.y;
        if (!card.w || !card.h || (!dx && !dy)) return card;
        const ratio = Math.min(dx ? card.w/2/Math.abs(dx) : Infinity, dy ? card.h/2/Math.abs(dy) : Infinity);
        return {x:card.x + dx*ratio, y:card.y + dy*ratio};
    }
    function redraw() {
        frame = null; sizeWorld(); layer.replaceChildren();
        const bounds = world.getBoundingClientRect(), scale = panzoom ? panzoom.getScale() : 1;
        // SVG covers negative world coordinates as well as the original positive area.
        const roots = [...groups, ...cards.filter(el => !el.closest('.map-group'))];
        const pinned=Object.entries(positions).filter(([key,p])=>key.startsWith('junction-') && Number.isFinite(p.x) && Number.isFinite(p.y)).map(([,p])=>p);
        const left = Math.min(0, ...roots.map(el => el.offsetLeft),...pinned.map(p=>p.x)) - 100;
        const top = Math.min(0, ...roots.map(el => el.offsetTop),...pinned.map(p=>p.y)) - 100;
        const right = Math.max(world.offsetWidth, ...roots.map(el => el.offsetLeft + el.offsetWidth),...pinned.map(p=>p.x)) + 100;
        const bottom = Math.max(world.offsetHeight, ...roots.map(el => el.offsetTop + el.offsetHeight),...pinned.map(p=>p.y)) + 100;
        layer.style.left = `${left}px`; layer.style.top = `${top}px`;
        layer.style.right = 'auto'; layer.style.bottom = 'auto';
        layer.style.width = `${right-left}px`; layer.style.height = `${bottom-top}px`;
        layer.setAttribute('viewBox', `${left} ${top} ${right-left} ${bottom-top}`);
        const bridgeMap = new Map(), points = new Map();
        for (const card of cards) {
            if (card.hidden) continue;
            const r = card.getBoundingClientRect();
            const pt = {x:(r.left+r.width/2-bounds.left)/scale, y:(r.top+r.height/2-bounds.top)/scale, w:r.width/scale, h:r.height/scale, top:(r.top-bounds.top)/scale};
            points.set(card.dataset.itemId, pt);
            const seen = new Set();
            for (const port of card.querySelectorAll('[data-bridge-id]')) {
                const id = port.dataset.bridgeId; if (seen.has(id)) continue; seen.add(id);
                if (!bridgeMap.has(id)) bridgeMap.set(id, {color:getComputedStyle(port).getPropertyValue('--marker').trim(), points:[], members:[]});
                bridgeMap.get(id).points.push(pt);bridgeMap.get(id).members.push(card);
            }
        }
        function line(a,b,color,dim,isExternal=false) {
            const start=edge(a,b), end=edge(b,a), el=document.createElementNS(ns,'line');
            for (const [k,v] of Object.entries({x1:start.x,y1:start.y,x2:end.x,y2:end.y})) el.setAttribute(k,v);
            if (color) el.setAttribute('stroke',color); el.classList.add('map-line');
            if (dim) el.classList.add('dim'); if (isExternal) el.classList.add('external'); layer.append(el);
            return {start,end};
        }
        junctions.clear();
        for (const [id,group] of bridgeMap) {
            const p=group.points, dim=selected!=='all' && selected!==id;
            if (p.length===2) line(p[0],p[1],group.color,dim);
            if (p.length>=3) {
                const stored=positions[`junction-${id}`];
                const hub=stored && Number.isFinite(stored.x) && Number.isFinite(stored.y) ? stored :
                    {x:p.reduce((sum,v)=>sum+v.x,0)/p.length, y:Math.min(...p.map(v=>v.top))-18};
                junctions.set(id,{hub,members:group.members});
                const handle=junctionHandles.get(id)||makeJunctionHandle(id);
                handle.style.left=`${hub.x}px`;handle.style.top=`${hub.y}px`;
                handle.style.setProperty('--marker',group.color);
                const name=filters.find(button=>button.dataset.filter===id)?.textContent.trim()||`bridge ${id}`;
                handle.title=`${name}: переместить подключённые объекты. Alt — только точку.`;
                handle.setAttribute('aria-label',handle.title);
                handle.hidden=!canEdit || !editing || dim;
                for (const pt of p) line(pt,hub,group.color,dim);
                const c=document.createElementNS(ns,'circle'); for (const [k,v] of Object.entries({cx:hub.x,cy:hub.y,r:5,fill:group.color})) c.setAttribute(k,v); c.classList.add('map-junction'); if(dim)c.classList.add('dim'); layer.append(c);
            }
        }
        for (const [id,handle] of junctionHandles) if(!junctions.has(id))handle.hidden=true;
        for (const link of external) {
            const a=points.get(link.from),b=points.get(link.to); if(!a||!b)continue;
            const ends=line(a,b,null,selected!=='all',true); const label=document.createElementNS(ns,'text');
            label.setAttribute('x',(ends.start.x+ends.end.x)/2); label.setAttribute('y',(ends.start.y+ends.end.y)/2-7); label.setAttribute('text-anchor','middle'); label.classList.add('map-line-label'); label.textContent=link.label; layer.append(label);
        }
        scheduleGrid();
    }
    function schedule() { if (frame === null) frame=requestAnimationFrame(redraw); }
    function fit() {
        if (!panzoom) return;
        sizeWorld();
        const scale=panzoom.getScale(), origin=world.getBoundingClientRect();
        const visible=[...groups,...cards,...junctionHandles.values()].filter(el=>!el.hidden);
        if(!visible.length) return;
        const rects=visible.map(el=>el.getBoundingClientRect());
        const pinned=Object.entries(positions).filter(([key,p])=>key.startsWith('junction-') && Number.isFinite(p.x) && Number.isFinite(p.y)).map(([,p])=>p);
        const left=Math.min((Math.min(...rects.map(r=>r.left))-origin.left)/scale,...pinned.map(p=>p.x-16));
        const top=Math.min((Math.min(...rects.map(r=>r.top))-origin.top)/scale,...pinned.map(p=>p.y-16));
        const right=Math.max((Math.max(...rects.map(r=>r.right))-origin.left)/scale,...pinned.map(p=>p.x+16));
        const bottom=Math.max((Math.max(...rects.map(r=>r.bottom))-origin.top)/scale,...pinned.map(p=>p.y+16));
        const desired=Math.min(1,(viewport.clientWidth-64)/(right-left+32),(viewport.clientHeight-64)/(bottom-top+32));
        const zoom=Math.max(MIN_SCALE,desired);
        panzoom.zoom(zoom,{animate:false});
        requestAnimationFrame(()=>{
            const v=viewport.getBoundingClientRect(),d=world.getBoundingClientRect(),p=panzoom.getPan();
            const cx=d.left+(left+right)*zoom/2, cy=d.top+(top+bottom)*zoom/2;
            panzoom.pan(p.x+((v.left+v.width/2)-cx)/zoom,p.y+((v.top+v.height/2)-cy)/zoom,{animate:false});
            schedule(); scheduleGrid();
        });
    }
    let gridFrame=null;
    function updateGrid() {
        gridFrame=null;
        if(!panzoom) return;
        const scale=panzoom.getScale(), w=world.getBoundingClientRect(), v=viewport.getBoundingClientRect();
        // Пропускаем часть линий на малом масштабе. Ячейка всегда 24–48 экранных px.
        let step=32*scale;
        while(step<24) step*=2;
        while(step>48) step/=2;
        const mod=(value,base)=>((value%base)+base)%base;
        viewport.style.setProperty('--grid-step',`${step}px`);
        viewport.style.setProperty('--grid-x',`${mod(w.left-v.left-viewport.clientLeft,step)}px`);
        viewport.style.setProperty('--grid-y',`${mod(w.top-v.top-viewport.clientTop,step)}px`);
    }
    function scheduleGrid() { if(gridFrame===null)gridFrame=requestAnimationFrame(updateGrid); }
    function applyFilter(id) {
        selected=id;
        for(const filter of filters)filter.setAttribute('aria-pressed',String(filter.dataset.filter===id));
        let count=0;
        for(const card of cards){const ports=[...card.querySelectorAll('[data-bridge-id]')];card.hidden=id!=='all'&&!ports.some(port=>port.dataset.bridgeId===id);for(const port of ports)port.classList.toggle('dim',id!=='all'&&port.dataset.bridgeId!==id);if(!card.hidden)count++;}
        for(const group of groups)group.hidden=![...group.querySelectorAll('.map-card')].some(card=>!card.hidden);
        status.textContent=id==='all'?'':`Показано объектов: ${count}. Объекты без выбранного bridge скрыты.`;schedule();
    }
    for(const filter of filters){filter.hidden=false;filter.addEventListener('click',()=>applyFilter(filter.dataset.filter));}
    for(const action of actions){action.hidden=false;action.addEventListener('click',()=>{for(const card of cards)if(!card.hidden)card.querySelector('details').open=action.dataset.action==='open';schedule();});}
    world.addEventListener('toggle', event => { updateGroup(event.target.closest('.map-group')); schedule(); },true); window.addEventListener('resize',schedule);
    if('ResizeObserver' in window){const observer=new ResizeObserver(schedule);for(const el of [world,viewport,...elements])observer.observe(el);}

    function updateGroup(group) {
        if(!group)return;
        const v=positions[group.dataset.layoutKey]; let w=v.w,h=v.h;
        for(const card of group.querySelectorAll('.map-card')) { const p=positions[card.dataset.layoutKey]; w=Math.max(w,p.x+card.offsetWidth+20); h=Math.max(h,p.y+card.offsetHeight+55); }
        const newW=Math.min(5000,Math.ceil(w)), newH=Math.min(5000,Math.ceil(h));
        if(newW!==v.w || newH!==v.h)setRect(group,{...v,w:newW,h:newH});
    }
    function constrainCard(target, value) {
        if (target.classList.contains('map-card') && target.closest('.map-group')) {
            value.x = Math.max(0, Math.min(value.x, Math.max(0, 5000 - value.w - 20)));
            value.y = Math.max(0, Math.min(value.y, Math.max(0, 5000 - value.h - 55)));
        }
        return value;
    }
    function handlePointer(button, resize) {
        // В режиме редактирования ручки также работают с клавиатуры.
        button.addEventListener('keydown', event => {
            if (!editing || saving || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
            event.preventDefault();
            const target = button.closest('[data-layout-key]'), old = positions[target.dataset.layoutKey];
            const amount = event.shiftKey ? 40 : 10;
            const dx = event.key === 'ArrowLeft' ? -amount : event.key === 'ArrowRight' ? amount : 0;
            const dy = event.key === 'ArrowUp' ? -amount : event.key === 'ArrowDown' ? amount : 0;
            const value = {...old};
            if (resize) { value.w = Math.round(Math.max(180, Math.min(3000, old.w+dx))); value.h = Math.round(Math.max(70, Math.min(3000, old.h+dy))); }
            else { value.x = Math.round(Math.max(-20000, Math.min(20000, old.x+dx))); value.y = Math.round(Math.max(-20000, Math.min(20000, old.y+dy))); }
            setRect(target, constrainCard(target, value)); updateGroup(target.closest('.map-group')); schedule();
        });
        button.addEventListener('pointerdown', event => {
            if(!editing||saving||event.button!==0)return;
            event.preventDefault(); event.stopPropagation();
            const target=button.closest('[data-layout-key]'), initial={...positions[target.dataset.layoutKey]}, sx=event.clientX,sy=event.clientY;
            button.setPointerCapture(event.pointerId);
            const move=e=>{const scale=panzoom?panzoom.getScale():1, dx=(e.clientX-sx)/scale,dy=(e.clientY-sy)/scale; const v={...initial};
                if(resize){v.w=Math.round(Math.max(180,Math.min(3000,initial.w+dx)));v.h=Math.round(Math.max(70,Math.min(3000,initial.h+dy)));}
                else {v.x=Math.round(Math.max(-20000,Math.min(20000,initial.x+dx)));v.y=Math.round(Math.max(-20000,Math.min(20000,initial.y+dy)));}
                setRect(target,constrainCard(target,v));updateGroup(target.closest('.map-group'));schedule();};
            const stop=()=>{button.removeEventListener('pointermove',move);button.removeEventListener('pointerup',stop);button.removeEventListener('pointercancel',stop);};
            button.addEventListener('pointermove',move);button.addEventListener('pointerup',stop);button.addEventListener('pointercancel',stop);
        });
    }
    for(const group of groups)updateGroup(group);
    for(const button of world.querySelectorAll('.map-drag'))handlePointer(button,false);
    for(const button of world.querySelectorAll('.map-resize'))handlePointer(button,true);
    function setEditing(value) {
        editing=value; world.classList.toggle('map-editing',value);
        for(const el of world.querySelectorAll('.map-drag,.map-resize'))el.hidden=!value;
        for(const filter of filters)filter.disabled=value;
        control('edit').hidden=value;control('save').hidden=!value;control('cancel').hidden=!value;
        schedule();
    }
    if(panzoom){
        for(const button of toolbar)if(!['edit','save','cancel'].includes(button.dataset.mapAction))button.hidden=false;
        control('zoom-in').addEventListener('click',()=>panzoom.zoomIn());control('zoom-out').addEventListener('click',()=>panzoom.zoomOut());control('fit').addEventListener('click',fit);
        const help=viewport.querySelector('.map-viewport-help');
        if(help)help.textContent='Колесо — масштаб (от 65%). Фон / средняя кнопка / Пробел + мышь — перемещение. Shift + колесо — по горизонтали; Alt + колесо — по вертикали.';
        control('fit').textContent='К объектам';
        world.addEventListener('panzoomchange',scheduleGrid);
        window.addEventListener('resize',scheduleGrid);
        viewport.addEventListener('wheel',event=>{
            if(event.shiftKey||event.altKey){
                event.preventDefault();
                const p=panzoom.getPan(),scale=panzoom.getScale();
                const unit=event.deltaMode===1?16:event.deltaMode===2?viewport.clientHeight:1;
                const delta=(event.deltaY||event.deltaX)*unit;
                panzoom.pan(p.x-(event.shiftKey?delta/scale:0),p.y-(event.altKey?delta/scale:0),{animate:false});
            }else panzoom.zoomWithWheel(event);
        },{passive:false});
        let spaceHeld=false, navigation=null, pointerInside=false, suppressClick=false;
        viewport.addEventListener('pointerenter',()=>{pointerInside=true;});
        viewport.addEventListener('pointerleave',()=>{pointerInside=false;});
        const typing=target=>target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
        document.addEventListener('keydown',event=>{
            if(event.code==='Space'&&!typing(event.target)&&(viewport.contains(event.target)||pointerInside)){
                spaceHeld=true;viewport.classList.add('is-space-pan');
                if(event.target===viewport||pointerInside)event.preventDefault();
            }
        });
        document.addEventListener('keyup',event=>{if(event.code==='Space'){spaceHeld=false;viewport.classList.remove('is-space-pan');}});
        window.addEventListener('blur',()=>{spaceHeld=false;navigation=null;viewport.classList.remove('is-space-pan','is-panning');});
        viewport.addEventListener('pointerdown',event=>{
            if(navigation || (event.button!==0&&event.button!==1))return;
            suppressClick=false;
            const interactive=event.target.closest('.map-card,.map-drag,.map-resize,button,a,input,textarea,select');
            if(event.button===0&&!spaceHeld&&interactive)return;
            event.preventDefault();
            suppressClick=false;
            navigation={id:event.pointerId,x:event.clientX,y:event.clientY,pan:panzoom.getPan(),scale:panzoom.getScale()};
            viewport.setPointerCapture(event.pointerId);viewport.classList.add('is-panning');
        });
        viewport.addEventListener('pointermove',event=>{
            if(!navigation||navigation.id!==event.pointerId)return;
            if(Math.abs(event.clientX-navigation.x)+Math.abs(event.clientY-navigation.y)>5)suppressClick=true;
            panzoom.pan(navigation.pan.x+(event.clientX-navigation.x)/navigation.scale,navigation.pan.y+(event.clientY-navigation.y)/navigation.scale,{animate:false});
        });
        const finishNavigation=event=>{if(navigation&&navigation.id===event.pointerId){navigation=null;viewport.classList.remove('is-panning');}};
        viewport.addEventListener('pointerup',finishNavigation);viewport.addEventListener('pointercancel',finishNavigation);viewport.addEventListener('lostpointercapture',finishNavigation);
        viewport.addEventListener('click',event=>{if(suppressClick){event.preventDefault();event.stopPropagation();suppressClick=false;}},true);
        viewport.addEventListener('auxclick',event=>{if(event.button===1)event.preventDefault();});
        viewport.addEventListener('keydown',event=>{
            if(event.target!==viewport||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
            event.preventDefault();const p=panzoom.getPan(),step=50/panzoom.getScale();
            panzoom.pan(p.x+(event.key==='ArrowLeft'?step:event.key==='ArrowRight'?-step:0),p.y+(event.key==='ArrowUp'?step:event.key==='ArrowDown'?-step:0),{animate:false});
        });
        scheduleGrid();
        control('fullscreen').addEventListener('click',async()=>{if(document.fullscreenElement===shell)await document.exitFullscreen();else if(shell.classList.contains('is-expanded')){shell.classList.remove('is-expanded');control('fullscreen').textContent='На весь экран';requestAnimationFrame(fit);}else{try{if(!shell.requestFullscreen)throw new Error('недоступно');await shell.requestFullscreen();}catch(_){shell.classList.add('is-expanded');control('fullscreen').textContent='Свернуть';requestAnimationFrame(fit);}}});
        document.addEventListener('fullscreenchange',()=>{control('fullscreen').textContent=document.fullscreenElement===shell?'Свернуть':'На весь экран';requestAnimationFrame(fit);});
        document.addEventListener('keydown',e=>{if(e.key==='Escape'&&shell.classList.contains('is-expanded')){shell.classList.remove('is-expanded');control('fullscreen').textContent='На весь экран';requestAnimationFrame(fit);}});
        if(canEdit){
            control('edit').hidden=false;
            control('edit').addEventListener('click',()=>{applyFilter('all');setEditing(true);status.textContent='⠿ — переместить объект; ◢ — размер. Точка bridge — переместить подключённые объекты; Alt + точка — только точку. Затем сохраните.';});
            control('cancel').addEventListener('click',()=>window.location.reload());
            control('save').addEventListener('click',async()=>{
                if(saving)return; saving=true;control('save').disabled=true;
                const current=Object.fromEntries(elements.map(el=>[el.dataset.layoutKey,positions[el.dataset.layoutKey]]));
                for(const id of junctions.keys())if(positions[`junction-${id}`])current[`junction-${id}`]=positions[`junction-${id}`];
                try {const response=await fetch(world.dataset.saveUrl,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRFToken':document.querySelector('#map-csrf input[name=csrfmiddlewaretoken]').value},body:JSON.stringify({revision,positions:current})});
                    const data=await response.json();if(!response.ok)throw new Error(data.error||`Ошибка ${response.status}`);revision=data.revision;setEditing(false);status.textContent='Расположение сохранено для всех посетителей.';
                }catch(error){status.textContent=`Не удалось сохранить: ${error.message}`;}finally{saving=false;control('save').disabled=false;}
            });
        }
        requestAnimationFrame(fit);
    }
    if(document.fonts&&document.fonts.ready)document.fonts.ready.then(schedule);
    schedule();
})();
