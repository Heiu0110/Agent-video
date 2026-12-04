import type {Json} from '../../orchestrator/runtime.ts';
import {list, object, requireValid, string} from '../s01/input.ts';

export const strategies = {VECTOR_FIRST: 'IMPLEMENTED', RASTER_SEGMENTATION: 'NOT_IMPLEMENTED',
  REFERENCE_COMPOSITING: 'NOT_IMPLEMENTED'} as const;
export const keyOf = (value: unknown, label: string) => {
  const key = string(value, label);
  requireValid(/^[a-z][a-z0-9-]{0,63}$/.test(key), 'Invalid ' + label);
  return key;
};

export function numberIn(value: unknown, min: number, max: number, label: string): number {
  requireValid(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max, 'Invalid ' + label);
  return value;
}

export function vectorCanvas(value: Json) {
  const data = object(value, 'Canvas');
  const width = numberIn(data.width, 1, 4096, 'canvas width');
  const height = numberIn(data.height, 1, 4096, 'canvas height');
  requireValid(Number.isInteger(width) && Number.isInteger(height), 'Canvas must use integer units');
  return {width, height, origin: 'TOP_LEFT' as const, pivotUnits: 'NORMALIZED_CANVAS' as const};
}

const hex = /^#[a-fA-F0-9]{6}$/;
const counts = new Map([['M', 2], ['L', 2], ['C', 6], ['Q', 4], ['Z', 0]]);
type Point = [number, number];
type Bounds = [number, number, number, number];

function pathContours(path: string): Point[][] {
  const tokens = path.split(' ');
  const contours: Point[][] = [];
  let contour: Point[] = [];
  for (let i = 0; i < tokens.length;) {
    const command = tokens[i++];
    if (command === 'M') {
      contour = [];
      contours.push(contour);
    }
    const count = counts.get(command)!;
    for (let end = i + count; i < end; i += 2) contour.push([Number(tokens[i]), Number(tokens[i+1])]);
  }
  return contours;
}

function paintedBounds(contours: Point[][], fill: boolean, strokeWidth: number): Bounds[] {
  return contours.flatMap((points): Bounds[] => {
    const first = points[0];
    const second = points.find(([x,y]) => x !== first[0] || y !== first[1]);
    if (!second) return [];
    const area = fill && points.some(([x,y]) =>
      (second[0]-first[0])*(y-first[1]) !== (second[1]-first[1])*(x-first[0]));
    if (!area && strokeWidth === 0) return [];
    const margin = strokeWidth / 2;
    return [[Math.min(...points.map(([x])=>x))-margin,Math.min(...points.map(([,y])=>y))-margin,
      Math.max(...points.map(([x])=>x))+margin,Math.max(...points.map(([,y])=>y))+margin]];
  });
}
function svgPath(value: Json): string {
  const tokens = string(value, 'SVG path').trim().split(/\s+/);
  requireValid(tokens.length <= 4096 && tokens[0] === 'M', 'SVG path must start with M');
  for (let i = 0; i < tokens.length;) {
    const count = counts.get(tokens[i++]);
    requireValid(count !== undefined && i + count <= tokens.length, 'Unsupported SVG path command');
    for (const token of tokens.slice(i, i + count)) {
      requireValid(/^-?\d+(?:\.\d+)?$/.test(token), 'Invalid SVG path coordinate');
      numberIn(Number(token), -16000, 16000, 'SVG path coordinate');
    }
    i += count;
  }
  return tokens.join(' ');
}

