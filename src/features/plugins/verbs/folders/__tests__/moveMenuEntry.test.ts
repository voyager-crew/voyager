import { describe, expect, it } from 'vitest';

import { buildMenuEntry } from '../moveMenuEntry';

const ATTR = 'data-gv-move-entry';

function template(html: string): Element {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  return holder.firstElementChild!;
}

describe('buildMenuEntry', () => {
  it('replaces both responsive icon sizes and drops the template shortcut', () => {
    const pin = template(`<div role="menuitem" aria-keyshortcuts="P">
      <span data-leading-icon-slot="menu">
        <span><svg class="small"><use href="#pin-16"></use></svg></span>
        <span><svg class="large"><use href="#pin-20"></use></svg></span>
      </span><span>Pin</span><span aria-hidden="true">P</span></div>`);
    const entry = buildMenuEntry(pin, 'Move to folder', ATTR);
    expect(entry.hasAttribute('aria-keyshortcuts')).toBe(false);
    expect(entry.querySelector('use')).toBeNull();
    expect(entry.querySelector('svg.small path')).not.toBeNull();
    expect(entry.querySelector('svg.large path')).not.toBeNull();
    expect(entry.textContent?.trim()).toBe('Move to folder');
  });

  it('shows the folder icon instead of the pencil a mask-painted Rename icon draws', () => {
    const rename = template(
      '<div role="menuitem" data-state="closed"><div class="flex gap-1.5">' +
        '<span class="icon-sm shrink-0 bg-current" aria-hidden="true" ' +
        'style="mask-image: url(&quot;/pencil.svg&quot;); -webkit-mask-image: url(&quot;/pencil.svg&quot;)"></span>' +
        '<span>Rename</span></div></div>',
    );

    const entry = buildMenuEntry(rename, 'Move to folder', ATTR);

    const icon = entry.querySelector('svg.lucide-folder-input');
    expect(icon).not.toBeNull();
    expect(icon!.classList.contains('icon-sm')).toBe(true);
    expect(entry.querySelector('.bg-current')).toBeNull();
    expect(entry.querySelector('[style*="mask"]')).toBeNull();
    expect(entry.textContent).toBe('Move to folder');
  });

  it('swaps a native svg icon for the folder icon and keeps its sizing class', () => {
    const rename = template(
      '<div role="menuitem"><span aria-hidden="true"><svg class="icon-md"><use href="#pencil"></use></svg></span>' +
        '<span>Rename</span><kbd>R</kbd></div>',
    );

    const entry = buildMenuEntry(rename, 'Move to folder', ATTR);

    const icons = entry.querySelectorAll('svg');
    expect(icons).toHaveLength(1);
    expect(icons[0].querySelector('use')).toBeNull();
    expect(icons[0].getAttribute('class')).toBe('icon-md');
    expect(entry.textContent).toBe('Move to folder');
  });
});
