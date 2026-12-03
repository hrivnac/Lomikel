# AGENT.md — working on Lomikel

Lomikel is a set of general-purpose tools (Java, Groovy, Gremlin, JavaScript,
Python) used mainly for the Fink alert broker: HBase / JanusGraph /
Elasticsearch access, the `LUC` command-line shell, and the **FinkBrowser** web
application (Graph Browser, AlertsView, LightCurveView, ClassificationView).

Home page: https://cern.ch/hrivnac/Activities/Packages/Lomikel
Repository: https://github.com/hrivnac/Lomikel

## Repository layout

| Path | Content |
|---|---|
| `ant/` | Build: `build.xml`, site property files, `setup.sh`, notes |
| `src/java/com/Lomikel/` | Core Java (`Apps`, `DB`, `HBaser`, `HBaserNew`, `Januser`, `ElasticSearcher`, `Parquet`, `Py4J`, `GroovyServer`, `WebService`, `Utils`, …) |
| `src/java/com/astrolabsoftware/FinkBrowser/` | Fink-specific Java |
| `src/groovy/` | Groovy sources (compiled into the same JAR) |
| `src/gremlin/` | Gremlin console/server scripts (schema, indexes, start/stop) |
| `src/webservice/` | FinkBrowser WAR content (JSP, JS, CSS); standalone apps in `AlertsView/`, `LightCurveView/`, `ClassificationView/` |
| `src/js/FinkTasks/` | Dependency-free JS graph helpers (`fink_graph.js`, `object_neighbors.js`, `most_points.js`) |
| `src/python/FinkTasks/` | `fink-tasks` Python package (CLI tasks and MCP server) |
| `src/sh/` | Shell helpers; `src/sh/cron/{CC,IJCLab}` production cron jobs |
| `src/work/` | Groovy/Python job scripts run by cron (`CC/`, `IJCLab/`, …) |
| `src/sys/janusgraph/` | JanusGraph server configurations |
| `src/test/` | Tests (`java`, `groovy`, `js`, `python`, task-specific dirs) |
| `src/AI/SKILL.md` | Public agent skill for Fink/Lomikel access |
| `extlib/` | Bundled third-party JARs; `extlib/import/` holds JARs copied from external packages; `extlib/webservice/` holds web assets |
| `data/` | Data packed into `Lomikel-data-<version>.jar` |

Generated, git-ignored directories: `build/`, `lib/`, `run/`, `doc/`, `dist/`, `bin/`.

## Local packages and prerequisites

Install these packages locally and point the corresponding properties in **your own**
`ant/build-<your-site>.properties` at their installation directories or JARs.
Paths in the checked-in site files are examples, not portable defaults.

| Package | Property / files | Why |
|---|---|---|
| JDK 17 | `java_home` (and `JAVA_HOME` for the first Ant invocation) | Java sources use `source/target=17`; newer JDKs are not the tested build JDK. |
| Apache Ant | `ant_home` (put its `bin` on `PATH` initially) | Runs `ant/build.xml`. |
| JanusGraph 1.x | `janusgraph_dir`, including `lib/*.jar` | Build classpath and repacked JanusGraph/Groovy dependencies. |
| Groovy 4.0.9 | `groovy_dir`, `groovy_version`, `groovy_sql_jar`, `groovy_ant_jar` | Groovy compiler/docs and runtime JARs; match the Groovy version in JanusGraph (`groovy_jar`, `groovysh_jar`, `groovyconsole_jar`). |
| Hadoop distribution | `hadoop_dir` | Hadoop run classpath and Hadoop-capable targets; configure even if building only the core JAR. |
| HBase 2.5.8-hadoop3 | `hbase_dir` | `ant exe` repacks version-specific shaded/client JARs; also used by the run classpath. |
| Other Java libraries | `cli_jar`, `javaxmail_jar`, `healpix_jar`, `orgjson_jar`, `parquethadoop_jar`, `parquetavro_jar`, `jython_jar`, `scala_jar`, `math3_jar` | `ant init` copies these into `extlib/import/` and `ant exe` repacks them. The repository already contains these JARs in `extlib/import/`; your properties may point there, or to your local installations. |

