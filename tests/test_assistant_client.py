"""Le mode API avec le vrai client `anthropic`, branché sur un faux serveur local.

Ignoré si le client n'est pas installé (il est facultatif). Aucune clé, aucun appel à l'extérieur.
"""

import importlib.util
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

from arbre import assistant
from tests.test_assistant import LIEN, BaseAssistant, pere

USAGE = {"input_tokens": 100, "output_tokens": 20}


def message(arret: str, *contenu: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6",
        "content": list(contenu), "stop_reason": arret, "stop_sequence": None, "usage": USAGE,
    }  # fmt: skip


REPONSES = (
    message(
        "tool_use",
        {"type": "server_tool_use", "id": "srvtoolu_1", "name": "web_search", "input": {"query": "Martin Cholet"}},
        {
            "type": "web_search_tool_result",
            "tool_use_id": "srvtoolu_1",
            "content": [{"type": "web_search_result", "url": LIEN, "title": "Relevé", "encrypted_content": "x", "page_age": None}],
        },
        {"type": "tool_use", "id": "toolu_1", "name": assistant.NOM_OUTIL, "input": pere()},
    ),
    message("end_turn", {"type": "text", "text": "Père proposé."}),
)


class TestVraiClient(BaseAssistant):
    def setUp(self) -> None:
        if importlib.util.find_spec("anthropic") is None:
            self.skipTest("client anthropic non installé")
        super().setUp()
        self.recues: list[dict[str, Any]] = []
        test = self

        class FauxServeur(BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802
                test.recues.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
                corps = json.dumps(REPONSES[len(test.recues) - 1]).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(corps)))
                self.end_headers()
                self.wfile.write(corps)

            def log_message(self, *arguments: object) -> None:
                """Silence : le serveur ne sert qu'à ce test."""

        serveur = HTTPServer(("127.0.0.1", 0), FauxServeur)
        self.addCleanup(serveur.server_close)
        self.addCleanup(serveur.shutdown)
        threading.Thread(target=serveur.serve_forever, daemon=True).start()
        self.adresse = f"http://127.0.0.1:{serveur.server_port}"

    def test_echange_complet(self) -> None:
        import anthropic

        client = anthropic.Anthropic(api_key="cle-de-test", base_url=self.adresse, max_retries=0)
        bilan = assistant.chercher(client, self.depot, self.ancetre)
        self.assertEqual((bilan.texte, len(bilan.propositions), len(self.en_attente())), ("Père proposé.", 1, 1))
        renvoi = self.recues[1]["messages"]
        self.assertEqual([bloc["type"] for bloc in renvoi[1]["content"]], [b["type"] for b in REPONSES[0]["content"]])
        self.assertEqual(renvoi[1]["content"][1]["content"][0]["encrypted_content"], "x", "à renvoyer tel quel à l'API")
        self.assertEqual([bloc["type"] for bloc in renvoi[2]["content"]], ["tool_result"])
