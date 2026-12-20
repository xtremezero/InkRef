export async function generateVideoPosterBlob(fileOrBlob, maxDim = 640) {
    return new Promise((resolve) => {
        const url = URL.createObjectURL(fileOrBlob);
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'metadata';

        const cleanup = () => {
            URL.revokeObjectURL(url);
            v.removeAttribute('src');
            v.load();
        };

        v.onloadeddata = () => {
            v.currentTime = Math.min(0.1, (v.duration || 1) * 0.05);
        };

        v.onseeked = () => {
            const vw = v.videoWidth || 320;
            const vh = v.videoHeight || 180;
            const scale = Math.min(1, maxDim / Math.max(vw, vh));
            const c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(vw * scale));
            c.height = Math.max(1, Math.round(vh * scale));
            c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
            c.toBlob((blob) => { cleanup(); resolve(blob); }, 'image/webp', 0.82);
        };

        v.onerror = () => { cleanup(); resolve(null); };
        v.src = url;
    });
}

function formatTimecode(sec, fps = 30) {
    if (!Number.isFinite(sec)) return '00:00.00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    const f = Math.floor((sec % 1) * fps);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(f).padStart(2, '0')}`;
}

export class EmbeddedVideoView {
    constructor({ container, item, videoUrl, posterUrl, onTimeUpdate, onStateChange, onActivate }) {
        this.container = container;
        this.item = item;
        this.videoUrl = videoUrl;
        this.posterUrl = posterUrl;
        this.onTimeUpdate = onTimeUpdate;
        this.onStateChange = onStateChange;
        this.onActivate = onActivate;

        this.fps = item.fps || 30;
        this.decoded = false;
        this.rafId = null;
        this.abLoop = item.abLoop || null;

        this._buildDom();
    }

    _buildDom() {
        this.container.innerHTML = '';
        this.container.className = 'video-card-wrap';

        this.posterImg = document.createElement('img');
        this.posterImg.className = 'video-poster';
        if (this.posterUrl) this.posterImg.src = this.posterUrl;
        this.posterImg.draggable = false;

        this.video = document.createElement('video');
        this.video.className = 'video-el hidden';
        this.video.playsInline = true;
        this.video.loop = this.item.loop ?? true;
        this.video.muted = this.item.muted ?? true;
        this.video.volume = this.item.volume ?? 0.8;
        this.video.playbackRate = this.item.speed ?? 1;

        const bar = document.createElement('div');
        bar.className = 'video-controls';
        bar.addEventListener('pointerdown', (e) => e.stopPropagation());

        this.playBtn = document.createElement('button');
        this.playBtn.className = 'vbtn';
        this.playBtn.textContent = '▶';

        const stepBackBtn = document.createElement('button');
        stepBackBtn.className = 'vbtn';
        stepBackBtn.textContent = '-1f';
        stepBackBtn.title = 'Previous Frame';

        const stepFwdBtn = document.createElement('button');
        stepFwdBtn.className = 'vbtn';
        stepFwdBtn.textContent = '+1f';
        stepFwdBtn.title = 'Next Frame';

        this.scrubber = document.createElement('input');
        this.scrubber.type = 'range';
        this.scrubber.className = 'vscrub';
        this.scrubber.min = '0';
        this.scrubber.max = '1000';
        this.scrubber.value = '0';

        this.tcLabel = document.createElement('span');
        this.tcLabel.className = 'vtc';
        this.tcLabel.textContent = formatTimecode(this.item.lastTime || 0, this.fps);

        this.speedSelect = document.createElement('select');
        this.speedSelect.className = 'vselect';
        for (const r of [0.25, 0.5, 1, 1.5, 2]) {
            const opt = document.createElement('option');
            opt.value = String(r);
            opt.textContent = `${r}x`;
            if (r === (this.item.speed ?? 1)) opt.selected = true;
            this.speedSelect.appendChild(opt);
        }

        this.loopBtn = document.createElement('button');
        this.loopBtn.className = `vbtn ${this.video.loop ? 'active' : ''}`;
        this.loopBtn.textContent = 'Loop';

        this.abBtn = document.createElement('button');
        this.abBtn.className = `vbtn ${this.abLoop ? 'active' : ''}`;
        this.abBtn.textContent = 'A-B';
        this.abBtn.title = 'Set/Clear A-B Loop';

        this.muteBtn = document.createElement('button');
        this.muteBtn.className = 'vbtn';
        this.muteBtn.textContent = this.video.muted ? '🔇' : '🔊';

        bar.append(
            this.playBtn, stepBackBtn, stepFwdBtn,
            this.scrubber, this.tcLabel,
            this.speedSelect, this.loopBtn, this.abBtn, this.muteBtn
        );

        this.container.append(this.posterImg, this.video, bar);

        this.playBtn.onclick = () => this.togglePlay();
        stepBackBtn.onclick = () => this.stepFrame(-1);
        stepFwdBtn.onclick = () => this.stepFrame(1);

        this.scrubber.oninput = () => {
            this.hydrate();
            if (!Number.isFinite(this.video.duration) || this.video.duration <= 0) return;
            const t = (Number(this.scrubber.value) / 1000) * this.video.duration;
            this.video.currentTime = t;
            this.item.lastTime = t;
            this.tcLabel.textContent = formatTimecode(t, this.fps);
            this.onTimeUpdate?.(t);
        };

        this.speedSelect.onchange = () => {
            this.item.speed = Number(this.speedSelect.value);
            this.video.playbackRate = this.item.speed;
            this.onStateChange?.();
        };

        this.loopBtn.onclick = () => {
            this.video.loop = !this.video.loop;
            this.item.loop = this.video.loop;
            this.loopBtn.classList.toggle('active', this.video.loop);
            this.onStateChange?.();
        };

        this.abBtn.onclick = () => {
            const t = this.getCurrentTime();
            if (!this.abLoop) {
                this.abLoop = { a: t, b: null };
                this.abBtn.textContent = 'A..';
            } else if (this.abLoop.b === null) {
                this.abLoop.b = Math.max(this.abLoop.a + 0.1, t);
                this.item.abLoop = this.abLoop;
                this.abBtn.textContent = 'A-B';
                this.abBtn.classList.add('active');
                this.onStateChange?.();
            } else {
                this.abLoop = null;
                delete this.item.abLoop;
                this.abBtn.textContent = 'A-B';
                this.abBtn.classList.remove('active');
                this.onStateChange?.();
            }
        };

        this.muteBtn.onclick = () => {
            this.video.muted = !this.video.muted;
            this.item.muted = this.video.muted;
            this.muteBtn.textContent = this.video.muted ? '🔇' : '🔊';
            this.onStateChange?.();
        };

        this.video.onloadedmetadata = () => {
            if (this.item.lastTime && this.item.lastTime < this.video.duration) {
                this.video.currentTime = this.item.lastTime;
            }
            this._syncTimeUi();
        };

        this.video.onended = () => {
            this.playBtn.textContent = '▶';
            this._stopTick();
        };

        this.video.onseeked = () => {
            this._syncTimeUi();
            this.onTimeUpdate?.(this.video.currentTime);
        };
    }

