import L from 'leaflet';
import { SELECTED_MAP_PIN } from './map-marker-selection';
import { geometry, type PinType, markerHeight, resolveMapMarkerLabelStyle } from './map-marker-style';

export type CanvasMapMarker = {
  selected?: boolean;
  /** Edge around the selected pin. */
  outlineColor?: string;
  pinType?: PinType;
  latitude: number; longitude: number; color: string; label: string | null;
  size: number; anchorX: number; anchorY: number; zIndex: number;
};

// Leaflet normally moves every transparent hit target on every pinch frame.
// Keep the final positions and keyboard support without those DOM writes.
export function deferTargetZoom(map: L.Map, marker: L.Marker) {
  const update = marker.getEvents?.().zoom;
  if (!update) return;
  map.off('zoom', update, marker);
  map.on('zoomend', update, marker);
  return () => {
    map.off('zoomend', update, marker);
    if (map.hasLayer(marker)) map.on('zoom', update, marker);
  };
}

type Sprite = { image: HTMLCanvasElement; sx: number; sy: number; width: number; height: number };

function spriteHeight(record: CanvasMapMarker) {
  if (record.selected && !record.pinType) return SELECTED_MAP_PIN.height;
  return record.size <= 18 ? record.size : markerHeight(record.size);
}

/** One composited visual layer; individual Leaflet markers retain input/a11y. */
export class CanvasMapMarkers {
  private records = new Map<symbol, CanvasMapMarker>();
  private sprites = new Map<string, Sprite>();
  private sheet: HTMLCanvasElement | null = null;
  private column = 0;
  private row = 0;
  private rowHeight = 0;
  private canvas: HTMLCanvasElement | null = null;
  private overlay: L.ImageOverlay | null = null;
  private frame: number | null = null;
  private bounds: L.LatLngBounds | null = null;
  private width = 0;
  private height = 0;
  private draws = 0;
  private ratio = 1;
  private zooming = false;

  private live: HTMLCanvasElement | null = null;
  private animation: number | null = null;
  private baseZoom = 0;
  private pins: { x: number; y: number; dx: number; dy: number; sprite: Sprite; z: number }[] = [];

  constructor(private map: L.Map) {}

  attach() {
    const canvas = document.createElement('canvas');
    if (!canvas.getContext?.('2d') || typeof Path2D === 'undefined') return false;
    this.canvas = canvas;
    canvas.className = 'hwb-marker-canvas';
    canvas.style.pointerEvents = 'none';
    canvas.setAttribute('aria-hidden', 'true');
    this.ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.map.on('resize', this.schedule);
    this.map.on('zoomstart', this.onZoomStart);
    this.map.on('zoom', this.onZoom);
    this.map.on('zoomanim', this.onAnimate);
    this.map.on('zoomend', this.onZoomEnd);
    this.map.on('move', this.checkBuffer);
    return true;
  }

  detach() {
    this.map.off('resize', this.schedule);
    this.map.off('zoomstart', this.onZoomStart);
    this.map.off('zoom', this.onZoom);
    this.map.off('zoomanim', this.onAnimate);
    this.map.off('zoomend', this.onZoomEnd);
    this.map.off('move', this.checkBuffer);
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.stopLive();
    this.overlay?.remove();
    this.overlay = null;
    this.canvas = null;
    this.bounds = null;
    this.zooming = false;
    this.sprites.clear();
    this.sheet = null;
  }

  set(key: symbol, record: CanvasMapMarker) { this.records.set(key, record); this.schedule(); }
  delete(key: symbol) { this.records.delete(key); this.schedule(); }

  private onZoomStart = () => {
    if (this.live) this.stopLive();
    this.zooming = true;
    if (!this.overlay) return;
    this.baseZoom = this.map.getZoom();
    this.pins = Array.from(this.records.values(), record => {
      const { x, y } = this.map.project([record.latitude, record.longitude]);
      const height = spriteHeight(record);
      return { x, y, dx: Math.round(record.size * record.anchorX) + 8,
        dy: Math.round(height * record.anchorY) + 8, sprite: this.sprite(record), z: record.zIndex };
    });
    const live = document.createElement('canvas');
    const size = this.map.getSize();
    live.width = Math.ceil(size.x * this.ratio);
    live.height = Math.ceil(size.y * this.ratio);
    live.style.width = size.x + 'px';
    live.style.height = size.y + 'px';
    live.style.zIndex = '0';
    live.style.pointerEvents = 'none';
    live.setAttribute('aria-hidden', 'true');
    live.className = 'leaflet-layer hwb-marker-live';
    this.map.getPane('markerPane')!.prepend(live);
    this.live = live;
  };

  private stopLive() {
    if (this.animation !== null) cancelAnimationFrame(this.animation);
    this.animation = null;
    this.live?.remove();
    this.live = null;
    this.pins = [];
    if (this.canvas) this.canvas.style.visibility = '';
  }