export function colors(value: Json) {
  const gradients = new Map<string, string>();
  for (const item of list(value, 'Gradients')) {
    const data = object(item, 'Gradient');
    const key = keyOf(data.key, 'gradient key');
    requireValid(!gradients.has(key), 'Duplicate gradient key');
    const tag = data.kind === 'vertical' ? 'linearGradient' : data.kind === 'radial' ? 'radialGradient' : null;
    requireValid(tag, 'Unsupported gradient');
    let position = -1;
    const stops = list(data.stops, 'Gradient stops').map((value) => {
      const stop = object(value, 'Gradient stop');
      const color = string(stop.color, 'Stop color');
      const offset = numberIn(stop.offset, 0, 1, 'stop offset');
      requireValid(hex.test(color) && offset >= position, 'Invalid or unordered gradient stop');
      position = offset;
      const opacity = numberIn(stop.opacity ?? 1, 0, 1, 'stop opacity');
      return `<stop offset="${offset}" stop-color="${color}" stop-opacity="${opacity}"/>`;
    });
    requireValid(stops.length >= 2, 'Gradient requires two stops');
    gradients.set(key, `<${tag} id="paint-${key}"${tag === 'linearGradient' ? ' x2="0" y2="1"' : ''}>${stops.join('')}</${tag}>`);
  }
  return gradients;
}

export function shapes(value: Json, gradients: ReturnType<typeof colors>) {
  const paint = (value: Json) => {
    const color = string(value, 'SVG paint');
    if (hex.test(color) || color === 'none') return color;
    requireValid(color.startsWith('@') && gradients.has(color.slice(1)), 'Unsafe or unknown SVG paint');
    return 'url(#paint-' + color.slice(1) + ')';
  };
  const result = list(value, 'Vector shapes').map((value) => {
    const data = object(value, 'Vector shape');
    const numeric = (field: string, min = -16000) => numberIn(data[field], min, 16000, field);
    const type = data.type;
    let geometry: string;
    let contours: Point[][];
    if (type === 'path') {
      const d = svgPath(data.d);
      geometry = `d="${d}"`;
      contours = pathContours(d);
    } else if (type === 'ellipse') {
      const [cx,cy,rx,ry] = [numeric('cx'),numeric('cy'),numeric('rx',0.01),numeric('ry',0.01)];
      geometry = `cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"`;
      contours = [[[cx-rx,cy-ry],[cx+rx,cy-ry],[cx+rx,cy+ry]]];
    } else if (type === 'rect') {
      const [x,y,w,h] = [numeric('x'),numeric('y'),numeric('width',0.01),numeric('height',0.01)];
      geometry = `x="${x}" y="${y}" width="${w}" height="${h}"`;
      contours = [[[x,y],[x+w,y],[x+w,y+h]]];
    } else throw new Error('Unsupported SVG shape');
    const fill = paint(data.fill ?? 'none');
    const stroke = paint(data.stroke ?? 'none');
    const width = numberIn(data.strokeWidth ?? 1, 0, 1024, 'stroke width');
    const opacity = numberIn(data.opacity ?? 1, 0, 1, 'shape opacity');
    const visiblePaint = (paint: string) => paint.startsWith('url(#paint-') ?
      [...gradients.get(paint.slice(11,-1))!.matchAll(/stop-opacity="([^"]+)"/g)].some((match) => Number(match[1]) > 0) : paint !== 'none';
    const bounds = opacity > 0 ? paintedBounds(contours, visiblePaint(fill), visiblePaint(stroke) ? width : 0) : [];
    const attributes = `fill="${fill}" stroke="${stroke}" stroke-width="${width}" opacity="${opacity}" stroke-linecap="round" stroke-linejoin="round"`;
    return {geometry: type + ' ' + geometry, attributes, bounds, xml: `<${type} ${geometry} ${attributes}/>`};
  });
  return result;
}

export function vectorFile(canvas: ReturnType<typeof vectorCanvas>, gradients: ReturnType<typeof colors>, content: string) {
  const refs = new Set([...content.matchAll(/url\(#paint-([a-z0-9-]+)\)/g)].map((match) => match[1]));
  const definitions = [...refs].map((key) => gradients.get(key)).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}"><defs>${definitions}</defs>${content}</svg>\n`;
}
