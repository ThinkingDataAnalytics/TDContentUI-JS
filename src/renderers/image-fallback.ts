/** A built-in, language-neutral illustration for unavailable images. */
export function createImageFallback(doc: Document): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('xmlns', ns);
  svg.setAttribute('width', '320');
  svg.setAttribute('height', '180');
  svg.setAttribute('viewBox', '0 0 320 180');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Image unavailable');
  svg.setAttribute('data-ui-image-fallback', '');
  svg.style.backgroundColor = '#EEF2F8';

  const add = (name: string, attributes: Record<string, string>) => {
    const element = doc.createElementNS(ns, name);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    svg.append(element);
  };
  add('rect', { width: '320', height: '180', fill: '#EEF2F8' });
  add('rect', { x: '130', y: '60', width: '60', height: '60', rx: '16', fill: '#DFE6F2' });
  add('path', {
    d: 'M151 76h22a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4h-26a4 4 0 0 1-4-4V80a4 4 0 0 1 4-4h4 M144 99l8-8 5 5 7-8 12 11',
    fill: 'none',
    stroke: '#64748B',
    'stroke-width': '2.5',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
  });
  add('circle', { cx: '153', cy: '84', r: '2', fill: '#64748B' });
  add('path', {
    d: 'M145 75l30 30',
    stroke: '#DFE6F2',
    'stroke-width': '6',
    'stroke-linecap': 'round',
  });
  add('path', {
    d: 'M145 75l30 30',
    stroke: '#64748B',
    'stroke-width': '2.5',
    'stroke-linecap': 'round',
  });
  return svg;
}