  // Leaflet already coalesces pinch moves into one zoom event per frame.
  private onZoom = () => {
    if (!this.live || this.animation !== null) return;
    const origin = this.map.getPixelOrigin();
    this.paintLive(this.map.getZoomScale(this.map.getZoom(), this.baseZoom), -origin.x, -origin.y);
  };

  private onAnimate = () => {
    if (!this.live || !this.bounds || !this.canvas || this.animation !== null) return;
    // During CSS snap/scroll zoom Leaflet immediately reports the destination.
    // Follow the overlay's actual eased transform, including off-centre zooms.
    const origin = this.map.project(this.bounds.getNorthWest());
    const scale = this.map.getZoomScale(this.map.getZoom(), this.baseZoom);
    const canvas = this.canvas;
    const tick = () => {
      if (!this.zooming) return;
      const matrix = new DOMMatrixReadOnly(getComputedStyle(canvas).transform);
      this.paintLive(scale * matrix.a, matrix.e - origin.x * matrix.a, matrix.f - origin.y * matrix.a);
      this.animation = requestAnimationFrame(tick);
    };
    this.animation = requestAnimationFrame(tick);
  };

  private paintLive(scale: number, x: number, y: number) {
    const live = this.live!;
    const offset = this.map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(live, offset);
    const context = live.getContext('2d')!;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    const width = live.width / this.ratio;
    const height = live.height / this.ratio;
    context.clearRect(0, 0, width, height);
    this.pins.sort((a, b) => Math.round(a.y * scale) + a.z - (Math.round(b.y * scale) + b.z));
    for (const pin of this.pins) {
      const left = Math.round(pin.x * scale + x - offset.x) - pin.dx;
      const top = Math.round(pin.y * scale + y - offset.y) - pin.dy;
      const w = pin.sprite.width / this.ratio;
      const h = pin.sprite.height / this.ratio;
      if (left >= width || top >= height || left + w <= 0 || top + h <= 0) continue;
      const sprite = pin.sprite;
      context.drawImage(sprite.image, sprite.sx, sprite.sy, sprite.width, sprite.height, left, top, w, h);
    }
    this.canvas!.style.visibility = 'hidden';
  }

  private onZoomEnd = () => { this.zooming = false; this.schedule(); };

