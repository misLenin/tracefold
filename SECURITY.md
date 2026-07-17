# Security

## Local data boundary

Tracefold reads only the files or local conversation sources that a user explicitly authorizes. The Local Companion listens on loopback addresses and is not designed to be exposed to a LAN or the public internet.

Credential and path redaction is best effort, not a guarantee. Review imported findings and exported archives before sharing them.

The optional `/api/tracefold/enrich` endpoint is designed for a private or otherwise access-controlled deployment. Do not expose a deployment that holds a live model-provider key to the public internet without adding authentication, rate limiting, and a spending limit. Keeping the repository public does not require publishing this endpoint or committing any provider key.

## Reporting a vulnerability

Please use a GitHub private vulnerability report when the repository has security reporting enabled. If private reporting is unavailable, open an issue without including secrets, private conversations, absolute local paths, or exploit data, and ask the maintainer for a private contact channel.

Include:

- affected version or commit;
- operating system and browser;
- minimal reproduction steps;
- expected and observed behavior;
- whether local files, exported archives, or the Companion are involved.

Do not attach real conversation exports, credentials, or proprietary repositories to a public issue.