`joinery_jar`, `py4j_jar` and `jetty_runner` point at bundled files in
`extlib/` in the supplied examples. Optional tooling: a Jetty runner is used
for local WAR serving; Tomcat/another web server only for deployment; Graphviz,
JavaDoc/GroovyDoc tools and SpotBugs for documentation/analysis targets. Node.js
≥ 18 and Python ≥ 3.10 are needed for the corresponding JS/Python tests and
FinkTasks; Python FinkTasks also needs the dependencies in its `pyproject.toml`.
Running live HBase, JanusGraph or Elasticsearch services is **not** required
just to compile, but is required for integration jobs that connect to them.

## Site configuration

`build.xml` reads, in order:

1. `ant/build-global.properties` — `version`, `target`, FinkBrowser branding.
2. `ant/build-local.properties` — **not in git** (listed in `ant/.gitignore`);
   each user writes their own `ant/build-<your-site>.properties` and symlinks
   `build-local.properties` to it. The checked-in `build-Local.properties`,
   `build-CC-*.properties` and `build-IJCLab-*.properties` illustrate real site
   configurations; they are examples to adapt, not universal configurations.
   Keep private configuration and credentials out of Git.
3. `ant/target-${target}.properties`.

For example, from `ant/`, create and edit your own file, then run
`ln -s build-my-machine.properties build-local.properties`. Set every package
location listed above to paths that exist on **your** system. For the nine
`*_jar` entries under `extlib/import/`, relative paths from `ant/` such as
`../extlib/import/commons-cli-1.2.jar` also work; don't assume that a path
under `/opt` in the Local example exists on your machine.

Site files define tool locations (`java_home`, `ant_home`, `janusgraph_dir`,
`hadoop_dir`, `hbase_dir`, …), servers (`zookeeper`, `hbase_table`,
`gremlin_host/port`, `elasticsearch_hostname`), the web server directory
(`server_dir`), Jetty ports, and the deploy mode (`cp` / `sudo` / `ssh`).
`target` (in `build-global.properties`) selects `Servers-<target>.jsp` and
`Graphs-<target>.jsp` for the WAR; `site` labels the WAR and tag routing.

## Build

From a fresh clone (`run/` is Ant's basedir and `lib/` is referenced before
`init` creates it, so both must exist):

```bash
cd Lomikel
mkdir -p run lib
cd ant
# Start from the Local example, then edit every path/site setting for this machine.
cp build-Local.properties build-my-machine.properties
# Keep the new file private; it is not ignored by Git.
ln -s build-my-machine.properties build-local.properties
export JAVA_HOME=/path/to/jdk-17
export PATH="$JAVA_HOME/bin:/path/to/ant/bin:$PATH"
ant exe        # compile Java + Groovy and build all JARs in ../lib
ant war        # additionally build ../lib/FinkBrowser.war
```

The symlink `build-local.properties` is ignored, but your custom
`build-my-machine.properties` file is **not** ignored by default; do not stage
or commit it if it contains private site settings. Check that the selected
`target` (from `build-global.properties` or `-Dtarget=…`) has a corresponding
`ant/target-${target}.properties` and WAR JSP assets.

Always run `ant` from `ant/`; all paths in `build.xml` are relative to `../run`.

Main targets (`ant -p` lists all):

| Target | Result |
|---|---|
| `compile` (default) | Java sources → `build/` (generates `Utils/Info.java` from `Info.pre`) |
| `compile-groovy-0`, `compile-groovy` | Groovy sources → `build/` |
| `jar` | `lib/Lomikel-<version>.jar` |
| `data` | `lib/Lomikel-data-<version>.jar` |
| `exe` | All JARs: `Lomikel-{ext,HBase,Hadoop,Janus}-<version>.jar` plus the `*.exe.jar` launchers |
| `war` | `lib/FinkBrowser.war` (depends on `exe`) |
| `deploy` / `deploy-prod` | Copy the WAR to `server_dir` as `<user>-FinkBrowser.war` / `FinkBrowser.war` |
| `dist` | Copy JARs (and jython) to `dist/` |
| `doc` | JavaDoc, GroovyDoc, source HTML, diagrams (needs the doc tools in the site file) |
| `clean` | **Deletes everything** in `build/`, `lib/`, `doc/`, `dist/` and `run/`; recreate `run/` and `lib/` (`mkdir -p ../run ../lib`) before the next `ant` |

