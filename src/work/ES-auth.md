# Elasticsearch authentication

Supply `FINK_ES_USER` and `FINK_ES_PASSWORD` together in the running process,
not the build. See `.fink-es.env.example` at repository root for names only.
`ant/setup.sh` sources `$HOME/Lomikel/.fink-es.env` if readable. Keep that
file private (mode 0600) and export both variables. Use least-privilege
service accounts. Keep HTTP wire/header logging, shell tracing and configuration
dumps off. Never use live credentials in tests. Removing a literal does not
remove it from Git history; revoke exposed credentials separately.

**Transport warning:** CC and IJCLab again connect directly on HTTP port
24499. Basic authentication is not encrypted: network observers can recover
the password. Use only on trusted networks. No forwarding or port variables
are needed. Prefer HTTPS where available.

* Java and plots: leave both variables **unset** for anonymous reads. With
  credentials, use the two existing site URLs, trusted HTTPS or loopback.
  Keep `src/work/fink_es_http.py` with both plot directories.
* Gremlin Server, CLI and WAR: configure the same environment in each process
  before startup. CC and IJCLab properties use their original site addresses.
  Local templates use `@ELASTICSEARCH.HOSTNAME@`; resolve it before use.
  Use separate processes if accounts differ. Reinstall properties and rebuild
  the WAR; previously deployed copies are not updated by this change.
* `src/sh/setupES.sh` is administrative, not a login test. It requires both
  variables, GNU base64 and curl with header-stdin support. It still changes
  roles on loopback port 24499 only. Do not run during builds or tests.

Offline checks: run `python3 -m unittest src/test/python/test_plot_es_auth.py`;
run the Java `ESAuthTest` and `ESClientIndexLifecycleTest` mains both with
variables absent and with disposable, randomly generated test inputs only.