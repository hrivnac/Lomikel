import base64
import os
from pathlib import Path
import secrets
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "work"))
import fink_es_http as es


class Authentication(unittest.TestCase):
    @patch.dict(os.environ, {}, clear=True)
    def test_requests(self):
        url = "http://127.0.0.1:24499/_search/scroll"
        with patch("requests.adapters.HTTPAdapter.send") as send:
            send.return_value.is_redirect = False
            send.return_value.history = []
            es.post(url)
            self.assertNotIn("Authorization", send.call_args[0][0].headers)
            os.environ["FINK_ES_USER"] = "fixture"
            with self.assertRaises(ValueError):
                es.get(url)
            value = secrets.token_hex(16)
            os.environ["FINK_ES_PASSWORD"] = value
            expected = "Basic " + base64.b64encode(("fixture:" + value).encode()).decode()
            for call in (es.get, es.post, es.delete):
                call(url)
                headers = send.call_args[0][0].headers
                self.assertNotIn("-u", headers)
                self.assertTrue(headers.get("Authorization") == expected)
            for host, site, port in [("134.158.243.139", "CC", "21001"),
                                     ("157.136.253.253", "IJCLAB", "21002")]:
                remote = f"http://{host}:24499/index/_search"
                with self.assertRaises(ValueError):
                    es.post(remote)
                os.environ[f"FINK_ES_{site}_PORT"] = port
                es.post(remote)
                self.assertEqual(send.call_args[0][0].url, f"http://127.0.0.1:{port}/index/_search")
            with self.assertRaises(ValueError):
                es.post("http://example.invalid/_search")