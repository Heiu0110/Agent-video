import type {designAssets} from './design.ts';

type Design = ReturnType<typeof designAssets>;
type Content = Design['content'];
const escape = (text: string) => text.replace(/[&<>]/g, (char) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'}[char]!));
type Tile = {path: string; label: string; detail: string; marks?: string};

function sheet(title: string, tiles: Tile[], columns: number, canvas: Content['canvas'], files: Design['visualFiles']) {
  const cell = columns === 3 ? 310 : 216;
  const width = columns * cell + 28;
  const tileW = cell - 24;
  const tileH = Math.round(tileW * canvas.height / canvas.width);
  const block = tileH + 60;
  const height = 94 + Math.ceil(tiles.length / columns) * block;
  const content = tiles.map(({path, label, detail, marks}, index) => {
    const x = 24 + index % columns * cell;
    const y = 92 + Math.floor(index / columns) * block;
    const image = Buffer.from(files[path]).toString('base64');
    return `<g transform="translate(${x} ${y})"><rect width="${tileW}" height="${tileH}" fill="#163630" rx="8"/>
      <image href="data:image/svg+xml;base64,${image}" width="${tileW}" height="${tileH}"/>
      ${marks ? `<svg width="${tileW}" height="${tileH}" viewBox="0 0 ${canvas.width} ${canvas.height}">${marks}</svg>` : ''}
      <text y="${tileH + 23}" font-size="15" fill="#fff5df">${escape(label)}</text>
      <text y="${tileH + 42}" font-size="12" fill="#a7cca9">${escape(detail)}</text></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="100%" height="100%" fill="#102b25"/>
    <g font-family="Arial, sans-serif"><text x="24" y="53" font-size="27" fill="#fff5df">${escape(title)}</text>${content}</g></svg>\n`;
}

export function previews(content: Content, files: Design['visualFiles']) {
  const {canvas} = content;
  const shots = content.shots.map((shot, i) => ({
    path: shot.file.path, label: (i + 1) + ' · ' + shot.label,
    detail: String(Number(shot.shotRef.startMs) / 1000) + '–' + String(Number(shot.shotRef.endMs) / 1000) + ' s',
  }));
  const variants = content.layers.flatMap((layer) => layer.variants.filter((variant) => variant.geometry.length).map((variant) => ({
    path: variant.file.path, label: layer.key, detail: variant.key,
  })));
  const diagnostic = content.shots.map((shot, i) => {
    const layers = new Map(content.layers.map((layer) => [layer.key, layer]));
    const placements = new Map(shot.uses.map((use) => [use.layerKey, use.transform]));
    const transform = (key: string): number[] => {
      const [x, y, scale] = placements.get(key)!;
      const parent = layers.get(key)!.parentKey;
      if (!parent) return [x, y, scale];
      const [px, py, ps] = transform(parent);
      return [px + x * ps, py + y * ps, scale * ps];
    };
    const points = shot.uses.flatMap(({layerKey}) => {
      const layer = layers.get(layerKey)!;
      const [x, y, s] = transform(layerKey);
      const [u, v] = layer.pivot;
      const cx = x + u * canvas.width * s;
      const cy = y + v * canvas.height * s;
      const region = layer.identityLock.region;
      const outline = region ? `<rect x="${x + region[0] * canvas.width * s}" y="${y + region[1] * canvas.height * s}" width="${region[2] * canvas.width * s}" height="${region[3] * canvas.height * s}" fill="none" stroke="#ffc769" stroke-width="4" stroke-dasharray="12 8"/>` : '';
      return [{cx, cy, outline, layerKey}];
    }).sort((a,b) => a.cy - b.cy);
    let lastY = 24;
    const marks = points.map(({cx, cy, outline, layerKey}) => {
      const labelY = Math.max(lastY + 28, Math.min(cy, canvas.height - 190));
      lastY = labelY;
      const right = cx < canvas.width * .68;
      const labelX = cx + (right ? 33 : -33);
      return `${outline}<path d="M ${cx} ${cy} L ${labelX} ${labelY}" fill="none" stroke="#fff" stroke-width="2"/>
        <circle cx="${cx}" cy="${cy}" r="9" fill="#102b25" stroke="#ffffff" stroke-width="3"/>
        <text x="${labelX}" y="${labelY + 7}" text-anchor="${right ? 'start' : 'end'}" font-size="23" fill="#ffffff" stroke="#102b25" stroke-width="2" paint-order="stroke">${layerKey}</text>`;
    }).join('');
    return {...shots[i], detail: 'Pivot · vùng khóa nét đứt', marks};
  });
  return {
    'contact-sheet.svg': sheet('Six-shot contact sheet', shots, 3, canvas, files),
    'asset-sheet.svg': sheet('Asset components & state variants', variants, 5, canvas, files),
    'layer-pivot-diagnostic.svg': sheet('Layer pivots & locked vector regions', diagnostic, 3, canvas, files),
  };
}