    hydrate() {
        if (this.decoded) return;
        this.onActivate?.(this);
        this.decoded = true;
        this.video.src = this.videoUrl;
        this.video.classList.remove('hidden');
        this.posterImg.classList.add('hidden');
    }

    evictToPoster() {
        if (!this.decoded) return;
        this.item.lastTime = this.video.currentTime || this.item.lastTime || 0;
        this.pause();
        this.decoded = false;
        this.video.removeAttribute('src');
        this.video.load();
        this.video.classList.add('hidden');
        if (this.posterUrl) this.posterImg.classList.remove('hidden');
    }

    getCurrentTime() {
        return this.decoded ? (this.video.currentTime || 0) : (this.item.lastTime || 0);
    }

    async togglePlay() {
        this.hydrate();
        if (this.video.paused) {
            try {
                await this.video.play();
                this.playBtn.textContent = '⏸';
                this._startTick();
            } catch { /* autoplay gesture guard */ }
        } else {
            this.pause();
        }
    }

    pause() {
        if (!this.video.paused) this.video.pause();
        this.playBtn.textContent = '▶';
        this._stopTick();
    }

    stepFrame(delta) {
        this.hydrate();
        this.pause();
        const step = 1 / this.fps;
        const dur = Number.isFinite(this.video.duration) ? this.video.duration : 9999;
        const next = Math.min(dur, Math.max(0, this.video.currentTime + delta * step));
        this.video.currentTime = next;
        this.item.lastTime = next;
        this._syncTimeUi();
        this.onTimeUpdate?.(next);
    }

    _startTick() {
        this._stopTick();
        const tick = () => {
            if (this.video.paused) return;
            if (this.abLoop && this.abLoop.b !== null && this.video.currentTime >= this.abLoop.b) {
                this.video.currentTime = this.abLoop.a;
            }
            this._syncTimeUi();
            this.onTimeUpdate?.(this.video.currentTime);
            this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    _stopTick() {
        if (this.rafId) cancelAnimationFrame(this.rafId);
        this.rafId = null;
    }

    _syncTimeUi() {
        const t = this.getCurrentTime();
        const dur = this.video.duration;
        if (Number.isFinite(dur) && dur > 0) {
            this.scrubber.value = String(Math.round((t / dur) * 1000));
        }
        this.tcLabel.textContent = formatTimecode(t, this.fps);
    }

    destroy() {
        this.evictToPoster();
    }
}

