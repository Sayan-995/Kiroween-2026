---
name: slice-qna
description: Interactive Q&A on a just-finished slice covering conceptual, implementation and design questions that a reviewer or interviewer could ask, with feedback on the user's answers. Use when the user invokes /slice-qna, or asks to be quizzed or tested on what was just built. Make sure to use this after each slice to check understanding.
---

# Slice Q&A

Check and deepen the user's understanding of the latest slice with the kinds of
questions a code reviewer, teammate or interviewer would ask.

## Setup
Look at the slice's changes (`git diff` / recent commit) and the plan file if
present. Base every question on THIS slice's actual code and decisions.

## Question set
Prepare 6-9 questions, roughly 2-3 per category, ordered easy to hard:

- **Conceptual**: the ideas and why behind it (what problem this solves, how the
  underlying concept/algorithm/pattern works, what the data means).
- **Implementation**: how the code behaves (trace an input through a function,
  predict output for a given input, edge cases, error handling, what breaks if a
  line changes, complexity, concurrency/state issues).
- **Design**: why it was built this way (alternatives and tradeoffs, where the
  boundaries are, how it would scale or change, testing strategy, what you would
  do differently).

## Flow
1. Briefly tell the user the format, then ask **one question at a time**, labelled
   with its category and number (e.g. "Q3/8, Implementation"). Wait for the answer.
2. After each answer give feedback:
   - **What you got right** (specific)
   - **What is missing or off** (gently, with a hint if they are close)
   - **Model answer** in a few sentences, tied to the real code
   If they say "I don't know", give a hint first and let them try again, then reveal.
3. Keep a mental tally of weak spots.
4. At the end give a short summary: strong areas, shaky areas, and which
   function or concept to re-read. Offer to run a follow-up round on the shaky ones.

## Rules
- Never show the answers before the user attempts, unless they ask for the full list.
- If they ask for everything at once, give all questions with model answers.
- Keep it supportive; this is for learning, not grading.
- Do not change code in this skill.
