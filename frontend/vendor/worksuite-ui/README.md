# Vendored WorkSuite UI 0.3.0

These are the release tarballs of [Livezen-Technologies/Worksuite-UI](https://github.com/Livezen-Technologies/Worksuite-UI)
**v0.3.0** (tag commit `3a11de3`), all 20 packages, downloaded from
https://github.com/Livezen-Technologies/Worksuite-UI/releases/tag/v0.3.0 with their `SHA256SUMS`
(`sha256sum -c SHA256SUMS` verifies them). They are vendored because the `@worksuite/*` packages are not on a registry
yet; `frontend/package.json` points `@worksuite/react` here and `overrides` points its dependencies at the sibling
tarballs.

`worksuite-ui-codeigniter4-0.3.0-src.tgz` is not a release asset: it is `git archive` of `adapters/codeigniter4` at
v0.3.0. It is kept for completeness only and is not wired through a Composer path repository: AI Studio's CodeIgniter
backend is a JSON API, and every page is the React app.

To update: replace the tarballs with the next release's assets, update the version and commit above, and run
`npm install` in `frontend/`. When the packages are published, replace the `file:` specs and delete this folder.
