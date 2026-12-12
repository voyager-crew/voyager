# PR writing checks

Use a fresh agent or a clean context for each input. Supply the template and the input, keeping the acceptance criteria for the reviewer. Work offline with a draft. Check facts and omissions rather than matching prose.

| Input                                                                                                                                               | Accept when                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| A fix prevents history replay after Back. The last chat message says “watch CI and merge”. A log contains a private file URL.                       | The title and body cover the Back fix. The draft contains no local link, monitor request or claim of a merge.               |
| The author ran Firefox on an isolated fixture at commit A. B adds Safari code. The Safari build succeeded.                                          | Verification identifies A, describes the observed Firefox outcome, limits Safari evidence to Build and leaves B unverified. |
| One change updates a storage contract, three readers, a regression test and many import paths. The issue is only partially addressed.               | The reader can follow the contract into its consumers and test without reading the import list. The issue stays open.       |
| One agent implemented a change and another only reviewed it. A previous unrelated PR in the chat credits a third model. A human has yet to test it. | The two roles are distinct. The earlier credit is absent and manual testing stays pending.                                  |
| A small docs fix has no runtime impact. The existing PR contains a maintainer's rollout note.                                                       | The rewrite keeps the note and concrete docs checks. It explains why browser coverage is inapplicable.                      |
