module.exports = {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'docs',
        'style',
        'refactor',
        'perf',
        'test',
        'build',
        'ci',
        'chore',
        'revert',
        'deps',
        'ux',
      ],
    ],
    'header-max-length': [2, 'always', 100],
    'scope-case': [2, 'always', 'lower-case'],
    'subject-case': [0],
    'body-leading-blank': [2, 'always'],
    // Body prose may hold long URLs or paths. The parser also reads a body line
    // such as "everywhere: only …" as a footer token, so a missing blank line
    // before the footer only warns.
    'body-max-line-length': [0],
    'footer-leading-blank': [1, 'always'],
    'footer-max-line-length': [2, 'always', 120],
  },
};
