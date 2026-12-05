"""Lane w47-q4 item 4 (cold review w47 L1, L2): the page refusal check runs in the suite, and the pass-total refusal says
the same words on the page as the backend answers Hermes.

L1: checks/l2-refusal.cjs (the real use-shoot-submission.js hook in node vm, fake REST) had no runner.
L2: the backend passes "the passes add up to N steps; steps is M" through as its message (h3_controls._control_diagnostic);
the page turned that same text into "Check the generation settings and try again."

Changed by w47-r2 item 4 (cold review w47 rounds 4-5, M2): "steps is 6" named the parameter. Page and Hermes now say
"The passes add up to 7 steps; the shot has 6", and so does the page's own check before Generate (sampling-passes.js).
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from tests.backend.helpers import load_repository_plugin_api

ROOT = Path(__file__).resolve().parents[2]
TOTAL = "the passes add up to 7 steps; steps is 6"
WORDS = "The passes add up to 7 steps; the shot has 6"


def _node(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["node", *args], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=120)


def test_the_page_refusal_check_runs():
    result = _node(str(ROOT / "checks" / "l2-refusal.cjs"))
    assert result.returncode == 0, result.stdout + result.stderr


def test_the_pass_total_refusal_says_the_same_words_on_the_page_and_to_hermes():
    api = load_repository_plugin_api()
    # What Hermes is answered (managed_submit_1 direct path, video_line_1 admission: the diagnostic's message).
    hermes = api._h3k_module.H3ControlError(TOTAL).diagnostic["message"]
    assert hermes == WORDS, hermes
    # What the page shows for that refusal: the real artistRefusal of use-shoot-submission.js.
    probe = (
        "const fs=require('fs'),vm=require('vm');"
        "const s=fs.readFileSync('desktop/film-suite/src/shoot/parts/use-shoot-submission.js','utf8')"
        ".replace(/^import .*;\\s*$/gm,'').replace('export function useShootSubmission','function useShootSubmission');"
        "const c={useCallback:f=>f,useEffect:()=>{},String,RegExp,Number,Object,Array};vm.createContext(c);"
        f"process.stdout.write(JSON.stringify(vm.runInContext(s+'\\nartistRefusal',c)({json.dumps(TOTAL)})))"
    )
    result = _node("-e", probe)
    assert result.returncode == 0, result.stderr
    page = json.loads(result.stdout)
    assert page == hermes == WORDS, (page, hermes)


def test_the_pages_own_check_before_generate_says_the_same_words():
    # The real passesBlocker of sampling-passes.js (the rest of the module renders UI and is not needed here).
    probe = (
        "const fs=require('fs'),vm=require('vm');"
        "const s=fs.readFileSync('desktop/film-suite/src/shoot/panel/sampling-passes.js','utf8');"
        "const a=s.indexOf('function passesBlocker('),b=s.indexOf(String.fromCharCode(10)+'}',a)+2;"
        "const c={Number};vm.createContext(c);"
        "process.stdout.write(JSON.stringify(vm.runInContext(s.slice(a,b)+';passesBlocker',c)"
        "({recipe:'custom',steps:6,passes:[{steps:4,noise:true},{steps:3,noise:false}]})))"
    )
    result = _node("-e", probe)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == WORDS, result.stdout
