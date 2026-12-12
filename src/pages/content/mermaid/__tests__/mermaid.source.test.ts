import { describe, expect, it } from 'vitest';

import { isGenericLanguageLabel } from '../../codeBlock';
import { isMermaidCode, normalizeMermaidCode, normalizeWhitespace } from '../source';

describe('Mermaid source compatibility', () => {
  describe('Firefox Mermaid compatibility', () => {
    it('parses representative model output with Mermaid 9.2.2 in strict mode', async () => {
      const mermaidLegacy = (await import('mermaid-legacy')).default;
      mermaidLegacy.initialize({ startOnLoad: false, securityLevel: 'strict' });

      const source = normalizeMermaidCode(`sequenceDiagram
        participant 用户
        participant 系统
        用户->>系统: SSH 登录并检查日志
        系统-->>用户: 服务恢复正常`);

      expect(mermaidLegacy.parse(source)).toBe(true);
    });
  });

  describe('isMermaidCode', () => {
    it.each([
      ['flowchart TD', 'A[Start] --> B{Ready?}\nB -- Yes --> C[Finish]'],
      ['graph LR', 'A[Start] --> B[Process]\nB --> C[End]\nC --> D[Done]'],
      ['sequenceDiagram', 'Alice->>Bob: Hello Bob\nBob-->>Alice: Hi Alice'],
      ['classDiagram', 'class Animal {\n  +String name\n  +makeSound()\n}\nAnimal <|-- Duck'],
      ['erDiagram', 'CUSTOMER ||--o{ ORDER : places\nORDER ||--|{ LINE-ITEM : contains'],
      ['gantt', 'title Project plan\ndateFormat YYYY-MM-DD\nA task :a1, 2024-01-01, 30d'],
      ['pie title Pets adopted by volunteers', '"Dogs" : 386\n"Cats" : 85'],
      [
        'gitGraph',
        'commit\nbranch develop\ncheckout develop\ncommit\ncheckout main\nmerge develop',
      ],
      [
        'C4Context',
        'Person(customerA, "Customer A")\nSystem(systemA, "System A")\nRel(customerA, systemA, "Uses")',
      ],
      [
        'architecture',
        'group api(cloud)[API]\nservice db(database)[Database]\nservice web(server)[Web Server]\ndb:L -- R:web',
      ],
      ['kanban', 'Todo\n  id1[Task 1]\n"In Progress"\n  id2[Task 2]'],
      [
        'radar-beta',
        'title Skills Assessment\naxis1 "JavaScript"\naxis2 "TypeScript"\ncurve a: 5, 4',
      ],
      ['treemap', 'root("Project")\n  src("Source")\n    core("Core")\n  tests("Tests")'],
      ['sankey', 'Biofuel imports,Liquid,35.8\nBiomass imports,Solid,15.5'],
      ['requirement', 'functionalRequirement test_req {\n  id: 1\n  text: "Data"\n  risk: high\n}'],
      ['%% This is a Mermaid diagram', 'graph TD\nA[Start] --> B\nB --> C'],
      ['FLOWCHART TD', 'A[Start] --> B[Process]\nB --> C[End]\nC --> D[Done]'],
    ])('detects a complete diagram beginning with %s', (header, body) => {
      expect(isMermaidCode(`${header}\n${body}`)).toBe(true);
    });

    it.each([
      [
        'xychart',
        'title "Sales Revenue"\nx-axis [jan, feb, mar, apr]\nbar [5000, 6000, 7500, 8200]',
      ],
      ['block', 'columns 3\na["Block A"] b["Block B"] c["Block C"]\nd["Block D"]:3'],
      ['packet', 'title TCP Header\n0-15: "Source Port"\n16-31: "Destination Port"'],
    ])('accepts both v11 names for %s', (name, body) => {
      expect(isMermaidCode(`${name}\n${body}`)).toBe(true);
      expect(isMermaidCode(`${name}-beta\n${body}`)).toBe(true);
    });

    it('waits for a long enough block with three non-empty lines and a complete edge', () => {
      expect(isMermaidCode('graph TD\nA --> B\nB --> C')).toBe(false);
      const start = 'flowchart TD\n\nA[Start the import] --> B{Is the file valid?}';
      expect(isMermaidCode(start)).toBe(false);
      expect(isMermaidCode(`${start}\nB -- Yes -->`)).toBe(false);
      expect(isMermaidCode(`${start}\nB -- Yes --> C[Import]`)).toBe(true);
    });

    it('ignores non-Mermaid source even when it is long enough', () => {
      expect(
        isMermaidCode('function hello() {\n  console.log("Hello World");\n  return true;\n}'),
      ).toBe(false);
    });
  });

  describe('normalizeWhitespace', () => {
    it('normalizes pasted spaces, preserving indentation and line breaks', () => {
      const input = 'graph\u00A0TD\n  A\u2003-->\u2002B\n  B\u2009-->\u3000C';
      expect(normalizeWhitespace(input)).toBe('graph TD\n  A --> B\n  B --> C');
    });

    it('strips a BOM and invisible characters inside diagram syntax', () => {
      expect(normalizeWhitespace('\uFEFFgr\u200Ba\u200Cp\u200Dh TD')).toBe('graph TD');
    });

    it('should keep the joiner that holds an emoji sequence together', () => {
      // Stripping every U+200D splits these into their component glyphs, so a
      // node label like `A["\u{1F468}\u200D\u{1F469}\u200D\u{1F466} team"]`
      // would render as three separate people.
      const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F466}';
      expect(normalizeWhitespace(family)).toBe(family);

      // The flag sequence puts a variation selector between the emoji and the
      // joiner, so the lookback has to skip it.
      const flag = '\u{1F3F3}\uFE0F\u200D\u{1F308}';
      expect(normalizeWhitespace(flag)).toBe(flag);
    });

    it('should still remove a joiner that only touches an emoji on one side', () => {
      expect(normalizeWhitespace('a\u200D\u{1F44D}')).toBe('a\u{1F44D}');
      expect(normalizeWhitespace('\u{1F44D}\u200Db')).toBe('\u{1F44D}b');
    });
  });

  describe('normalizeMermaidCode', () => {
    it('converts simple HTML emphasis to Markdown for sanitized SVG labels', () => {
      const input = `flowchart TD
        A[<b>Prepare</b><br/>Dry portafilter]
        A --> B[<em>Dose &amp; extract</em>]`;

      expect(normalizeMermaidCode(input)).toBe(`flowchart TD
        A[**Prepare**<br/>Dry portafilter]
        A --> B[_Dose &amp; extract_]`);
    });

    it('moves a trailing comment after linkStyle onto its own line', () => {
      const input = `graph TD
        A --> B
        linkStyle 0 stroke:#FF5722,stroke-width:3px; %% emphasize the edge`;

      expect(normalizeMermaidCode(input)).toBe(`graph TD
        A --> B
        linkStyle 0 stroke:#FF5722,stroke-width:3px;
        %% emphasize the edge`);
    });

    it('handles trailing comments on other style directives', () => {
      const input = `graph TD
        classDef result fill:#C8E6C9; %% result style
        class A result; %% apply result style`;

      expect(normalizeMermaidCode(input)).toBe(`graph TD
        classDef result fill:#C8E6C9;
        %% result style
        class A result;
        %% apply result style`);
    });

    it('leaves standalone comments and diagram text unchanged', () => {
      const input = `graph TD
        %% standalone comment
        A[Progress %% complete] --> B`;

      expect(normalizeMermaidCode(input)).toBe(input);
    });

    it('quotes unquoted subgraph titles that contain parentheses', () => {
      const input = `graph LR
        subgraph 流量层 (日活十亿)
          A --> B
        end`;

      expect(normalizeMermaidCode(input)).toBe(`graph LR
        subgraph "流量层 (日活十亿)"
          A --> B
        end`);
    });

    it('leaves quoted and id-based subgraph titles unchanged', () => {
      const input = `graph LR
        subgraph "流量层 (日活十亿)"
        end
        subgraph traffic["流量层 (日活十亿)"]
        end`;

      expect(normalizeMermaidCode(input)).toBe(input);
    });

    it('repairs a translated empty activation when the participant is later deactivated', () => {
      const input = `sequenceDiagram
        participant 你
        激活->>你:
        你->>系统: 修复
        deactivate 你`;

      expect(normalizeMermaidCode(input)).toBe(`sequenceDiagram
        participant 你
        activate 你
        你->>系统: 修复
        deactivate 你`);
    });

    it('does not reinterpret a participant named 激活 or an unmatched empty message', () => {
      const input = `sequenceDiagram
        participant 激活
        participant 你
        激活->>你:
        你->>系统: 修复`;

      expect(normalizeMermaidCode(input)).toBe(input);
    });
  });

  describe('isGenericLanguageLabel', () => {
    it('allows unlabeled and localized code blocks to be detected from the source', () => {
      const generic = [
        null,
        'code',
        'text',
        'plaintext',
        'snippet',
        'example',
        'Code',
        'TEXT',
        'Plaintext',
        '代码段',
        '代码',
        '示例',
        '程式碼片段',
        'コード スニペット',
        'مقتطف الرمز',
        'Fragmento de código',
        'Extrait de code',
        '코드 스니펫',
        'Snippet de código',
        'Фрагмент кода',
      ];
      expect(generic.filter((label) => !isGenericLanguageLabel(label))).toEqual([]);
    });

    it('leaves explicit Mermaid and programming language labels to their own handlers', () => {
      const specific = ['mermaid', 'python', 'javascript', 'typescript', 'rust', 'matlab'];
      expect(specific.filter(isGenericLanguageLabel)).toEqual([]);
    });
  });
});
