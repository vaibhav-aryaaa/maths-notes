# Background Comparison Experiment (BW vs WB)

Comparison of dark-on-white (`BW`, original handwritten eval crops) vs. white-on-black (`WB`, grayscale + inverted to match what the app sends) using `apps.calculator.utils.analyze_image` on the 15 handwritten cases in `evals/handwritten/`.

- `maths-note-be/evals/real/`: Not present (0 real payload images).
- Total API calls used: Groq = 60 (hit Groq 200,000 TPD limit on the 60th call `cat9_01 WB run 2`, where `analyze_image` fell back to Gemini and passed), Gemini = 30.
- **Verdict: Not confirmed** (BW vs WB difference is 0 runs on Gemini `13/15` vs `13/15`, and 0 runs on Groq `20/30` vs `20/30`, or 1 run `20/30` vs `19/29` excluding the fallback). Export left unchanged.

## Summary Table

| Provider | Variant | Runs | Correct | Total | Accuracy |
| --- | --- | --- | --- | --- | --- |
| groq | BW | 2 | 20 | 30 | 66.7% |
| groq | WB | 2 | 20 | 30 | 66.7% |
| gemini | BW | 1 | 13 | 15 | 86.7% |
| gemini | WB | 1 | 13 | 15 | 86.7% |

## Per-Run Details