  private schedule = () => {
    if (!this.canvas || this.frame !== null || this.zooming) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      if (!this.zooming) this.draw();
    });
  };

  private checkBuffer = () => {
    if (!this.bounds || this.zooming) return;
    const point = this.map.latLngToContainerPoint(this.bounds.getNorthWest());
    const size = this.map.getSize();
    // Long flings may cross the prepainted margin. Refill at that boundary,
    // rather than painting every marker on every touchmove.
    const north = this.bounds.getNorth() < 85.05 && point.y > -64;
    const south = this.bounds.getSouth() > -85.05 && point.y + this.height < size.y + 64;
    if (point.x > -64 || north || point.x + this.width < size.x + 64 || south) this.schedule();
  };

  private sprite(record: CanvasMapMarker) {
    const key = `${record.pinType}:${record.color}:${record.label}:${record.size}:${record.selected ? record.outlineColor ?? true : false}`;
    const cached = this.sprites.get(key);
    if (cached) return cached;
    const width = record.size;
    const height = spriteHeight(record);
    // Pack pins into shared textures to avoid switching source canvases for each draw.
    const w = Math.ceil((width + 16) * this.ratio);
    const h = Math.ceil((height + 16) * this.ratio);
    if (this.sheet && this.column + w > this.sheet.width) {
      this.row += this.rowHeight;
      this.rowHeight = this.column = 0;
    }
    if (!this.sheet || this.row + h > this.sheet.height) {
      this.sheet = document.createElement('canvas');
      this.sheet.width = this.sheet.height = this.records.size < 16 ? 256 : 1024;
      this.column = this.row = this.rowHeight = 0;
    }
    const sprite = { image: this.sheet, sx: this.column, sy: this.row, width: w, height: h };
    this.column += w;
    this.rowHeight = Math.max(this.rowHeight, h);
    const context = this.sheet.getContext('2d')!;
    context.save();
    context.translate(sprite.sx, sprite.sy);
    context.beginPath();
    context.rect(0, 0, w, h);
    context.clip();
    context.scale(this.ratio, this.ratio);
    context.translate(8, 8);
    if (record.selected && !record.pinType) {
      const pin = SELECTED_MAP_PIN;
      context.scale(width / pin.width, height / pin.height);
      context.fillStyle = pin.color;
      context.fill(new Path2D(pin.path));
      context.beginPath();
      context.arc(pin.dotX, pin.dotY, pin.dotRadius, 0, Math.PI * 2);
      context.fillStyle = pin.dotColor;
      context.fill();
    } else if (record.size <= 18) {
      context.beginPath(); context.arc(width / 2, height / 2, width / 2 - 2, 0, Math.PI * 2);
      context.fillStyle = record.color; context.fill();
      context.strokeStyle = '#fff'; context.lineWidth = 2; context.stroke();
    } else {
      context.scale(width / geometry.width, height / geometry.height);
      const path = new Path2D(geometry.pinPath);
      // Bake the shadow once per visual, not as 222 live CSS filters.
      context.shadowColor = 'rgba(20,30,20,0.24)'; context.shadowBlur = 2.2;
      context.shadowOffsetY = 4;
      context.fillStyle = '#fff'; context.fill(path, 'evenodd');
      context.shadowColor = 'transparent';
      if (record.selected) {
        context.strokeStyle = record.outlineColor ?? geometry.outlineColors.light; context.lineWidth = 6; context.stroke(path);
      }
      context.strokeStyle = '#fff'; context.lineWidth = 4; context.stroke(path);
      context.fillStyle = record.color; context.fill(path, 'evenodd');
      const label = record.label ?? '';
      const badge = resolveMapMarkerLabelStyle(label || '--');
      context.beginPath();
      context.roundRect((geometry.width - badge.badgeWidth) / 2, geometry.badgeY - geometry.badgeHeight / 2,
        badge.badgeWidth, geometry.badgeHeight, geometry.badgeHeight / 2);
      context.fillStyle = '#fff'; context.fill();
      if (record.pinType === 'special') context.fill(new Path2D(geometry.starPath));
      context.font = `700 ${badge.fontSize}px Arial, Helvetica, sans-serif`;
      context.textAlign = 'center'; context.textBaseline = 'middle';
      context.fillStyle = geometry.textColor; context.fillText(label, geometry.width / 2, geometry.labelY);
    }
    context.restore();
    this.sprites.set(key, sprite);
    return sprite;
  }

  private draw() {
    if (!this.canvas) return;
    const size = this.map.getSize();
    const padding = Math.min(512, Math.max(256, size.x));
    this.width = size.x + padding * 2;
    this.height = size.y + padding * 2;
    this.bounds = L.latLngBounds(
      this.map.containerPointToLatLng(L.point(-padding, -padding)),
      this.map.containerPointToLatLng(L.point(size.x + padding, size.y + padding))
    );
    const origin = this.map.latLngToLayerPoint(this.bounds.getNorthWest());
    const end = this.map.latLngToLayerPoint(this.bounds.getSouthEast());
    // At world zoom the buffer may exceed Web Mercator's latitude limits.
    // Match the projected overlay size instead of stretching the marker bitmap.
    this.width = Math.max(1, end.x - origin.x);
    this.height = Math.max(1, end.y - origin.y);
    const pixelWidth = Math.ceil(this.width * this.ratio);
    const pixelHeight = Math.ceil(this.height * this.ratio);
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    const context = this.canvas.getContext('2d')!;
    context.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    context.clearRect(0, 0, pixelWidth / this.ratio, pixelHeight / this.ratio);
    const projected = [];
    for (const record of this.records.values()) {
      const point = this.map.latLngToLayerPoint([record.latitude, record.longitude]);
      const height = spriteHeight(record);
      const x = point.x - origin.x - Math.round(record.size * record.anchorX) - 8;
      const y = point.y - origin.y - Math.round(height * record.anchorY) - 8;
      if (x + record.size + 16 <= 0 || y + height + 16 <= 0 ||
          x >= this.width || y >= this.height) continue;
      projected.push({ record, order: point.y + record.zIndex, x, y });
    }
    projected.sort((a, b) => a.order - b.order);
    for (const { record, x, y } of projected) {
      const sprite = this.sprite(record);
      context.drawImage(sprite.image, sprite.sx, sprite.sy, sprite.width, sprite.height,
        x, y, sprite.width / this.ratio, sprite.height / this.ratio);
    }
    if (!this.overlay) {
      // Reuse Leaflet's geographic positioning and zoom animation, replacing
      // only its image creation with our existing canvas (no bitmap readback).
      const canvas = this.canvas;
      class Overlay extends L.ImageOverlay {
        _initImage() {
          (this as unknown as { _image: HTMLCanvasElement })._image = canvas;
          canvas.classList.add('leaflet-image-layer', 'leaflet-zoom-animated', 'hwb-marker-canvas');
          canvas.style.zIndex = '0';
        }
      }
      this.overlay = new Overlay('', this.bounds, {
        pane: 'markerPane', interactive: false, zIndex: 0, className: 'hwb-marker-canvas',
      }).addTo(this.map);
    } else this.overlay.setBounds(this.bounds);
    this.stopLive();
    this.canvas.dataset.recordCount = String(this.records.size);
    this.canvas.dataset.drawCount = String(++this.draws);
    this.canvas.dataset.spriteCount = String(this.sprites.size);
  }
}
