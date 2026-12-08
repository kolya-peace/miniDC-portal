(() => {
    const root = document.documentElement;
    const button = document.querySelector('.theme-toggle');
    const label = document.querySelector('.theme-label');
    const key = 'minidc-theme';
    let theme = 'dark';

    try {
        const saved = localStorage.getItem(key);
        if (saved === 'light' || saved === 'dark') theme = saved;
    } catch (_) {
        // В приватном режиме хранилище может быть недоступно.
    }

    function applyTheme() {
        root.dataset.theme = theme;
        button.setAttribute('aria-pressed', String(theme === 'light'));
        label.textContent = theme === 'dark' ? 'Светлая тема' : 'Тёмная тема';
    }

    applyTheme();
    button.hidden = false;
    button.addEventListener('click', () => {
        theme = theme === 'dark' ? 'light' : 'dark';
        applyTheme();
        try { localStorage.setItem(key, theme); } catch (_) { /* Тема работает и без сохранения. */ }
    });
})();
const main = document.querySelector(".main");

main.addEventListener("pointermove", (event) => {
    // Для пальца и стилуса эффект не включаем
    if (event.pointerType !== "mouse") {
        return;
    }

    // Левая граница области страницы без боковой панели
    const mainLeft = main.getBoundingClientRect().left;

    // Положение курсора относительно фоновой области
    const x = event.clientX - mainLeft;
    const y = event.clientY;

    main.style.setProperty("--pointer-x", `${x}px`);
    main.style.setProperty("--pointer-y", `${y}px`);

    main.classList.add("pointer-active");
});

main.addEventListener("pointerleave", () => {
    main.classList.remove("pointer-active");
});