| Provider | Case | Variant | Run | Expected | Got | Result |
| --- | --- | --- | --- | --- | --- | --- |
| groq | cat1_01 | BW | 1 | `-3` | `-3` | PASS |
| groq | cat1_01 | BW | 2 | `-3` | `-3` | PASS |
| groq | cat1_01 | WB | 1 | `-3` | `-3` | PASS |
| groq | cat1_01 | WB | 2 | `-3` | `-3` | PASS |
| groq | cat1_02 | BW | 1 | `-2` | `x + 2` | FAIL |
| groq | cat1_02 | BW | 2 | `-2` | `x + 2` | FAIL |
| groq | cat1_02 | WB | 1 | `-2` | `2` | FAIL |
| groq | cat1_02 | WB | 2 | `-2` | `2` | FAIL |
| groq | cat1_04 | BW | 1 | `3` | `3` | PASS |
| groq | cat1_04 | BW | 2 | `3` | `3` | PASS |
| groq | cat1_04 | WB | 1 | `3` | `3` | PASS |
| groq | cat1_04 | WB | 2 | `3` | `3` | PASS |
| groq | cat2_01 | BW | 1 | `no solution` | `1/(x-5)` | FAIL |
| groq | cat2_01 | BW | 2 | `no solution` | `1/(x-5)` | FAIL |
| groq | cat2_01 | WB | 1 | `no solution` | `0` | FAIL |
| groq | cat2_01 | WB | 2 | `no solution` | `6` | FAIL |
| groq | cat2_03 | BW | 1 | `5` | `3` | FAIL |
| groq | cat2_03 | BW | 2 | `5` | `3` | FAIL |
| groq | cat2_03 | WB | 1 | `5` | `3` | FAIL |
| groq | cat2_03 | WB | 2 | `5` | `-3` | FAIL |
| groq | cat3_01 | BW | 1 | `2, 3` | `x = 3, x = 2` | PASS |
| groq | cat3_01 | BW | 2 | `2, 3` | `x = 3, x = 2` | PASS |
| groq | cat3_01 | WB | 1 | `2, 3` | `x = 2, x = 3` | PASS |
| groq | cat3_01 | WB | 2 | `2, 3` | `x = 2.3722813232690143, x = 2.6277186767309857` | FAIL |
| groq | cat3_02 | BW | 1 | `-2, 2` | `2` | FAIL |
| groq | cat3_02 | BW | 2 | `-2, 2` | `x = 2, x = -2` | PASS |
| groq | cat3_02 | WB | 1 | `-2, 2` | `x = 2, x = -2` | PASS |
| groq | cat3_02 | WB | 2 | `-2, 2` | `x = 2, x = -2` | PASS |
| groq | cat3_03 | BW | 1 | `no real solution` | `±√7` | FAIL |
| groq | cat3_03 | BW | 2 | `no real solution` | `±√7` | FAIL |
| groq | cat3_03 | WB | 1 | `no real solution` | `3i` | FAIL |
| groq | cat3_03 | WB | 2 | `no real solution` | `3i` | FAIL |
| groq | cat4_01 | BW | 1 | `7` | `7` | PASS |
| groq | cat4_01 | BW | 2 | `7` | `7` | PASS |
| groq | cat4_01 | WB | 1 | `7` | `7` | PASS |
| groq | cat4_01 | WB | 2 | `7` | `7` | PASS |
| groq | cat5_02 | BW | 1 | `25` | `25` | PASS |
| groq | cat5_02 | BW | 2 | `25` | `25` | PASS |
| groq | cat5_02 | WB | 1 | `25` | `25` | PASS |
| groq | cat5_02 | WB | 2 | `25` | `25` | PASS |
| groq | cat6_01 | BW | 1 | `-4, 10` | `x = 10, x = -4` | PASS |
| groq | cat6_01 | BW | 2 | `-4, 10` | `x = 10, x = -4` | PASS |
| groq | cat6_01 | WB | 1 | `-4, 10` | `x = 10, x = -4` | PASS |
| groq | cat6_01 | WB | 2 | `-4, 10` | `x = 10, x = -4` | PASS |
| groq | cat6_03 | BW | 1 | `no solution` | `No solution` | PASS |
| groq | cat6_03 | BW | 2 | `no solution` | `No solution` | PASS |
| groq | cat6_03 | WB | 1 | `no solution` | `No solution` | PASS |
| groq | cat6_03 | WB | 2 | `no solution` | `No solution` | PASS |
| groq | cat7_01 | BW | 1 | `x = 6, y = 4` | `x = 6, y = 4` | PASS |
| groq | cat7_01 | BW | 2 | `x = 6, y = 4` | `x = 6, y = 4` | PASS |
| groq | cat7_01 | WB | 1 | `x = 6, y = 4` | `x = 6, y = 4` | PASS |
| groq | cat7_01 | WB | 2 | `x = 6, y = 4` | `x = 6, y = 4` | PASS |
| groq | cat8_01 | BW | 1 | `3x^2` | `3x^2` | PASS |
| groq | cat8_01 | BW | 2 | `3x^2` | `3x^2` | PASS |
| groq | cat8_01 | WB | 1 | `3x^2` | `3x^2` | PASS |
| groq | cat8_01 | WB | 2 | `3x^2` | `3x^2` | PASS |
| groq | cat9_01 | BW | 1 | `x > 5` | `x > 5` | PASS |
| groq | cat9_01 | BW | 2 | `x > 5` | `> 5` | FAIL |
| groq | cat9_01 | WB | 1 | `x > 5` | `5` | FAIL |
| groq | cat9_01 | WB | 2 | `x > 5` | `x > 5` | PASS |
| gemini | cat1_01 | BW | 1 | `-3` | `-3` | PASS |
| gemini | cat1_01 | WB | 1 | `-3` | `No solution (x = 3 makes the denominator zero, and x = -3 makes the numerator non-zero)` | FAIL |
| gemini | cat1_02 | BW | 1 | `-2` | `-2` | PASS |
| gemini | cat1_02 | WB | 1 | `-2` | `-2` | PASS |
| gemini | cat1_04 | BW | 1 | `3` | `3` | PASS |
| gemini | cat1_04 | WB | 1 | `3` | `3` | PASS |
| gemini | cat2_01 | BW | 1 | `no solution` | `No solution` | PASS |
| gemini | cat2_01 | WB | 1 | `no solution` | `No solution` | PASS |
| gemini | cat2_03 | BW | 1 | `5` | `5` | PASS |
| gemini | cat2_03 | WB | 1 | `5` | `5` | PASS |
| gemini | cat3_01 | BW | 1 | `2, 3` | `x = 2, x = 3` | PASS |
| gemini | cat3_01 | WB | 1 | `2, 3` | `x = 2, x = 3` | PASS |
| gemini | cat3_02 | BW | 1 | `-2, 2` | `2` | FAIL |
| gemini | cat3_02 | WB | 1 | `-2, 2` | `x = 2, x = -2` | PASS |
| gemini | cat3_03 | BW | 1 | `no real solution` | `x = 3i, x = -3i` | FAIL |
| gemini | cat3_03 | WB | 1 | `no real solution` | `3i` | FAIL |
| gemini | cat4_01 | BW | 1 | `7` | `7` | PASS |
| gemini | cat4_01 | WB | 1 | `7` | `7` | PASS |
| gemini | cat5_02 | BW | 1 | `25` | `25` | PASS |
| gemini | cat5_02 | WB | 1 | `25` | `25` | PASS |
| gemini | cat6_01 | BW | 1 | `-4, 10` | `x = 10, x = -4` | PASS |
| gemini | cat6_01 | WB | 1 | `-4, 10` | `x = 10, x = -4` | PASS |
| gemini | cat6_03 | BW | 1 | `no solution` | `No solution` | PASS |
| gemini | cat6_03 | WB | 1 | `no solution` | `No solution` | PASS |
| gemini | cat7_01 | BW | 1 | `x = 6, y = 4` | `X = 6, Y = 4` | PASS |
| gemini | cat7_01 | WB | 1 | `x = 6, y = 4` | `X = 6, Y = 4` | PASS |
| gemini | cat8_01 | BW | 1 | `3x^2` | `3x^2` | PASS |
| gemini | cat8_01 | WB | 1 | `3x^2` | `3x^2` | PASS |
| gemini | cat9_01 | BW | 1 | `x > 5` | `x > 5` | PASS |
| gemini | cat9_01 | WB | 1 | `x > 5` | `x > 5` | PASS |
