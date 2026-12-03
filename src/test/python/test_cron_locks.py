"""Lock-file contract of the production cron scripts in src/sh/cron.

Each script keeps /tmp/<job>.lock holding the PID of the running job (the
Fink fill monitors read it), removes it on any exit, refuses to start while
the PID in the lock is alive, and replaces a lock whose PID is gone.

The tests run copies of the scripts with /tmp redirected into a temporary
directory, HOME pointed at a temporary tree and java stubbed, so they never
touch real cron locks or logs and make no server connections.
Run: python3 -m unittest discover -s src/test/python -p 'test_cron_locks.py' -v
"""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
CRON = ROOT / "src/sh/cron"

# script -> (lock name, "Already ..." message)
SCRIPTS = {
    "CC/importTags.sh": ("importTags", "Already importing Tags"),
    "CC/fillES-radec.sh": ("fillES-radec", "Already filling ES-radec"),
    "CC/fillES-mjd.sh": ("fillES-mjd", "Already filling ES-mjd"),
    "IJCLab/fillES.sh": ("fillES", "Already filling ES"),
    "IJCLab/fillOCol.sh": ("fillOCol", "Already filling OCol"),
}


def dead_pid():
    """A PID that cannot belong to any process (above kernel.pid_max)."""
    try:
        return int(Path("/proc/sys/kernel/pid_max").read_text()) + 1
    except OSError:
        return 2 ** 22 + 1


class CronLockTest(unittest.TestCase):
    def run_script(self, script, status=0, lock_content=None):
        with tempfile.TemporaryDirectory(prefix="cron-lock-") as directory:
            root = Path(directory)
            tmp = root / "tmp"
            tmp.mkdir()
            home = root / "home"
            (home / "Lomikel/ant").mkdir(parents=True)
            (home / "Lomikel/ant/setup.sh").write_text("version=test\n")
            tags = home / "Lomikel/src/sh/cron/CC/LSSTTags.lst"
            tags.parent.mkdir(parents=True)
            tags.write_bytes((CRON / "CC/LSSTTags.lst").read_bytes())
            bindir = root / "bin"
            bindir.mkdir()
            calls = root / "calls"
            java = bindir / "java"
            java.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$CRON_TEST_CALLS"\n'
                            'exit "$CRON_TEST_STATUS"\n')
            java.chmod(0o755)
            name, _message = SCRIPTS[script]
            lock = tmp / f"{name}.lock"
            if lock_content is not None:
                lock.write_text(lock_content)
            copy = root / Path(script).name
            copy.write_text((CRON / script).read_text().replace("/tmp/", f"{tmp}/"))
            env = dict(os.environ, HOME=str(home), TMPDIR=str(tmp),
                       PATH=f"{bindir}{os.pathsep}{os.environ['PATH']}",
                       CRON_TEST_CALLS=str(calls), CRON_TEST_STATUS=str(status))
            result = subprocess.run(["bash", str(copy)], env=env, text=True,
                                    capture_output=True, timeout=20)
            invocations = calls.read_text().splitlines() if calls.exists() else []
            logs = "\n".join(p.read_text() for p in tmp.glob(f"{name}-*.log"))
            remaining = lock.read_text() if lock.exists() else None
            return result, invocations, logs, remaining

    def test_success_removes_lock(self):
        for script in SCRIPTS:
            with self.subTest(script=script):
                result, invocations, _logs, lock = self.run_script(script)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertTrue(invocations)
                self.assertIsNone(lock, "lock left after a successful run")

    def test_java_failure_keeps_status_and_removes_lock(self):
        for script in SCRIPTS:
            with self.subTest(script=script):
                result, invocations, _logs, lock = self.run_script(script, status=23)
                self.assertEqual(result.returncode, 23, result.stdout + result.stderr)
                self.assertEqual(len(invocations), 1, "must stop at the first failure")
                self.assertIsNone(lock, "a failed run must not block later cron runs")

    def test_live_lock_blocks_without_java(self):
        live = str(os.getpid())  # this test process is certainly running
        for script, (_name, message) in SCRIPTS.items():
            with self.subTest(script=script):
                result, invocations, _logs, lock = self.run_script(
                    script, lock_content=live + "\n")
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertIn(message, result.stdout)
                self.assertEqual(invocations, [])
                self.assertEqual(lock, live + "\n", "another job's lock must be kept")

    def test_stale_lock_is_replaced_and_logged(self):
        for stale in (f"{dead_pid()}\n", "", "garbage\n"):
            for script in SCRIPTS:
                with self.subTest(script=script, stale=stale):
                    result, invocations, logs, lock = self.run_script(
                        script, lock_content=stale)
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    self.assertTrue(invocations)
                    self.assertIn("Removed stale", logs)
                    self.assertIsNone(lock)

    def test_fill_es_scripts_run_both_delays(self):
        for script, groovy in (("CC/fillES-radec.sh", "fillES-radec.groovy"),
                               ("CC/fillES-mjd.sh", "fillES-mjd.groovy")):
            with self.subTest(script=script):
                _result, invocations, _logs, _lock = self.run_script(script)
                self.assertEqual(len(invocations), 2, invocations)
                for call, delay in zip(invocations, (1, 2)):
                    self.assertIn(f"/src/work/CC/{groovy}", call)
                    self.assertTrue(call.endswith(f"-o delay={delay}"), call)

    def test_deprecated_cc_fillocol_is_removed(self):
        self.assertFalse((CRON / "CC/fillOCol.sh").exists())


if __name__ == "__main__":
    unittest.main()
