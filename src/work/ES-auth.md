# Elasticsearch authentication

Supply `FINK_ES_USER` and `FINK_ES_PASSWORD` together in the running process,
not the build. See `.fink-es.env.example` at repository root for names only.
No file is loaded automatically. Use a secret manager and least-privilege
service accounts. Keep HTTP wire/header logging, shell tracing and configuration
dumps off. Never use live credentials in tests. Removing a literal does not
remove it from Git history; revoke exposed credentials separately.

* Java and plots: leave both variables **unset** for anonymous reads. To use
  Basic auth with an explicit URL, use trusted HTTPS or `http://127.0.0.1:PORT`.
  The existing CC and IJCLab HTTP defaults require a protected local forward
  when authenticated. Set `FINK_ES_CC_PORT` and/or `FINK_ES_IJCLAB_PORT`
  to the corresponding loopback ports (1–65535). Start forwards independently;
  the clients never establish them. Use only trusted destinations. Keep the
  shared `src/work/fink_es_http.py` with both plot directories.
* Gremlin Server, CLI and WAR: configure the same environment in each process
  before startup. The CC, IJCLab and Local property pairs use **loopback**
  with `FINK_ES_CC_PORT`, `FINK_ES_IJCLAB_PORT`, `FINK_ES_LOCAL_PORT`
  respectively, replacing direct remote HTTP and the old Local build-time
  hostname. For a co-located ES use its actual local port. Ensure each port
  reaches the right cluster. Separate processes if the accounts differ.
  Do not start with missing variables. Reinstall properties and rebuild the WAR;
  previously deployed copies are not updated by this change.
* `src/sh/setupES.sh` is administrative, not a login test. It requires both
  variables, GNU base64 and curl with header-stdin support. It still changes
  roles on loopback port 24499 only. Do not run during builds or tests.

Offline checks: run `python3 -m unittest src/test/python/test_plot_es_auth.py`;
run the Java `ESAuthTest` and `ESClientIndexLifecycleTest` mains both with
variables absent and with disposable, randomly generated test inputs only.
