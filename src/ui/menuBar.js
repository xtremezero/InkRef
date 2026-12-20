export class MenuBar {
    constructor(containerEl, menus) {
        this.containerEl = containerEl;
        this.menus = menus;
        this.openIndex = -1;
        this._render();
        this._bindGlobalClose();
    }

    _render() {
        this.containerEl.innerHTML = '';
        this.menuEls = [];

        this.menus.forEach((menu, idx) => {
            const wrap = document.createElement('div');
            wrap.className = 'menu-item-wrap';

            const trigger = document.createElement('button');
            trigger.className = 'menu-trigger';
            trigger.textContent = menu.label;

            const dropdown = document.createElement('div');
            dropdown.className = 'menu-dropdown hidden';

            for (const entry of menu.items) {
                if (entry === '---') {
                    const sep = document.createElement('div');
                    sep.className = 'menu-sep';
                    dropdown.appendChild(sep);
                    continue;
                }
                const btn = document.createElement('button');
                btn.className = 'menu-entry';
                btn.innerHTML = `<span>${entry.label}</span>${entry.shortcut ? `<kbd>${entry.shortcut}</kbd>` : ''}`;
                btn.onclick = (e) => {
                    e.stopPropagation();
                    this.close();
                    entry.action?.();
                };
                dropdown.appendChild(btn);
            }

            trigger.onclick = (e) => {
                e.stopPropagation();
                this.toggle(idx);
            };
            trigger.onmouseenter = () => {
                if (this.openIndex !== -1 && this.openIndex !== idx) {
                    this.open(idx);
                }
            };

            wrap.append(trigger, dropdown);
            this.containerEl.appendChild(wrap);
            this.menuEls.push({ trigger, dropdown });
        });
    }

    open(idx) {
        this.close();
        this.openIndex = idx;
        const item = this.menuEls[idx];
        if (item) {
            item.trigger.classList.add('open');
            item.dropdown.classList.remove('hidden');
        }
    }

    toggle(idx) {
        if (this.openIndex === idx) this.close();
        else this.open(idx);
    }

    close() {
        this.openIndex = -1;
        for (const item of this.menuEls) {
            item.trigger.classList.remove('open');
            item.dropdown.classList.add('hidden');
        }
    }

    _bindGlobalClose() {
        window.addEventListener('pointerdown', (e) => {
            if (!this.containerEl.contains(e.target)) this.close();
        });
        window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.close();
        });
    }
}