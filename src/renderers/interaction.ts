import type { ActionEvent } from '../types.js';

type PendingTarget = Pick<ActionEvent, 'source' | 'elementId'>;

export function createInteractionFeedback(root: ParentNode): (target?: PendingTarget) => void {
  const snapshots = new Map<HTMLElement, { disabled: string | null; busy: string | null }>();
  return (target) => {
    if (!target) {
      for (const [element, attributes] of snapshots) {
        for (const [name, value] of [
          ['aria-disabled', attributes.disabled],
          ['aria-busy', attributes.busy],
        ] as const) {
          if (value === null) element.removeAttribute(name);
          else element.setAttribute(name, value);
        }
        element.removeAttribute('data-ui-pending');
      }
      snapshots.clear();
      return;
    }
    for (const element of root.querySelectorAll<HTMLElement>(
      '[data-ui-interactive="button"],[data-ui-interactive="image"]',
    )) {
      if (!snapshots.has(element))
        snapshots.set(element, {
          disabled: element.getAttribute('aria-disabled'),
          busy: element.getAttribute('aria-busy'),
        });
      const source = element.getAttribute('data-ui-interactive') === 'image' ? 'image' : 'button';
      const id = source === 'image' ? 'image' : element.getAttribute('data-ui-button');
      const active = source === target.source && id === target.elementId;
      element.setAttribute('aria-disabled', 'true');
      element.toggleAttribute('data-ui-pending', active);
      if (active) element.setAttribute('aria-busy', 'true');
    }
  };
}

/** Visual-only states preserve layout dimensions and the configured resting colors. */
export const INTERACTION_CSS = `
[data-ui-interactive] {
  transition: filter 140ms ease, opacity 140ms ease, box-shadow 140ms ease, translate 140ms ease, scale 100ms ease;
  -webkit-tap-highlight-color: transparent;
}
@media (hover: hover) and (pointer: fine) {
  [data-ui-interactive="button"]:not(:disabled):not([aria-disabled="true"]):hover {
    filter: brightness(.97);
    translate: 0 -1px;
    box-shadow: 0 3px 8px rgb(0 0 0 / 12%);
  }
  [data-ui-interactive="close"]:hover { filter: brightness(.93); scale: 1.08; }
  [data-ui-interactive="image"]:not([aria-disabled="true"]):hover { filter: brightness(.97); }
}
[data-ui-interactive="button"]:not(:disabled):not([aria-disabled="true"]):active {
  filter: brightness(.9); translate: 0 1px; scale: .98; box-shadow: none;
}
[data-ui-interactive="close"]:active { filter: brightness(.88); scale: .9; }
[data-ui-interactive="image"]:not([aria-disabled="true"]):active { filter: brightness(.9); }
[data-ui-interactive][aria-disabled="true"], [data-ui-interactive]:disabled {
  cursor: not-allowed !important; opacity: .55;
}
[data-ui-interactive][data-ui-pending] {
  cursor: progress !important; opacity: .75; filter: brightness(.94); translate: none; scale: none; box-shadow: none;
}
@media (prefers-reduced-motion: reduce) {
  [data-ui-interactive] { transition: none !important; translate: none !important; scale: none !important; }
}
`;
