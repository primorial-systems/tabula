#!/usr/bin/env python3
"""
Python MCP Client Bridge for `@primorial/tabula-mcp` (`tabula_client.py`)
==========================================================================

Zero-dependency stdio JSON-RPC 2.0 client bridging Python agents, `surfaceos`,
and tooling directly to Tabula's fail-closed soundness-audited MCP server:
  - `tabula_ask`
  - `tabula_teach_fact`
  - `tabula_audit_claim`
  - `tabula_derive_math`
  - `tabula_propose_conjecture`
  - `tabula_explain_provenance`
  - `tabula_check_dimensions`
  - `tabula_fit_experiment_table`
  - `tabula_select_materials`
  - `tabula_ingest_scientific_text`
  - `tabula_list_conjectures`
  - `tabula_review_paper`
"""

from __future__ import annotations

import json
import os
from pathlib import Path
import subprocess
from typing import Any, Dict, List, Optional, Sequence


DEFAULT_MCP_CLI = Path(__file__).resolve().parent.parent / "dist" / "cli.js"


class TabulaMcpError(RuntimeError):
    """Raised when `@primorial/tabula-mcp` returns a JSON-RPC error or exits unexpectedly."""


class TabulaMcpClient:
    """
    Synchronous stdio JSON-RPC 2.0 client for `@primorial/tabula-mcp`.

    Usage:
        with TabulaMcpClient() as client:
            client.teach_fact("A robin is a bird.")
            client.teach_fact("A bird can fly.")
            ans = client.ask("Can a robin fly?")
    """

    def __init__(
        self,
        cli_path: Optional[str | Path] = None,
        node_executable: str = "node",
        server_url: Optional[str] = None,
        env: Optional[Dict[str, str]] = None,
    ) -> None:
        self.cli_path = Path(cli_path) if cli_path is not None else DEFAULT_MCP_CLI
        self.node_executable = node_executable
        self.server_url = server_url
        self.extra_env = dict(env or {})
        self._proc: Optional[subprocess.Popen[str]] = None
        self._next_id = 1
        self.server_info: Dict[str, Any] = {}

    def start(self) -> Dict[str, Any]:
        """Spawn the `@primorial/tabula-mcp` stdio server and run MCP `initialize`."""
        if self._proc is not None and self._proc.poll() is None:
            return self.server_info
        if not self.cli_path.is_file():
            raise FileNotFoundError(
                f"Tabula MCP entrypoint not found at {self.cli_path}. "
                "Run `npm run build --workspace @primorial/tabula-mcp` first."
            )

        cmd: List[str] = [self.node_executable, str(self.cli_path)]
        if self.server_url:
            cmd.extend(["--server-url", self.server_url])

        merged_env = os.environ.copy()
        merged_env.update(self.extra_env)

        self._proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            bufsize=1,
            env=merged_env,
        )
        init_res = self._request(
            "initialize",
            {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "tabula-python-client", "version": "0.1.0"},
            },
        )
        self.server_info = init_res.get("serverInfo", {})
        self._notify("notifications/initialized", {})
        return init_res

    def close(self) -> None:
        """Close stdin and cleanly terminate the `@primorial/tabula-mcp` subprocess."""
        if self._proc is None:
            return
        try:
            if self._proc.stdin is not None and not self._proc.stdin.closed:
                self._proc.stdin.close()
            self._proc.wait(timeout=5)
        except Exception:
            self._proc.kill()
        finally:
            self._proc = None

    def __enter__(self) -> "TabulaMcpClient":
        self.start()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def _ensure_started(self) -> subprocess.Popen[str]:
        if self._proc is None or self._proc.poll() is not None:
            self.start()
        assert self._proc is not None
        return self._proc

    def _notify(self, method: str, params: Optional[Dict[str, Any]] = None) -> None:
        proc = self._ensure_started()
        assert proc.stdin is not None
        frame = {"jsonrpc": "2.0", "method": method, "params": params or {}}
        proc.stdin.write(json.dumps(frame) + "\n")
        proc.stdin.flush()

    def _request(self, method: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        proc = self._ensure_started()
        assert proc.stdin is not None and proc.stdout is not None
        req_id = self._next_id
        self._next_id += 1
        frame = {"jsonrpc": "2.0", "id": req_id, "method": method, "params": params or {}}
        proc.stdin.write(json.dumps(frame) + "\n")
        proc.stdin.flush()

        while True:
            line = proc.stdout.readline()
            if not line:
                stderr_txt = proc.stderr.read() if proc.stderr is not None else ""
                raise TabulaMcpError(
                    f"Tabula MCP server closed stdout before replying to {method}. stderr={stderr_txt.strip()}"
                )
            stripped = line.strip()
            if not stripped:
                continue
            resp = json.loads(stripped)
            if resp.get("id") != req_id:
                continue
            if "error" in resp and resp["error"] is not None:
                err = resp["error"]
                raise TabulaMcpError(f"JSON-RPC error {err.get('code')}: {err.get('message')}")
            return resp.get("result", {})

    def list_tools(self) -> List[Dict[str, Any]]:
        """List all MCP tools exposed by `@primorial/tabula-mcp`."""
        res = self._request("tools/list", {})
        return list(res.get("tools", []))

    def call_tool(self, name: str, arguments: Dict[str, Any]) -> Dict[str, Any]:
        """Invoke an MCP tool by name and return its parsed soundness-audited envelope."""
        res = self._request("tools/call", {"name": name, "arguments": arguments})
        if isinstance(res.get("structuredContent"), dict):
            return res["structuredContent"]
        content = res.get("content") or []
        if content and isinstance(content[0], dict) and isinstance(content[0].get("text"), str):
            return json.loads(content[0]["text"])
        return res

    # ── High-Level Epistemic Tool Helpers ────────────────────────────────────

    def ask(self, query: str) -> Dict[str, Any]:
        return self.call_tool("tabula_ask", {"query": query})

    def teach_fact(self, statement: str) -> Dict[str, Any]:
        return self.call_tool("tabula_teach_fact", {"statement": statement})

    def audit_claim(self, claim: str) -> Dict[str, Any]:
        return self.call_tool("tabula_audit_claim", {"claim": claim})

    def derive_math(self, expression: str) -> Dict[str, Any]:
        return self.call_tool("tabula_derive_math", {"expression": expression})

    def propose_conjecture(
        self,
        subject: str,
        predicate: Optional[str] = None,
        object: Optional[str] = None,
    ) -> Dict[str, Any]:
        args: Dict[str, Any] = {"subject": subject}
        if predicate is not None:
            args["predicate"] = predicate
        if object is not None:
            args["object"] = object
        return self.call_tool("tabula_propose_conjecture", args)

    def explain_provenance(self, query: Optional[str] = None) -> Dict[str, Any]:
        args: Dict[str, Any] = {}
        if query is not None:
            args["query"] = query
        return self.call_tool("tabula_explain_provenance", args)

    # ── High-Level Co-Scientist & Materials Research Helpers (Phase S4-B) ────

    def check_dimensions(self, lhs: str, rhs: str) -> Dict[str, Any]:
        return self.call_tool("tabula_check_dimensions", {"lhs": lhs, "rhs": rhs})

    def fit_experiment_table(
        self,
        x_name: str,
        y_name: str,
        rows: Sequence[Dict[str, float]],
        held_out_rows: Optional[Sequence[Dict[str, float]]] = None,
        within_regime: Optional[str] = None,
        outside_regime: Optional[str] = None,
        tolerance_pct: Optional[float] = None,
    ) -> Dict[str, Any]:
        args: Dict[str, Any] = {
            "xName": x_name,
            "yName": y_name,
            "rows": list(rows),
        }
        if held_out_rows is not None:
            args["heldOutRows"] = list(held_out_rows)
        if within_regime is not None:
            args["withinRegime"] = within_regime
        if outside_regime is not None:
            args["outsideRegime"] = outside_regime
        if tolerance_pct is not None:
            args["tolerancePct"] = tolerance_pct
        return self.call_tool("tabula_fit_experiment_table", args)

    def select_materials(
        self,
        objective: str,
        direction: str = "maximize",
        constraints: Optional[Sequence[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        args: Dict[str, Any] = {"objective": objective, "direction": direction}
        if constraints is not None:
            args["constraints"] = list(constraints)
        return self.call_tool("tabula_select_materials", args)

    def ingest_scientific_text(self, text: str, citation: str = "lab-notebook") -> Dict[str, Any]:
        return self.call_tool("tabula_ingest_scientific_text", {"text": text, "citation": citation})

    def list_conjectures(self, status: Optional[str] = None) -> Dict[str, Any]:
        args: Dict[str, Any] = {}
        if status is not None:
            args["status"] = status
        return self.call_tool("tabula_list_conjectures", args)

    def review_paper(self, manuscript: str, verify_citations_online: bool = False) -> Dict[str, Any]:
        return self.call_tool(
            "tabula_review_paper",
            {
                "manuscript": manuscript,
                "verifyCitationsOnline": bool(verify_citations_online),
            },
        )


if __name__ == "__main__":
    with TabulaMcpClient() as client:
        print("Server Info:", json.dumps(client.server_info))
        print("Tools:", [t["name"] for t in client.list_tools()])
        client.teach_fact("A robin is a bird.")
        client.teach_fact("A bird can fly.")
        print("Ask:", json.dumps(client.ask("Can a robin fly?")))
        print("Math:", json.dumps(client.derive_math("3 * x + 9 = 30")))
