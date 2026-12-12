import { describe, expect, it } from 'vitest';

import { valid } from './__tests__/validManifest';
import { validateManifest } from './validate';

describe('validateManifest', () => {
  it('accepts a valid manifest and normalizes string selector to css ref', () => {
    const result = validateManifest(valid);
    expect(result.success).toBe(true);
    if (!result.success) return;
    const op = result.data.contributes.domOps?.[0];
    expect(op).toEqual({
      op: 'addClass',
      target: { kind: 'css', selector: 'body' },
      className: 'gv-plugin-x',
    });
  });

  it('rejects a non-object', () => {
    expect(validateManifest(null).success).toBe(false);
    expect(validateManifest('x').success).toBe(false);
  });

  it('collects issues for missing required fields', () => {
    const result = validateManifest({ ...valid, id: '', tier: 'nope', matches: [] });
    expect(result.success).toBe(false);
    if (result.success) return;
    const paths = result.error.map((e) => e.path);
    expect(paths).toContain('id');
    expect(paths).toContain('tier');
    expect(paths).toContain('matches');
  });

  it('requires a non-empty category', () => {
    const result = validateManifest({ ...valid, category: '' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.map((e) => e.path)).toContain('category');
  });

  it('carries through a sanitized i18n map, dropping invalid entries', () => {
    const result = validateManifest({
      ...valid,
      i18n: {
        zh: {
          name: 'Claude · 测试',
          description: '中文描述',
          settings: {
            width: { label: '阅读宽度', minLabel: '更窄', maxLabel: '更宽' },
            ignored: { label: 42 },
            style: { options: { dots: '节点', compact: 42, ruler: '', huge: 'x'.repeat(501) } },
          },
        },
        ja: { name: 123, description: '日本語' }, // bad name dropped, description kept
        ko: { name: 'x'.repeat(600) }, // over-length → entry empty → locale dropped
        es: { settings: { width: { minLabel: 'Más estrecho' } } },
        fr: 'not-an-object', // dropped
      },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.i18n).toEqual({
      zh: {
        name: 'Claude · 测试',
        description: '中文描述',
        settings: {
          width: { label: '阅读宽度', minLabel: '更窄', maxLabel: '更宽' },
          style: { options: { dots: '节点' } },
        },
      },
      ja: { description: '日本語' },
      es: { settings: { width: { minLabel: 'Más estrecho' } } },
    });
  });

  it('omits i18n when absent or when no entry survives sanitization', () => {
    const absent = validateManifest(valid);
    expect(absent.success && absent.data.i18n).toBeUndefined();
    const empty = validateManifest({ ...valid, i18n: { zh: { name: 42 } } });
    expect(empty.success && empty.data.i18n).toBeUndefined();
  });

  it('rejects unknown dom op kinds', () => {
    const result = validateManifest({
      ...valid,
      contributes: { domOps: [{ op: 'evilEval', target: 'body' }] },
    });
    expect(result.success).toBe(false);
  });

  it('normalizes a semantic selector ref', () => {
    const result = validateManifest({
      ...valid,
      contributes: { domOps: [{ op: 'hide', target: { kind: 'semantic', key: 'userTurn' } }] },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.contributes.domOps?.[0]).toEqual({
      op: 'hide',
      target: { kind: 'semantic', key: 'userTurn' },
    });
  });

  it('refuses a css target that does not parse, in either spelling, and keeps compound ones', () => {
    const withTarget = (target: unknown) =>
      validateManifest({
        ...valid,
        contributes: { domOps: [{ op: 'addClass', target, className: 'gv-plugin-x' }] },
      });
    const bare = withTarget('div >> p');
    const ref = withTarget({ kind: 'css', selector: 'nav[aria-label]]' });

    expect(bare.success).toBe(false);
    expect(ref.success).toBe(false);
    if (bare.success || ref.success) return;
    expect(bare.error).toContainEqual({
      path: 'contributes.domOps[0].target',
      message: 'selector does not parse as CSS',
    });
    expect(ref.error).toContainEqual({
      path: 'contributes.domOps[0].target.selector',
      message: 'selector does not parse as CSS',
    });
    expect(withTarget('nav[aria-label="Chats"] > a:not(.x)').success).toBe(true);
  });

  it('validates setStyle requires string values', () => {
    const bad = validateManifest({
      ...valid,
      contributes: { domOps: [{ op: 'setStyle', target: 'body', styles: { color: 1 } }] },
    });
    expect(bad.success).toBe(false);
  });

  it('passes through a valid settings schema', () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        settings: {
          width: {
            type: 'number',
            label: 'Width',
            minLabel: 'Narrower',
            maxLabel: 'Wider',
            default: 70,
            min: 40,
            max: 120,
          },
        },
      },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.contributes.settings?.width.default).toBe(70);
    expect(result.data.contributes.settings?.width.minLabel).toBe('Narrower');
    expect(result.data.contributes.settings?.width.maxLabel).toBe('Wider');
    expect(result.data.contributes.settings?.width.max).toBe(120);
  });

  describe('setting enabledBy references', () => {
    const switchField = { type: 'boolean', label: 'Enabled', default: false };
    const numberField = { type: 'number', label: 'Size', default: 16 };
    const withSettings = (settings: Record<string, unknown>) =>
      validateManifest({
        ...valid,
        contributes: { ...valid.contributes, settings },
      });
    const issuesFor = (settings: Record<string, unknown>) => {
      const result = withSettings(settings);
      expect(result.success).toBe(false);
      return result.success ? [] : result.error;
    };

    it('preserves dependencies for number, select and boolean controls regardless of order', () => {
      const settings = {
        size: { ...numberField, enabledBy: 'enabled' },
        mode: {
          type: 'select',
          label: 'Mode',
          default: 'small',
          options: [{ value: 'small', label: 'Small' }],
          enabledBy: 'enabled',
        },
        detail: { ...switchField, enabledBy: 'enabled' },
        enabled: switchField,
      };
      const result = withSettings(settings);
      expect(result.success && result.data.contributes.settings).toEqual(settings);
    });

    it('rejects a dependency on an unknown or inherited key', () => {
      for (const enabledBy of ['missing', 'toString']) {
        expect(issuesFor({ size: { ...numberField, enabledBy } })).toContainEqual({
          path: 'contributes.settings.size.enabledBy',
          message: 'must refer to a setting in the same plugin',
        });
      }
    });

    it('rejects a dependency on a non-boolean setting', () => {
      const targets = [
        numberField,
        { type: 'string', label: 'Text', default: 'value' },
        { type: 'color', label: 'Color', default: '#fff' },
        {
          type: 'select',
          label: 'Mode',
          default: 'a',
          options: [{ value: 'a', label: 'A' }],
        },
      ];
      for (const target of targets) {
        expect(issuesFor({ size: { ...numberField, enabledBy: 'target' }, target })).toContainEqual(
          {
            path: 'contributes.settings.size.enabledBy',
            message: 'must refer to a boolean setting',
          },
        );
      }
    });

    it('rejects a dependency on itself', () => {
      expect(issuesFor({ enabled: { ...switchField, enabledBy: 'enabled' } })).toContainEqual({
        path: 'contributes.settings.enabled.enabledBy',
        message: 'must refer to another setting, not itself',
      });
    });

    it('rejects chained dependencies with a one-level explanation', () => {
      expect(
        issuesFor({
          size: { ...numberField, enabledBy: 'enabled' },
          enabled: { ...switchField, enabledBy: 'master' },
          master: switchField,
        }),
      ).toContainEqual({
        path: 'contributes.settings.size.enabledBy',
        message: 'must refer to a setting without enabledBy; only one level is supported',
      });
    });

    it.each(['', '   ', null, 0, false, [], {}])(
      'rejects a malformed enabledBy value: %j',
      (enabledBy) => {
        expect(issuesFor({ size: { ...numberField, enabledBy } })).toContainEqual({
          path: 'contributes.settings.size.enabledBy',
          message: 'must be a non-empty setting key',
        });
      },
    );
  });

  it('drops first-party-only setting rules from catalog data', () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        settings: {
          locked: {
            type: 'boolean',
            label: 'Locked',
            default: false,
            requiresChoice: { setting: 'mode', value: 'a' },
          },
        },
      },
    });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.contributes.settings?.locked).not.toHaveProperty('requiresChoice');
  });

  it('rejects invalid setting endpoint labels', () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        settings: { width: { type: 'number', label: 'Width', default: 70, minLabel: '' } },
      },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.map((e) => e.path)).toContain('contributes.settings.width.minLabel');
  });

  it('rejects a setting with an invalid type', () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        ...valid.contributes,
        settings: { x: { type: 'nope', label: 'X', default: 1 } },
      },
    });
    expect(result.success).toBe(false);
  });

  describe('select settings', () => {
    const withSelect = (field: Record<string, unknown>) =>
      validateManifest({
        ...valid,
        contributes: {
          ...valid.contributes,
          settings: { style: { type: 'select', label: 'Style', ...field } },
        },
      });
    const choices = [
      { value: 'dots', label: 'Dots' },
      { value: 'ruler', label: 'Ruler' },
    ];
    const issuePaths = (result: ReturnType<typeof validateManifest>) =>
      result.success ? [] : result.error.map((issue) => issue.path);

    it('a select default outside its choices is rejected', () => {
      expect(issuePaths(withSelect({ default: 'unknown', options: choices }))).toContain(
        'contributes.settings.style.default',
      );
    });

    it('a select without choices is rejected', () => {
      expect(issuePaths(withSelect({ default: 'dots' }))).toContain(
        'contributes.settings.style.options',
      );
      expect(issuePaths(withSelect({ default: 'dots', options: [] }))).toContain(
        'contributes.settings.style.options',
      );
    });

    it('a select offering the same choice twice is rejected', () => {
      const result = withSelect({ default: 'dots', options: [...choices, choices[0]] });
      expect(issuePaths(result)).toContain('contributes.settings.style.options[2].value');
    });

    it('a select with a malformed choice is rejected', () => {
      const result = withSelect({ default: 'dots', options: [...choices, { value: 3 }] });
      expect(issuePaths(result)).toContain('contributes.settings.style.options[2]');
    });

    it('keeps a select whose default is one of its choices', () => {
      const result = withSelect({ default: 'ruler', options: choices });
      expect(result.success && result.data.contributes.settings?.style).toEqual({
        type: 'select',
        label: 'Style',
        default: 'ruler',
        options: choices,
      });
    });
  });

  it('rejects CSS that uses @import', () => {
    const result = validateManifest({
      ...valid,
      contributes: { styles: [{ css: '@import url("https://evil.example/x.css");' }] },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.some((e) => e.path === 'contributes.styles[0].css')).toBe(true);
  });

  it('rejects CSS with an external url() (http/https/protocol-relative)', () => {
    for (const css of [
      'body{background:url(https://t.example/p.gif)}',
      "body{background:url('http://t.example/p.gif')}",
      'body{background:url(//t.example/p.gif)}',
    ]) {
      const result = validateManifest({ ...valid, contributes: { styles: [{ css }] } });
      expect(result.success).toBe(false);
    }
  });

  it('allows self-contained CSS (data: URIs, relative refs)', () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        styles: [{ css: 'body{background:url(data:image/png;base64,AAAA)}.x{color:red}' }],
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects setAttribute on event-handler attributes (on*)', () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        domOps: [{ op: 'setAttribute', target: 'body', name: 'onclick', value: 'alert(1)' }],
      },
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.some((e) => e.path === 'contributes.domOps[0].name')).toBe(true);
  });

  it('rejects external url() values in setStyle operations', () => {
    for (const value of [
      'url(https://evil.example/x.png)',
      "url('http://evil.example/x.png')",
      'linear-gradient(red, blue), url(//evil.example/x.png)',
    ]) {
      const result = validateManifest({
        ...valid,
        contributes: {
          domOps: [{ op: 'setStyle', target: 'body', styles: { background: value } }],
        },
      });
      expect(result.success).toBe(false);
      if (result.success) continue;
      expect(result.error.some((e) => e.path === 'contributes.domOps[0].styles.background')).toBe(
        true,
      );
    }
  });

  it('rejects setAttribute names outside the allowlist', () => {
    for (const name of [
      'href',
      'SRC',
      'srcdoc',
      'formAction',
      'xlink:href',
      'data',
      'class',
      'id',
      'target',
      'Style',
      ' data-gv-x',
    ]) {
      const result = validateManifest({
        ...valid,
        contributes: {
          domOps: [{ op: 'setAttribute', target: 'a', name, value: '#local' }],
        },
      });
      expect(result.success, name).toBe(false);
      if (result.success) continue;
      expect(result.error.some((e) => e.path === 'contributes.domOps[0].name')).toBe(true);
    }
  });

  it('allows inert style URLs and allowlisted attributes', () => {
    const result = validateManifest({
      ...valid,
      contributes: {
        domOps: [
          {
            op: 'setStyle',
            target: 'body',
            styles: { background: 'url(data:image/png;base64,AAAA)', filter: 'url(#gv-blur)' },
          },
          { op: 'setAttribute', target: 'a', name: 'data-gv-section', value: 'local' },
          { op: 'setAttribute', target: 'a', name: 'aria-label', value: 'Section' },
          { op: 'setAttribute', target: 'a', name: 'title', value: 'Section' },
          { op: 'setAttribute', target: 'a', name: 'style', value: '--gv-gap: 4px' },
        ],
      },
    });

    expect(result.success).toBe(true);
  });

  it('accepts an optional theme with a hex brand colour', () => {
    const result = validateManifest({ ...valid, theme: { brand: '#d97757' } });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.theme?.brand).toBe('#d97757');
  });

  it('omits theme when not provided', () => {
    const result = validateManifest(valid);
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.data.theme).toBeUndefined();
  });

  it('rejects a theme whose brand is not a hex colour', () => {
    for (const brand of ['red', 'rgb(1,2,3)', 'd97757', '', '#ggg', 'url(x)']) {
      const result = validateManifest({ ...valid, theme: { brand } });
      expect(result.success).toBe(false);
      if (result.success) continue;
      expect(result.error.some((e) => e.path === 'theme.brand')).toBe(true);
    }
  });
});
