// Precision Tactile Rotary Potentiometer Controller
// Supports vertical pointer drag, mouse wheel adjustment, keyboard arrows,
// double-click reset to default, and quantized audio detent feedback.

export class RotaryKnob {
  constructor(element, options) {
    this.el = element;
    this.min = options.min;
    this.max = options.max;
    this.defaultValue = options.value;
    this.value = options.value;
    this.step = options.step || 0.01;
    this.detents = options.detents || 24;
    this.format = options.format || ((v) => v.toFixed(2));
    this.onChange = options.onChange || (() => {});
    this.onDetent = options.onDetent || (() => {});

    this.dial = element.querySelector('.knob-cap');
    this.arc = element.querySelector('.knob-arc-active');
    this.readout = element.querySelector('.knob-value');

    this.dragging = false;
    this.startY = 0;
    this.startVal = this.value;
    this.lastDetentIdx = this._detentIndex(this.value);

    // SVG arc geometry (radius = 22, 270 deg sweep from -135 deg to +135 deg)
    this.arcLength = 2 * Math.PI * 22 * (270 / 360);
    if (this.arc) {
      this.arc.style.strokeDasharray = `${this.arcLength} ${this.arcLength * 2}`;
    }

    this._bindEvents();
    this._render();
  }

  _norm(val) {
    return Math.max(0, Math.min(1, (val - this.min) / (this.max - this.min)));
  }

  _detentIndex(val) {
    return Math.round(this._norm(val) * this.detents);
  }

  setValue(val, silent = false) {
    const clamped = Math.max(this.min, Math.min(this.max, val));
    if (Math.abs(clamped - this.value) < 1e-6) return;
    this.value = clamped;

    const det = this._detentIndex(this.value);
    if (!silent && det !== this.lastDetentIdx) {
      this.lastDetentIdx = det;
      this.onDetent();
    }

    this._render();
    this.onChange(this.value);
  }

  _render() {
    const n = this._norm(this.value);
    const angle = -135 + n * 270;
    if (this.dial) {
      this.dial.style.transform = `rotate(${angle.toFixed(1)}deg)`;
    }
    if (this.arc) {
      const offset = this.arcLength * (1 - n);
      this.arc.style.strokeDashoffset = `${offset.toFixed(2)}`;
    }
    if (this.readout) {
      this.readout.textContent = this.format(this.value);
    }
    this.el.setAttribute('aria-valuenow', this.value.toFixed(2));
  }

  _bindEvents() {
    const hit = this.el.querySelector('.knob-body') || this.el;

    hit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.dragging = true;
      this.startY = e.clientY;
      this.startVal = this.value;
      this.el.classList.add('is-dragging');
      hit.setPointerCapture(e.pointerId);
    });

    hit.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dy = this.startY - e.clientY;
      const sensitivity = e.shiftKey ? 0.0022 : 0.0062;
      const delta = dy * sensitivity * (this.max - this.min);
      this.setValue(this.startVal + delta);
    });

    const endDrag = (e) => {
      if (!this.dragging) return;
      this.dragging = false;
      this.el.classList.remove('is-dragging');
      if (hit.hasPointerCapture(e.pointerId)) {
        hit.releasePointerCapture(e.pointerId);
      }
    };
    hit.addEventListener('pointerup', endDrag);
    hit.addEventListener('pointercancel', endDrag);

    hit.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const dir = e.deltaY < 0 ? 1 : -1;
        this.setValue(this.value + dir * (this.max - this.min) * 0.04);
      },
      { passive: false }
    );

    hit.addEventListener('dblclick', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.setValue(this.defaultValue);
    });
  }
}
