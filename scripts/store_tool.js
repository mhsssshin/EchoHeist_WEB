// Store-asset compositor injected into the running game (used by scripts/make_store_assets.mjs).
// Builds covers from the live game canvas + a painted logo, and records preview videos by compositing
// every animation frame of the game canvas into an off-screen canvas, encoded with WebCodecs (H.264) and muxed by mp4-muxer
// into a fast-start MP4 at a constant 30 fps (no ffmpeg needed).
(() => {
  const S = { opt: null, cap: { text: '', t0: 0 }, rec: null };

  S.init = (opt) => { S.opt = Object.assign({ canvas: 'canvas', font: 'sans-serif', l1: 'GAME', l2: '', c1: '#ffffff', c2: '#00f0ff', glow: '#00f0ff', tagline: '', tagColor: '#ffd166' }, opt); };
  let frozen = null;
  const game = () => frozen || document.querySelector(S.opt.canvas);
  /** copy the current game frame so several covers share exactly one moment */
  S.freeze = () => { const g = document.querySelector(S.opt.canvas); frozen = document.createElement('canvas'); frozen.width = g.width; frozen.height = g.height; frozen.getContext('2d').drawImage(g, 0, 0); };
  S.unfreeze = () => { frozen = null; };

  function fit(ctx, img, x, y, w, h, mode, fx = 0.5, fy = 0.5) {
    const iw = img.width, ih = img.height;
    const k = mode === 'cover' ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    const dw = iw * k, dh = ih * k;
    ctx.drawImage(img, x + (w - dw) * fx, y + (h - dh) * fy, dw, dh);
  }

  function logo(ctx, cx, cy, size, stacked) {
    const o = S.opt;
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const maxW = ctx.canvas.width * 0.9;
    const line = (txt, y, sz, top, bot, glow) => {
      ctx.font = `900 ${sz}px ${o.font}`;
      const mw = ctx.measureText(txt).width;
      if (mw > maxW) { sz = sz * maxW / mw; ctx.font = `900 ${sz}px ${o.font}`; }
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = sz * 0.25; ctx.shadowOffsetY = sz * 0.06;
      ctx.lineWidth = sz * 0.12; ctx.strokeStyle = '#050814'; ctx.strokeText(txt, cx, y);
      ctx.shadowOffsetY = 0; ctx.shadowColor = glow; ctx.shadowBlur = sz * 0.35;
      const g = ctx.createLinearGradient(0, y - sz * 0.5, 0, y + sz * 0.5);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.45, top); g.addColorStop(0.55, bot); g.addColorStop(1, top);
      ctx.fillStyle = g; ctx.fillText(txt, cx, y);
      ctx.shadowBlur = 0;
    };
    if (stacked || !o.l2) {
      line(o.l1, cy - (o.l2 ? size * 0.55 : 0), size, o.c1, shade(o.c1), o.glow);
      if (o.l2) line(o.l2, cy + size * 0.55, size * 0.9, o.c2, shade(o.c2), o.c2);
    } else {
      line(o.l1 + ' ' + o.l2, cy, size, o.c1, shade(o.c1), o.glow);
    }
    if (o.tagline) {
      const ty = cy + (stacked && o.l2 ? size * 1.45 : size * 0.95);
      let ts = size * 0.26;
      ctx.font = `700 ${ts}px ${o.font}`;
      if (ctx.measureText(o.tagline).width > maxW * 0.95) { ts *= maxW * 0.95 / ctx.measureText(o.tagline).width; ctx.font = `700 ${ts}px ${o.font}`; }
      const w = ctx.measureText(o.tagline).width + size * 0.6;
      const bg = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
      bg.addColorStop(0, 'rgba(0,0,0,0)'); bg.addColorStop(0.2, 'rgba(4,8,20,0.8)'); bg.addColorStop(0.8, 'rgba(4,8,20,0.8)'); bg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bg; ctx.fillRect(cx - w / 2, ty - size * 0.22, w, size * 0.44);
      ctx.fillStyle = o.tagColor; ctx.shadowColor = o.tagColor; ctx.shadowBlur = 12;
      ctx.fillText(o.tagline.split('').join(String.fromCharCode(8202)), cx, ty);
    }
    ctx.restore();
  }
  function shade(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = ((n >> 16) & 255) * 0.55, g = ((n >> 8) & 255) * 0.55, b = (n & 255) * 0.55;
    return `rgb(${r | 0},${g | 0},${b | 0})`;
  }

  /** Paint one cover frame. focus = {fx, fy} crop anchor in the game frame (0..1). */
  S.paintCover = (ctx, W, H, focus = {}) => {
    const src = game();
    ctx.fillStyle = '#04060f'; ctx.fillRect(0, 0, W, H);
    fit(ctx, src, 0, 0, W, H, 'cover', focus.fx ?? 0.5, focus.fy ?? 0.5);
    // readability: top gradient behind the logo + vignette
    const portrait = H > W * 1.2;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(3,5,14,0.82)'); g.addColorStop(portrait ? 0.32 : 0.42, 'rgba(3,5,14,0.25)'); g.addColorStop(0.75, 'rgba(3,5,14,0)'); g.addColorStop(1, 'rgba(3,5,14,0.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const v = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    const size = portrait ? W * 0.135 : W >= H * 1.5 ? H * 0.115 : W * 0.115;
    logo(ctx, W / 2, portrait ? H * 0.13 : H * (W >= H * 1.5 ? 0.2 : 0.17), size, true);
  };

  S.covers = {};
  /** paint a cover from the current game frame, keep it (reused as the video intro) and return a PNG data URL */
  S.cover = (W, H, focus) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    S.paintCover(c.getContext('2d'), W, H, focus);
    S.covers[W + 'x' + H] = c;
    return c.toDataURL('image/png');
  };

  /** use a finished cover image (data URL) as the intro frame of a W×H video */
  S.setIntro = (W, H, url) => new Promise((res) => {
    const img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; fit(c.getContext('2d'), img, 0, 0, W, H, 'cover'); S.covers[W + 'x' + H] = c; res(true); };
    img.onerror = () => res(false);
    img.src = url;
  });

  S.caption = (text) => { S.cap = { text, t0: performance.now() }; };

  /** start recording: W×H, the first `intro` seconds show the cover then crossfade to live play */
  S.start = ({ W, H, intro = 1.3, focus = {} }) => {
    frozen = null;
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const ctx = out.getContext('2d');
    let coverCv = S.covers[W + 'x' + H];
    if (!coverCv) { coverCv = document.createElement('canvas'); coverCv.width = W; coverCv.height = H; S.paintCover(coverCv.getContext('2d'), W, H, focus); }
    const small = document.createElement('canvas'); small.width = 96; small.height = Math.round(96 * H / W) || 96;
    const portrait = H > W * 1.2;
    let layer = null;
    // WebCodecs H.264 + mp4-muxer (window.Mp4Muxer): constant 30 fps, proper duration, fast-start MP4
    const FPS = 30;
    const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: FPS }, fastStart: 'in-memory' });
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => console.error('encoder', e) });
    enc.configure({ codec: portrait ? 'avc1.640032' : 'avc1.640032', width: W, height: H, bitrate: S.opt.bitrate || (portrait ? 9e6 : 12e6), framerate: FPS, latencyMode: 'realtime', avc: { format: 'avc' } });
    const mime = 'video/mp4 (webcodecs avc)';
    const t0 = performance.now();
    const st = { enc, muxer, running: true, outroAt: 0, frames: 0, mime, next: 0, dups: 0, pausedAt: 0, pausedMs: 0 };
    S.pause = () => { if (!st.pausedAt) st.pausedAt = performance.now(); };
    S.resume = () => { if (st.pausedAt) { st.pausedMs += performance.now() - st.pausedAt; st.pausedAt = 0; } };
    const frame = () => {
      if (!st.running) return;
      if (st.pausedAt) { requestAnimationFrame(frame); return; }
      const t = (performance.now() - t0 - st.pausedMs) / 1000;
      const src = game();
      if (portrait) {
        // blurred backdrop from the game, logo on top, gameplay framed in the middle, caption below
        const sg = small.getContext('2d'); fit(sg, src, 0, 0, small.width, small.height, 'cover');
        ctx.imageSmoothingEnabled = true; ctx.drawImage(small, 0, 0, W, H);
        ctx.fillStyle = 'rgba(3,6,16,0.62)'; ctx.fillRect(0, 0, W, H);
        const gh = W * src.height / src.width, gy = H * 0.5 - gh / 2 + H * 0.04;
        // logo + the glowing frame are static: painted once (blurred shadows every frame made the page lag and
        // the recorder fill the gaps with duplicated frames)
        if (!layer || layer.gh !== gh) {
          layer = document.createElement('canvas'); layer.width = W; layer.height = H; layer.gh = gh;
          const lg = layer.getContext('2d');
          logo(lg, W / 2, H * 0.12, W * 0.12, true);
          lg.save(); lg.shadowColor = S.opt.glow; lg.shadowBlur = 30; lg.fillStyle = '#000'; lg.fillRect(0, gy, W, gh); lg.restore();
        }
        ctx.drawImage(layer, 0, 0);
        ctx.drawImage(src, 0, gy, W, gh);
        ctx.fillStyle = S.opt.glow; ctx.fillRect(0, gy - 3, W, 3); ctx.fillRect(0, gy + gh, W, 3);
        drawCaption(ctx, W, H, gy + gh + (H - gy - gh) * 0.42, W * 0.055);
      } else {
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
        fit(ctx, src, 0, 0, W, H, 'cover');
        drawCaption(ctx, W, H, H * 0.88, H * 0.05);
      }
      // intro cover + crossfade
      if (t < intro + 0.5) { ctx.globalAlpha = Math.max(0, Math.min(1, (intro + 0.5 - t) / 0.5)); ctx.drawImage(coverCv, 0, 0); ctx.globalAlpha = 1; }
      // outro fade back to the cover
      if (st.outroAt) { const k = Math.min(1, (performance.now() - st.outroAt) / 600); ctx.globalAlpha = k; ctx.drawImage(coverCv, 0, 0); ctx.globalAlpha = 1; }
      // emit as many 30 fps frames as real time has advanced (duplicates if the page lagged)
      let emitted = 0;
      while (st.next <= t * FPS) {
        if (emitted++) st.dups++;
        const vf = new VideoFrame(out, { timestamp: Math.round(st.next * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
        enc.encode(vf, { keyFrame: st.next % (FPS * 2) === 0 });
        vf.close();
        st.next++;
        st.frames++;
      }
      requestAnimationFrame(frame);
    };
    function drawCaption(ctx, W, H, y, size) {
      const c = S.cap; if (!c.text) return;
      const age = (performance.now() - c.t0) / 1000;
      const a = Math.min(1, age / 0.25);
      ctx.save(); ctx.globalAlpha = a;
      ctx.font = `800 ${size}px ${S.opt.font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      // long captions shrink to fit the frame instead of running off both edges (portrait)
      const tw = ctx.measureText(c.text).width;
      if (tw + size * 1.4 > W * 0.94) { size *= (W * 0.94) / (tw + size * 1.4); ctx.font = `800 ${size}px ${S.opt.font}`; }
      const w = Math.min(W * 0.94, ctx.measureText(c.text).width + size * 1.4);
      const x = W / 2 - w / 2 + (1 - a) * 30;
      ctx.fillStyle = 'rgba(4,8,20,0.82)';
      ctx.beginPath(); ctx.moveTo(x + size * 0.4, y - size * 0.8); ctx.lineTo(x + w, y - size * 0.8); ctx.lineTo(x + w - size * 0.4, y + size * 0.8); ctx.lineTo(x, y + size * 0.8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = S.opt.glow; ctx.fillRect(x + size * 0.4, y - size * 0.8, w * 0.3, 3);
      ctx.fillStyle = '#ffffff'; ctx.shadowColor = S.opt.glow; ctx.shadowBlur = 10;
      ctx.fillText(c.text, W / 2 + (1 - a) * 30, y + 1);
      ctx.restore();
    }
    requestAnimationFrame(frame);
    S.rec = st;
    return mime;
  };
  S.outro = () => { if (S.rec) S.rec.outroAt = performance.now(); };
  S.stop = async () => {
    const st = S.rec;
    st.running = false;
    await st.enc.flush();
    st.muxer.finalize();
    const buf = new Uint8Array(st.muxer.target.buffer);
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { b64: btoa(bin), frames: st.frames, dups: st.dups, mime: st.mime };
  };
  window.__store = S;
})();