The `*.exe.jar` files are manifest-only launchers (`Main-Class` + `Class-Path`);
keep them in the same directory as the JARs they reference (`Lomikel-<version>.jar`,
`Lomikel-ext-…`, `Lomikel-data-…`, and the flavour JAR).

The current version is set by `version` in `ant/build-global.properties`.

## Run

`source setup.sh` (from `ant/`) reads `build-global.properties` and your
`build-local.properties`, exports the environment and defines aliases. Use
`shopt -s expand_aliases` first in a non-interactive shell. Note that the
`java_home`/`ant_home` from your properties file are put first on `PATH`.

```bash
cd ant
source setup.sh
lomikel_pure  -h                  # java -jar ../lib/Lomikel-<version>.exe.jar
lomikel_janus                     # JanusGraph-enabled LUC shell
lomikel_hbase / lomikel_hadoop / lomikel_all
lomikel                           # LUC with ${janusgraph_dir}/lib/* on CLASSPATH
```

The `gremlin_*_CC` / `gremlin_*_IJCLab` aliases defined there are
site-specific; see [Production sites](#production-sites-cc-and-ijclab).

LUC (`com.Lomikel.Apps.LUC`) options:

```
-b,--batch            run in a batch
-s,--source <file>    source script (groovy or python; init.<language> is also sourced)
-o,--args <a=v,...>   arguments set before the script runs
-a,--api <language>   groovy | python (default from the source extension, else groovy)
-g,--gui  -q,--quiet  -h,--help
```

Batch example that needs no servers (run from `ant/` after `ant exe`):

```bash
printf 'println("hello " + (1 + 1))\n' > /tmp/hello.groovy
java -jar ../lib/Lomikel-${version}.exe.jar -b -s /tmp/hello.groovy   # prints "hello 2"
```

Scripts that access HBase, JanusGraph or Elasticsearch additionally need those
services reachable with the hosts/ports in your properties file, and the
matching exe JAR flavour (`-HBase`, `-Janus`, `-Hadoop`, `-All`).

Web applications:

```bash
ant start-FinkBrowser        # Jetty on jetty_port, serves ../lib/FinkBrowser.war
                             # → http://localhost:<jetty_port>/FinkBrowser/index.jsp
ant start-AlertsView         # builds the WAR, then → /FinkBrowser/AlertsView/index.html
ant start-LightCurveView     # python http.server on :8001 (static, no WAR)
ant start-ClassificationView # python http.server on :8002 (static, no WAR)
ant start-server             # Groovy gateway server (Lomikel-server exe JAR)
ant start-py4j               # Py4J gateway server (Lomikel-py4j exe JAR)
```

A quick AlertsView check without a full build: copy `src/webservice/AlertsView`
and `src/sh/cron/CC/LSSTTags.lst` (the single canonical list of LSST tag
tables, which AlertsView fetches as `LSSTTags.lst`; the WAR build packs it the
same way) into a scratch directory, add a `json-*.jar`
to its `WEB-INF/lib`, and run
`java -jar extlib/jetty-runner-*.jar --path /FinkBrowser --port <p> <dir>`.
SS features need Elasticsearch through the JSPs (WAR mode) and are disabled in
static/standalone mode.

JanusGraph / Elasticsearch service targets (`janus-start`, `janus-start-cors`,
`janus-stop`, `janus-restart`, `janus-patch`, `es-start`, `es-stop`, `es-setup`, `import-*`)
act on real servers configured in the site file — do not run them unless that
is the explicit task.

## Tests

There is no CI; run the relevant suites locally before committing.

```bash
# Standalone web apps (node:test)
(cd src/webservice/AlertsView         && node --test tests/*.test.cjs)
(cd src/webservice/ClassificationView && node --test tests/*.test.cjs)
(cd src/webservice/LightCurveView     && node --test tests/*.test.cjs)

# JS FinkTasks helpers (use the globs; `node --test tests/` does not work here)
(cd src/js/FinkTasks && node --test tests/*.test.js tests/*.test.cjs)

# Graph Browser / webservice JS checks: plain scripts, exit code 0 = pass
for f in src/test/js/*.js; do node "$f" || echo "FAIL $f"; done

# Python FinkTasks: needs matplotlib (light-curve tests), the optional `mcp`
# extra and pytest (test_mcp_server); install them into a virtual environment
python3 -m venv /tmp/lomikel-venv && . /tmp/lomikel-venv/bin/activate
python3 -m pip install -e 'src/python/FinkTasks[mcp]' pytest
(cd src/python/FinkTasks && PYTHONPATH=src python3 -m unittest discover -s tests)

# Repository/WAR/cron Python checks (WAR tests need lib/FinkBrowser.war)
(cd src/test/python && python3 -m unittest discover -s .)
```

Java tests in `src/test/java` are plain `main()` programs (no JUnit). After
`ant exe`:

```bash
CP="lib/*:extlib/*:extlib/import/*:<janusgraph_dir>/lib/*"
T=$(mktemp -d)
javac -proc:none -d "$T" -cp "$CP" src/test/java/com/Lomikel/Utils/CodingTest.java
java -cp "$T:$CP" com.Lomikel.Utils.CodingTest      # exit code 0 = pass
```

Some take a case name as argument (e.g. `IntervalTest emptyEndpoints`); read
`main()` first. `*OfflineTest` classes need no servers; `*Regression*`/HBase/
Janus/ES tests may need live services.
`src/test/run_cc_fill_record_boundary_test.sh` is a self-contained Groovy test
(uses Maven and a JanusGraph lib path set in the script).

Known baseline failures in `src/test/python` on every machine (the tests are
out of date with the cron scripts, not tied to a host): `test_cc_graph_cron`
(expects the removed `src/sh/cron/CC/processTags.sh` and an older
`importTags.sh`), `test_ijclab_fillocol_shell` (expects the lock under
`~/.cache/Lomikel/cron/` and logs under `$TMPDIR`, while `fillOCol.sh` uses
`/tmp`), and
`test_lsst_tags_single_source` (expects a `/home/almalinux/...` path, while the
scripts use `~/Lomikel`). Compare against an unmodified `origin/master`
checkout and report baseline failures separately from regressions.

## Production sites (CC and IJCLab)

The Fink production deployments are examples of site configurations, not
requirements for a local user:

- `ant/build-CC-*.properties`, `ant/build-IJCLab-*.properties` and
  `ant/target-{CC,IJCLab}.properties` configure those sites' servers.
- `src/sh/cron/{CC,IJCLab}/` are the sites' cron jobs, running
  `src/work/{CC,IJCLab}/*.groovy` against their HBase, JanusGraph,
  Elasticsearch and HDFS, e.g.
  `java -jar ../lib/Lomikel-Janus-${version}.exe.jar -b -s ../src/work/CC/importTags.groovy -o "cls='rubin.tag_xxx',delay=1"`.
- The `gremlin_console_{CC,IJCLab}` aliases need `CCRW.properties` /
  `IJCLabRW.properties` in `${janusgraph_dir}/conf/gremlin-server/`, and
  `gremlin_{CC,IJCLab}` use `src/gremlin/start_{CC,IJCLab}.gremlin`; adapt
  them for your own JanusGraph.

## Conventions

- Work in a fresh worktree/branch from `origin/master`; personal checkouts may be stale.
- Keep changes minimal and preserve existing behaviour, labels and URL semantics
  unless the change is intentional; when behaviour changes, update the tests and say so.
- AlertsView, LightCurveView and ClassificationView must also work as static
  pages outside the WAR; do not add JSP/WAR-only dependencies to them without need.
- Do not use the obsolete `StructureCreator` in Januser work.
- Logging is Log4j2 (`src/java/log4j2.xml`) with SLF4J bridged; the bundled
  ZooKeeper is HBase-shaded (`org.apache.hadoop.hbase.shaded.org.apache.zookeeper`).
- Never commit credentials; Elasticsearch/JanusGraph writes require authentication
  and must not be exposed through browser code.
- If a WAR-only UI failure appears, first suspect stale deployed assets and redeploy
  a freshly built WAR.
- Commit as `Julius Hrivnac <40384767+hrivnac@users.noreply.github.com>`;
  PRs against `hrivnac/Lomikel` with Problem / Change / Verification sections.
