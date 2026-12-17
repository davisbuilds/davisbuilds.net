import { brandIconId } from '../lib/brand-icons';

export function brandMark(label: string, decorative: boolean): HTMLElement | null {
  const id = brandIconId(label);
  const symbol = id ? document.getElementById(id) : null;
  if (!id || !symbol) return null;
  const mark = document.createElement('span');
  mark.className = 'brand-icon';
  if (decorative) mark.setAttribute('aria-hidden', 'true');
  else {
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', label);
    mark.title = label;
  }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const [, , w, h] = (symbol.getAttribute('viewBox') ?? '0 0 24 24').trim().split(/[\s,]+/);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `#${id}`);
  svg.append(use);
  mark.append(svg);
  return mark;
}
