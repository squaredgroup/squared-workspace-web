import { h } from '../ui.js';

const outline = 'M-36 4 C-39 -10 -24 -24 -9 -29 C3 -34 14 -37 23 -33 C34 -30 39 -23 39 -12 C40 0 36 13 29 21 C21 30 11 35 1 35 C-18 36 -34 24 -36 4 Z';

export function followPointer(node, distance) {
  node.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    const rect = node.getBoundingClientRect();
    node.style.setProperty('--pointer-x', ((event.clientX - rect.left) / rect.width - .5) * distance + 'px');
    node.style.setProperty('--pointer-y', ((event.clientY - rect.top) / rect.height - .5) * distance + 'px');
  });
  node.addEventListener('pointerleave', () => {
    node.style.removeProperty('--pointer-x');
    node.style.removeProperty('--pointer-y');
  });
  return node;
}

class SquadAvatar extends HTMLElement {
  connectedCallback() { this.startAnimation?.(); }
  disconnectedCallback() { this.stopAnimation?.(); }
}
if (!customElements.get('squad-avatar')) customElements.define('squad-avatar', SquadAvatar);

export function galet(size = 158, { decorative = false } = {}) {
  const shape = h('squad-avatar', { class: 'squad-galet', style: { '--galet-size': size + 'px' },
    role: decorative ? null : 'img', 'aria-hidden': decorative ? 'true' : null,
    'aria-label': decorative ? null : 'Squad, assistant Workspace' });
  const canvas = h('canvas', { width: size * 2, height: size * 2, 'aria-hidden': 'true' });
  shape.append(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return shape;

  const shell = new Path2D(outline);
  const glint = new Path2D('M-31 14 C-15 39 13 39 32 11');
  const smile = new Path2D('M-3.1 9.5 Q0 12.8 3.1 9.5');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const pearl = ctx.createRadialGradient(-16, -20, 1, -16, -20, 62);
  for (const [stop, color] of [[0, '#f8f8fe'], [.34, '#eef0fb'], [.68, '#dadcf0'], [1, '#b5bdd9']]) {
    pearl.addColorStop(stop, color);
  }
  // Rasterize the body once; only the pose and facial features change per frame.
  const body = document.createElement('canvas');
  body.width = body.height = 200;
  const layer = body.getContext('2d');
  layer.setTransform(2, 0, 0, 2, 100, 100);
  layer.fillStyle = pearl;
  layer.fill(shell);
  layer.save();
  layer.clip(shell);
  const edge = layer.createLinearGradient(-21, -27, 24, 30);
  edge.addColorStop(0, 'rgba(255,255,255,.94)');
  edge.addColorStop(.5, 'rgba(255,255,255,.16)');
  edge.addColorStop(1, 'rgba(155,163,197,.68)');
  layer.strokeStyle = edge;
  layer.lineWidth = 6;
  layer.filter = 'blur(3px)';
  layer.stroke(shell);
  layer.strokeStyle = 'rgba(255,255,255,.51)';
  layer.lineWidth = 1.8;
  layer.stroke(glint);
  layer.filter = 'none';
  const stipple = layer.createLinearGradient(-30, -25, 29, 26);
  stipple.addColorStop(0, 'rgba(0,0,0,.045)');
  stipple.addColorStop(1, 'rgba(0,0,0,.24)');
  layer.fillStyle = stipple;
  layer.beginPath();
  for (let y = -8; y <= 8; y++) {
    for (let x = -8; x <= 8; x++) {
      layer.moveTo(x * 4.45 + .39, y * 4.45);
      layer.arc(x * 4.45, y * 4.45, .39, 0, Math.PI * 2);
    }
  }
  layer.fill();
  layer.fillStyle = 'rgba(74,82,120,.32)';
  for (const y of [-22, -17.9]) for (const x of [12.5, 16.6]) {
    layer.beginPath();
    if (layer.roundRect) layer.roundRect(x, y, 2.6, 2.6, .67);
    else layer.rect(x, y, 2.6, 2.6);
    layer.fill();
  }
  layer.restore();

  let x = 0, y = 0, tx = 0, ty = 0, attention = 0, active = 0, frame = 0, started = 0;
  let visible = false, previous = 0;
  function paint(time) {
    const unit = canvas.width / 100;
    ctx.setTransform(unit, 0, 0, unit, canvas.width / 2, canvas.height / 2);
    ctx.clearRect(-50, -50, 100, 100);
    const breath = Math.sin(time * 1.55);
    const blink = Math.max(0, 1 - Math.abs(time % 4.85 - 3.65) / .12);
    ctx.save();
    ctx.translate(0, 43);
    ctx.scale(1 - .035 * breath, .14);
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 29);
    shadow.addColorStop(0, 'rgba(0,0,0,.17)');
    shadow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shadow;
    ctx.fillRect(-29, -29, 58, 58);
    ctx.restore();
    ctx.save();
    ctx.translate(x * 1.6, -1.45 * breath - 1.6 * attention);
    ctx.rotate((x * 4.2 + .95 * Math.sin(time * 1.12)) * Math.PI / 180);
    ctx.scale(1 - .011 * breath, 1 + .016 * breath);
    ctx.drawImage(body, -50, -50, 100, 100);
    ctx.translate(-1 + x * 5.3, 1 + y * 3.7);
    for (const eye of [-9.5, 9.5]) {
      ctx.save();
      ctx.translate(eye, 0);
      ctx.scale(1, 1 - .91 * blink);
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.75, 5.35, x * .087, 0, 2 * Math.PI);
      const pupil = ctx.createRadialGradient(-1.4, -3.8, 0, -1.4, -3.8, 8);
      pupil.addColorStop(0, '#383838');
      pupil.addColorStop(1, '#080808');
      ctx.fillStyle = pupil;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.67)';
      ctx.lineWidth = .55;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(-1.85 + x * .55, -3.7 + y * .45, .65, .85, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,.51)';
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = '#171717';
    ctx.lineWidth = 1.45;
    ctx.lineCap = 'round';
    ctx.stroke(smile);
    ctx.restore();
  }

  function tick(now) {
    frame = 0;
    if (!shape.isConnected || !visible || document.hidden || reduced.matches) return;
    if (!started) started = now;
    const delta = now - (previous || now - 16);
    if (delta >= (active ? 14 : 27)) {
      previous = now;
      const weight = 1 - Math.exp(-.014 * delta);
      x += (tx - x) * weight;
      y += (ty - y) * weight;
      attention += (active - attention) * weight;
      paint((now - started) / 1000);
    }
    frame = requestAnimationFrame(tick);
  }
  paint(0);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !frame) frame = requestAnimationFrame(tick);
  });
  shape.addEventListener('pointermove', event => {
    const rect = shape.getBoundingClientRect();
    const nx = (event.clientX - rect.left - rect.width / 2) / (rect.width * .39);
    const ny = (event.clientY - rect.top - rect.height / 2) / (rect.height * .36);
    const scale = Math.max(1, Math.hypot(nx, ny));
    tx = nx / scale;
    ty = ny / scale;
    active = 1;
    if (!frame) frame = requestAnimationFrame(tick);
  });
  for (const event of ['pointerleave', 'pointerup', 'pointercancel']) {
    shape.addEventListener(event, () => { tx = ty = active = 0; });
  }
  const motion = () => {
    if (!shape.isConnected) return;
    if (reduced.matches) { started = previous = x = y = tx = ty = active = attention = 0; paint(0); }
    else if (!frame) frame = requestAnimationFrame(tick);
  };
  shape.startAnimation = () => {
    observer.observe(shape);
    reduced.addEventListener('change', motion);
    document.addEventListener('visibilitychange', motion);
  };
  shape.stopAnimation = () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
    frame = 0;
    visible = false;
    reduced.removeEventListener('change', motion);
    document.removeEventListener('visibilitychange', motion);
  };
  return shape;
}
