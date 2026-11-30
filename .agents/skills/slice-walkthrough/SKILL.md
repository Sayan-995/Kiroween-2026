---
name: slice-walkthrough
description: Simple, example-driven walkthrough of the code changes in a just-finished slice, function by function, followed by a flow illustration and the core part to focus on. Use when the user invokes /slice-walkthrough, or asks to explain, walk through, or understand what was just implemented. Make sure to use this after each slice is implemented.
---

# Slice Walkthrough

Explain the changes of the latest slice so the user truly understands them.
Use plain language, short sentences, no unexplained jargon.

## Setup
If unclear which
changes belong to the slice, ask. Cover only code that is new or changed.

## Output structure (follow in this order)

### 1. Slice summary
Two sentences: what this slice adds and why it exists in the feature.

### 2. Function-by-function
Go in the order they are called (entry point first). For EACH function, class
method or meaningful unit, use exactly this template:

**`functionName`** (`path/file.ext`)
- **What it is for:** one plain sentence.
- **Input:** each parameter and its type, plus a normal, realistic example value.
- **What it does:** 3-5 simple steps in plain words (not a line-by-line code read).
- **Output:** return value / side effect, plus the example output for the example input above.

Skip trivial getters, imports and config unless they matter. If a function is
tiny, keep its entry tiny.

### 3. Flow illustration
After all functions are explained, draw how they work together using an ASCII
diagram (or mermaid if the interface renders it). Label every box with the
function names used above and show the example data moving between them,
including where it branches or can fail.

### 4. Core part
State which ONE or TWO parts of this slice the user should focus on and why
(the key logic, the tricky state, the decision everything else depends on).
Point at the exact function(s). Add 1-3 gotchas or non-obvious details worth
remembering.

### 5. Next
Close with: "Want to test yourself? Run `/slice-qna`."

## Rules
- Examples must be concrete (real-looking values), not placeholders like `foo`.
- Do not change code in this skill. If you spot a bug or smell, note it at the end under "Things I noticed".
- Be accurate: only describe what the code actually does.
