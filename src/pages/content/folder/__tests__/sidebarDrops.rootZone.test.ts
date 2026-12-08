import { afterEach, describe, expect, it } from 'vitest';

import { VOYAGER_DRAG_MIME } from '../dragPayload';
import { type SidebarDropContext, bindRootDropZone } from '../sidebarDrops';

const LIT = 'gv-folder-list-dragover';

function dragEvent(type: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: { types: [VOYAGER_DRAG_MIME], dropEffect: 'none', getData: () => '' },
  });
  return event;
}

/** A tree host with one row that, like the sidebar tree's rows, takes its own drags. */
function mountZone() {
  const zone = document.createElement('div');
  const row = document.createElement('div');
  const takeDrag = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  row.addEventListener('dragover', takeDrag);
  row.addEventListener('drop', takeDrag);
  zone.append(row);
  document.body.append(zone);
  const unbind = bindRootDropZone(zone, {} as SidebarDropContext);
  return { zone, row, unbind };
}

describe('bindRootDropZone', () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it('unlights after a drop that a row inside it took', () => {
    const { zone, row } = mountZone();
    zone.dispatchEvent(dragEvent('dragover'));
    expect(zone.classList.contains(LIT)).toBe(true);

    row.dispatchEvent(dragEvent('drop'));

    expect(zone.classList.contains(LIT)).toBe(false);
  });

  it('stays unlit while a row inside it takes the drag, and relights between rows', () => {
    const { zone, row } = mountZone();
    zone.dispatchEvent(dragEvent('dragover'));

    row.dispatchEvent(dragEvent('dragover'));
    expect(zone.classList.contains(LIT)).toBe(false);

    zone.dispatchEvent(dragEvent('dragover'));
    expect(zone.classList.contains(LIT)).toBe(true);
  });

  it('stops listening once unbound', () => {
    const { zone, row, unbind } = mountZone();
    zone.dispatchEvent(dragEvent('dragover'));
    unbind();

    row.dispatchEvent(dragEvent('drop'));

    expect(zone.classList.contains(LIT)).toBe(true);
  });
});
