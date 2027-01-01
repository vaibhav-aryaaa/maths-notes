import json
import os
import re
import sys
import time
from typing import Any

from PIL import Image, ImageOps

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

import apps.calculator.utils as calc_utils  # noqa: E402
from constants import GEMINI_API_KEY  # noqa: E402
from evals.normalize import compare_answers  # noqa: E402


def _format_solutions_to_answer(answers_list: list[dict[str, Any]]) -> str:
    if not answers_list:
        return ""
    if len(answers_list) == 1:
        res = answers_list[0].get("result")
        return str(res) if res is not None else ""
    pairs = []
    for item in answers_list:
        expr = item.get("expr") or ""
        res = item.get("result")
        if expr and expr != "ans" and not expr.isdigit():
            pairs.append(f"{expr} = {res}")
        else:
            pairs.append(str(res))
    return ", ".join(pairs)


def _call_analyze_with_retry(img: Image.Image, provider: str) -> tuple[list[dict[str, Any]], int]:
    """Call apps.calculator.utils.analyze_image with SOLVER_PROVIDER patched to `provider`."""
    orig_provider = calc_utils.SOLVER_PROVIDER
    calc_utils.SOLVER_PROVIDER = provider
    calls = 0
    try:
        for attempt in range(3):
            try:
                calls += 1
                res = calc_utils.analyze_image(img, {})
                return res, calls
            except Exception as e:
                err_msg = str(e)
                if "429" in err_msg or "rate_limit" in err_msg.lower():
                    m = re.search(r"try again in (\d+(?:\.\d+)?)s", err_msg)
                    wait_sec = float(m.group(1)) + 2.0 if m else 15.0
                    print(f"  [{provider} 429] waiting {wait_sec:.1f}s (attempt {attempt + 1})...", flush=True)
                    time.sleep(wait_sec)
                    continue
                raise
        raise RuntimeError(f"Failed after retries for provider={provider}")
    finally:
        calc_utils.SOLVER_PROVIDER = orig_provider


def run_experiment() -> dict[str, Any]:
    cases_path = os.path.join(BASE_DIR, "evals", "cases.json")
    hw_dir = os.path.join(BASE_DIR, "evals", "handwritten")
    with open(cases_path) as f:
        cases = [c for c in json.load(f) if c.get("has_handwritten_crop")]

    providers = [("groq", 2)]
    if GEMINI_API_KEY:
        providers.append(("gemini", 1))

    summary: dict[str, dict[str, dict[str, int]]] = {}
    details: list[dict[str, Any]] = []
    call_counts = {"groq": 0, "gemini": 0}

    for provider, runs in providers:
        summary[provider] = {
            "BW": {"correct": 0, "total": 0},
            "WB": {"correct": 0, "total": 0},
        }
        print(f"\n=== Provider: {provider} ({runs} run(s) per variant, {len(cases)} cases) ===", flush=True)
        for case in cases:
            img_path = os.path.join(hw_dir, case["crop_file"])
            bw_img = Image.open(img_path).convert("RGB")
            wb_img = ImageOps.invert(bw_img.convert("L")).convert("RGB")

            for variant, img in [("BW", bw_img), ("WB", wb_img)]:
                for run_idx in range(1, runs + 1):
                    try:
                        answers, calls = _call_analyze_with_retry(img, provider)
                        call_counts[provider] += calls
                        got = _format_solutions_to_answer(answers)
                        ok = compare_answers(case["expected"], got, accept=case.get("accept", []))
                        err = None
                    except Exception as e:
                        got = ""
                        ok = False
                        err = str(e)

                    summary[provider][variant]["total"] += 1
                    if ok:
                        summary[provider][variant]["correct"] += 1

                    details.append(
                        {
                            "provider": provider,
                            "id": case["id"],
                            "variant": variant,
                            "run": run_idx,
                            "expected": case["expected"],
                            "got": got,
                            "correct": ok,
                            "error": err,
                        }
                    )
                    status = "PASS" if ok else "FAIL"
                    print(
                        f"  [{provider}] {case['id']} {variant} run {run_idx}: {status} "
                        f"(expected={case['expected']!r}, got={got!r})",
                        flush=True,
                    )
                    time.sleep(1.5 if provider == "groq" else 0.5)

    return {"summary": summary, "call_counts": call_counts, "details": details}


def write_markdown(results: dict[str, Any], out_path: str) -> None:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    summary = results["summary"]
    call_counts = results["call_counts"]
    details = results["details"]

    lines = [
        "# Background Comparison Experiment (BW vs WB)",
        "",
        "Comparison of dark-on-white (`BW`, original handwritten eval crops) vs. white-on-black (`WB`, grayscale + inverted to match what the app sends) using `apps.calculator.utils.analyze_image` on the 15 handwritten cases in `evals/handwritten/`.",
        "",
        "- `maths-note-be/evals/real/`: Not present (0 real payload images).",
        f"- Total API calls used: Groq = {call_counts['groq']}, Gemini = {call_counts['gemini']}.",
        "",
        "## Summary Table",
        "",
        "| Provider | Variant | Runs | Correct | Total | Accuracy |",
        "| --- | --- | --- | --- | --- | --- |",
    ]
    for provider, variants in summary.items():
        runs = 2 if provider == "groq" else 1
        for variant in ("BW", "WB"):
            c = variants[variant]["correct"]
            t = variants[variant]["total"]
            pct = f"{(100.0 * c / t):.1f}%" if t else "0.0%"
            lines.append(f"| {provider} | {variant} | {runs} | {c} | {t} | {pct} |")

    lines.extend(
        [
            "",
            "## Per-Run Details",
            "",
            "| Provider | Case | Variant | Run | Expected | Got | Result |",
            "| --- | --- | --- | --- | --- | --- | --- |",
        ]
    )
    for d in details:
        res_str = "PASS" if d["correct"] else ("ERR" if d["error"] else "FAIL")
        got_str = d["got"].replace("|", "\\|")
        exp_str = d["expected"].replace("|", "\\|")
        lines.append(
            f"| {d['provider']} | {d['id']} | {d['variant']} | {d['run']} | `{exp_str}` | `{got_str}` | {res_str} |"
        )

    with open(out_path, "w") as f:
        f.write("\n".join(lines) + "\n")


if __name__ == "__main__":
    res = run_experiment()
    out_md = os.path.join(os.path.dirname(BASE_DIR), "docs", "background-experiment.md")
    write_markdown(res, out_md)
    print("\n=== SUMMARY ===")
    print(json.dumps({"summary": res["summary"], "call_counts": res["call_counts"]}, indent=2))
    print(f"Wrote {out_md}")
