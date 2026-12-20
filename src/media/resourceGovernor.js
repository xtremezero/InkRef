export class ResourceGovernor {
    constructor({ maxActiveDecoders = 4, onThrottleChange } = {}) {
        this.maxActiveDecoders = maxActiveDecoders;
        this.onThrottleChange = onThrottleChange;
        this.views = new Map();
        this.lruOrder = [];
        this.offscreenTimers = new Map();
        this.backgrounded = false;

        window.addEventListener('visibilitychange', () => this._setBackground(document.hidden));
        window.addEventListener('blur', () => this._setBackground(true));
        window.addEventListener('focus', () => this._setBackground(false));
    }

    registerVideo(itemId, view) {
        this.views.set(itemId, view);
    }

    unregisterVideo(itemId) {
        clearTimeout(this.offscreenTimers.get(itemId));
        this.offscreenTimers.delete(itemId);
        this.views.get(itemId)?.destroy();
        this.views.delete(itemId);
        this.lruOrder = this.lruOrder.filter((id) => id !== itemId);
    }

    clearAll() {
        for (const id of [...this.views.keys()]) this.unregisterVideo(id);
    }

    markActivated(itemId) {
        this.lruOrder = this.lruOrder.filter((id) => id !== itemId);
        this.lruOrder.push(itemId);

        while (this.lruOrder.length > this.maxActiveDecoders) {
            const oldestId = this.lruOrder.shift();
            if (oldestId !== itemId) {
                this.views.get(oldestId)?.evictToPoster();
            }
        }
    }

    updateViewportVisibility(board, viewport, stageRect) {
        if (!board || !stageRect.width) return;

        const worldLeft = -viewport.x / viewport.zoom;
        const worldTop = -viewport.y / viewport.zoom;
        const worldRight = worldLeft + stageRect.width / viewport.zoom;
        const worldBottom = worldTop + stageRect.height / viewport.zoom;

        for (const [id, view] of this.views.entries()) {
            const item = board.items.find((i) => i.id === id);
            if (!item) continue;

            const visible =
                item.x < worldRight &&
                item.x + item.width > worldLeft &&
                item.y < worldBottom &&
                item.y + item.height > worldTop;

            if (visible) {
                clearTimeout(this.offscreenTimers.get(id));
                this.offscreenTimers.delete(id);
                if (!view.decoded && this.lruOrder.length < this.maxActiveDecoders) {
                    view.hydrate();
                }
            } else if (view.decoded && !this.offscreenTimers.has(id)) {
                const t = setTimeout(() => {
                    this.offscreenTimers.delete(id);
                    view.evictToPoster();
                    this.lruOrder = this.lruOrder.filter((x) => x !== id);
                }, 2000);
                this.offscreenTimers.set(id, t);
            }
        }
    }

    _setBackground(isBg) {
        this.backgrounded = isBg;
        if (isBg) {
            for (const view of this.views.values()) {
                if (view.decoded) view.pause();
            }
        }
        this.onThrottleChange?.(isBg);
    }
}