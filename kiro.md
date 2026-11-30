# Kiro: An Agentic Development Environment, and How We Built With It

## What Kiro is

Kiro is an AI coding agent built by AWS. You can use it as a desktop IDE, a command-line tool, a web app, a mobile app, or inside other editors. Under all of these sits a single agent "harness": the same agent, the same sessions, and the same configuration, wherever you use it.

Most AI coding tools work as a conversation. You describe what you want, the model writes code, you look at it, and you ask for changes. That works well for small tasks. On larger work it tends to drift. The requirements live only in the chat history. Decisions made an hour ago are forgotten. Nobody can say afterwards why the code is shaped the way it is.

Kiro's answer is **spec-driven development**. Before writing code, Kiro helps you turn an idea into three written documents: requirements, a design, and a task list. These files live in your repository next to the code, get reviewed like code, and are committed to git like code. The agent then builds from them one task at a time. The spec becomes the shared memory between you and the agent, and between you and your teammates.

Kiro still supports the conversational style for quick work. You can chat, ask questions, and make small edits without creating any documents. Specs are the tool for work that is large enough to need a plan.

Our team used Kiro to build the whole of this repository for the Kiroween hackathon. It includes a reusable real-time sync framework called SyncEngine, a collaborative whiteboard on top of it, and a multiplayer first-person shooter in which players can turn into animals. The project has more than 540 TypeScript files, about 150 test files, and around 250 commits from a three-person team. Most of it was planned in Kiro specs and built task by task.

## The surfaces: where Kiro runs

Kiro is available in several forms. They all share one agent and one configuration format.

- **Kiro IDE** is a desktop editor built on the VS Code foundation. Your extensions, themes and keybindings carry over, and the agent is built into the editor.
- **Kiro CLI** (`kiro-cli`) brings the same agent to the terminal. It has a full-screen terminal interface, a voice mode, and a headless mode for continuous integration pipelines. It can also act as an agent server for editors such as JetBrains IDEs and Zed.
- **Kiro Web**, at app.kiro.dev, runs the agent in a managed cloud sandbox. Instead of editing files on your laptop, it delivers its work as a pull request.
- **Kiro Mobile** lets you start and check on cloud sessions from a phone.
- **Kiro for VS Code** is an extension for people who want to stay in stock VS Code.

All of these clients talk to the agent through the open **Agent Client Protocol (ACP)**. This is why the same `.kiro/` folder works everywhere, and why a session started on one surface can continue on another.

### How a single turn works

Each time you send a message, Kiro runs the same loop:

1. It assembles context: your prompt, any steering files that apply, and anything you attached.
2. The model plans what to do.
3. Each tool call (reading a file, editing a file, running a command) is checked against your permission rules before it runs.
4. The tool runs and its result goes back to the model.
5. The loop repeats until the work is done.
6. When the conversation gets long, Kiro summarizes older history so the agent stays within its context limit.

Hooks, which are covered later, can attach to almost every step of this loop.

### Models

Kiro offers models from several providers, including Anthropic's Claude family, OpenAI's GPT models, xAI's Grok, and open-weight models such as Qwen, DeepSeek and Kimi. The default option, **Auto**, picks a model for each request. Other models cost more or fewer credits per request. You can also set how much reasoning effort the model spends: low effort for quick edits, high effort for hard design problems. Kiro runs these models on Amazon Bedrock.

## Specs: the heart of Kiro

A spec is a folder under `.kiro/specs/<feature-name>/` that holds three Markdown files. Each file is one phase of turning an idea into working software.

### Phase one: requirements

`requirements.md` describes what the feature must do, in the form of user stories and acceptance criteria. Kiro writes acceptance criteria in **EARS** notation (Easy Approach to Requirements Syntax). EARS is a structured way of writing requirements that originated in aerospace engineering. Each criterion follows a fixed pattern:

> WHEN [some condition or event] THE SYSTEM SHALL [some expected behavior]

The fixed pattern makes each requirement short, testable, and free of ambiguity. Each one names a trigger and a result, so later it is easy to check whether the code meets it.

Here is a real criterion from our `transformation` spec, which lets the soldier in our game turn into an eagle:

> WHEN the player presses T, THE Formed_Player_Sim SHALL change to the other form: from the soldier to the eagle, and from the eagle to the soldier.

And another from the same spec:

> WHEN the eagle is hit, THE damage SHALL be applied to the same health value that the soldier uses.

Kiro's requirements documents also include a **glossary**. Our transformation spec defines terms like "Form," "Motion_Phase," and "Dive_Attack" before using them. This gives the agent and the humans one shared vocabulary, so a word means the same thing in the requirements, the design and the code.

Requirements documents also say what is **out of scope**. Our transformation spec states plainly that multiplayer, a second animal, and eagle sounds are not part of it. This stops the agent from building things nobody asked for.

Before moving on to design, Kiro can **analyze requirements**. It looks for contradictions, ambiguous wording, and gaps, so they get fixed on paper rather than in code.

### Phase two: design

`design.md` describes how the feature will be built. Kiro reads your existing codebase and writes a technical design that fits it. A typical design covers:

- the architecture and the components involved
- data flow and sequence diagrams (often in Mermaid)
- interfaces and data models
- error handling
- a testing strategy

Because Kiro reads the code first, the design refers to real files, real types and real functions. Our transformation design starts from facts about the existing game. For example, it notes that the local player was not yet drawn like the other characters, and that the physics simulation had no concept of flight. The design is built around those facts.

### Phase three: tasks

`tasks.md` breaks the design into small, ordered implementation steps, written as a checklist. Each task names the files it touches and links back to the requirement numbers it satisfies. That link lets you trace a line of code back to its task, and from the task back to the reason for it.

In the IDE, each task shows a button to start it, and its status updates live as Kiro works: not started, in progress, or done. There is also **Run all tasks**. Kiro builds a dependency graph of the remaining tasks and runs independent ones at the same time, in waves. If the requirements change, **Sync Files** regenerates the task list and marks which tasks are already implemented.

The scale of our project shows what this looks like in practice. The `syncengine-core` spec alone has 130 completed tasks. They range from "Monorepo scaffolding" through "JCS canonicalizer" and "Entry hash chaining" to the middleware chain and the verifier. Kiro also keeps an execution history for each task. In our repository you can see which chat session ran which task, and when.

### Approval gates

Between each phase, Kiro stops and asks whether you are happy with the document. You can edit it by hand, ask for changes, or approve it. Nothing moves to the next phase until you say so. This keeps the human in charge of the decisions that matter most: what to build and how to structure it.

### Two workflows: requirements-first and design-first

Feature specs come in two orders:

- **Requirements-first** starts from what the user needs and derives the design from that. It suits new features.
- **Design-first** starts from the architecture and derives requirements from it. It suits work inside an existing system with strong constraints, or work where you already have diagrams.

Every feature spec in our repository used the requirements-first workflow. Kiro records this choice in a small configuration file inside each spec folder.

### Bugfix specs

Kiro has a separate spec type for fixing bugs. Instead of `requirements.md`, a bugfix spec starts with `bugfix.md`, which has three sections:

- **Current behavior**: WHEN [condition] THEN the system [does the wrong thing].
- **Expected behavior**: WHEN [condition] THEN the system SHALL [do the right thing].
- **Unchanged behavior**: WHEN [condition] THEN the system SHALL CONTINUE TO [do what it already does correctly].

The third section is what sets this format apart. A bug fix that breaks something else is not a fix. Writing down what must not change gives the agent a regression checklist.

The design phase of a bugfix spec does root cause analysis. It then proposes properties that prove three things: the bug exists, the fix works, and nothing else regressed.

We used this for our whiteboard. A code review found twelve "must fix" defects, eight of which we reproduced live. Among them: a blank page in development mode, a colour click that disconnected the tab for good, a shape that stuck to the cursor after a quick click, and a hole that let any user give themselves the host role by choosing a name starting with "host." We wrote one bugfix spec, `whiteboard-must-fix-bugs`, with a severity table, a current-behavior clause and an expected-behavior clause for each bug, and a list of behavior that must not change. Kiro worked through 65 tasks to fix them all.

### Correctness properties and property-based testing

Kiro can turn requirements into **correctness properties**. A property is a statement that must hold for every valid input, not just one example. "Replaying the log always rebuilds the same state" is a property. "Replaying these three entries gives this board" is an example.

From these properties, Kiro writes **property-based tests**. A property-based test generates hundreds of random inputs and checks that the property holds for each one. When it finds a failing input, it shrinks it to the smallest case that still fails, and Kiro offers to fix the code, the test, or the spec. In the IDE you can hover over a property to see the requirement and the task it comes from.

Our SyncEngine relies on this. The framework rests on the promise that the same log always produces the same state and the same hashes. Property-based tests, written with the `fast-check` library, check that promise across many random logs. The bugfix design for the whiteboard also lists a numbered property for each bug, such as "Property 2: Colour change keeps the connection."

### Quick Spec

Some work needs a plan but not three rounds of review. **Quick Spec** asks its clarifying questions up front and then writes all three documents in one pass, with no approval gates in between.

## Steering: teaching Kiro your rules

Specs describe a single feature. **Steering** describes the rules that apply to everything: your stack, your conventions, your architecture, and the mistakes you never want repeated. Steering files are Markdown files that Kiro reads as standing instructions.

### Where steering lives

- `.kiro/steering/` in a project holds rules for that project.
- `~/.kiro/steering/` in your home directory holds rules for all your projects.
- When the two conflict, the project's rules win.

Kiro can generate three **foundation** files for you. `product.md` covers the product's purpose and users, `tech.md` the stack and constraints, and `structure.md` how files are organized and named.

### Inclusion modes

A short block at the top of a steering file controls when Kiro loads it:

- **always** (the default): loaded into every interaction.
- **fileMatch**: loaded only when the agent works on files that match a pattern. For example, React component rules load only for `components/**/*.tsx`.
- **manual**: loaded only when you reference it in chat with `#` or call it as a slash command.
- **auto**: loaded when your request matches the file's description.

These modes keep context lean. Testing rules don't take up space in a conversation about CSS.

Steering files can also pull in other files with a reference such as `#[[file:docs/api-spec.yaml]]`. This keeps a single source of truth instead of copying text into the steering file.

### AGENTS.md

Kiro also reads `AGENTS.md`, a convention shared across AI coding tools. If a repository already has one, Kiro follows it with no extra setup. `AGENTS.md` is always included.

### How we used steering

Our project has two steering files and an `AGENTS.MD`, and together they shaped every line Kiro wrote.

`project-principles.md` contains the core rules of SyncEngine:

- The log is the source of truth, and everything else is derived from it and can be rebuilt.
- Rules must be deterministic: no wall-clock time, no unseeded randomness, no floating point numbers, no network or file access.
- Packages depend on interfaces in a `contracts` package, never on each other directly.
- Never hand-write cryptography, encoding, WebSocket framing or ID generation. Use a maintained library pinned to an exact version.
- Rejected actions are never logged.

Kiro read these rules on every request. When it wrote the multiplayer game's match rules weeks later, in a different folder, the same rules applied, and the task list repeated them: "integers only, `ctx.time` and `ctx.rng` only, no wall clock, no floats, no I/O."

`commit-per-feature.md` tells Kiro to commit each finished piece of work, once build, lint and tests pass, with a Conventional Commit message that names the spec. It also names files Kiro must never stage, such as `.env` files and build output. This is why our git history reads like a changelog, for example `feat(lobby): match rules for create, join and start time`.

Our `AGENTS.MD` puts Kiro in a "lazy senior developer" mode: solve the whole problem with the least new code. Reuse what already exists, add no features nobody asked for, and fix bugs once at their root. Never cut validation, security, error handling or accessibility to save lines.

## Agent hooks: automation on events

**Hooks** let Kiro act on its own when something happens. A hook is a small rule: when this event fires, do this.

### Events

Hooks can fire on many events, including:

- when you submit a prompt
- when the agent finishes a turn
- when a session starts
- before or after the agent uses a tool
- when the agent creates, saves or deletes a file
- before or after a spec task runs

A hook that runs before a tool can also **block** it. For example, it can stop the agent from running a shell command that touches production.

### Actions

A hook can do one of two things:

- **Run a shell command**, such as a linter, a formatter or a test suite. Commands run in the project root and cost no credits. Their output goes back to the agent, so it can react to a failing test.
- **Send a prompt to the agent**, such as "update the README to match the change you just made" or "check this file for exposed secrets."

Hooks are stored as JSON files in `.kiro/hooks/`, so they are shared with the team through git. In the IDE you can also describe a hook in plain English and let Kiro write it.

Our original plan for the hackathon listed a hook that would run the replay and determinism tests every time a file was saved. The idea was to catch any change that broke SyncEngine's guarantee that a log always replays to the same state. In the end, the commit-per-feature steering rule did most of this work by requiring the checks to pass before each commit.

## MCP: connecting Kiro to outside tools

The **Model Context Protocol (MCP)** is an open standard for giving AI agents new tools. An MCP server might expose a database, a cloud account, a design tool, documentation, or a web browser. Kiro can connect to any MCP server.

Servers are configured in `mcp.json`, either per project in `.kiro/settings/mcp.json` or for all projects in `~/.kiro/settings/mcp.json`. A server can be:

- **local**: a program Kiro starts on your machine, with its own arguments and environment variables
- **remote**: a URL Kiro connects to over HTTPS, with optional headers or OAuth login

Each server can be disabled, and individual tools can be auto-approved or turned off. Secrets are passed through environment variables instead of being written into the file.

We used the **Playwright MCP server** to let Kiro drive a real browser. Kiro opened the whiteboard and the game, clicked, typed, held down movement keys, opened a second tab as a second player, and read the console. It then checked that features worked the way a user would see them. Our multiplayer task list includes practical notes Kiro learned this way. For example, headless rendering is slow, so keys need to be held for ten seconds or more, and a second player needs its own tab.

## Agent Skills: reusable know-how

An **Agent Skill** is a folder with a `SKILL.md` file that teaches the agent how to do one kind of job. Skills follow an open standard, so the same skill works in Kiro and in other tools that support it. A skill can also bundle scripts, reference documents and templates.

Skills use **progressive disclosure**. At startup Kiro loads only each skill's name and short description. It reads the full instructions only when a request matches, and it opens the bundled reference files only when the instructions point to them. You can have many skills installed without filling the agent's context.

A skill is activated in one of two ways:

- **automatically**, when your request matches its description
- **by name**, as a slash command such as `/feature-design`

In Kiro, project skills live in `.kiro/skills/` and personal skills in `~/.kiro/skills/`. The IDE can also import a skill from a GitHub URL or a local folder.

We wrote five skills of our own, kept in the repository's `.agents/skills/` folder, to turn the agent into a teacher as well as a builder:

- **feature-design** lays out two to four genuinely different designs for a feature, with diagrams, pros, cons and risks, and compares them side by side. It recommends one only at the end, and it writes no code.
- **feature-slice** cuts the chosen design into small, ordered slices that can each be built and tested on their own. Our whiteboard was planned this way, as nine slices with a dependency diagram.
- **slice-predict** asks the developer to explain how *they* would build a slice, guides them with questions, and only then reveals its own approach.
- **slice-walkthrough** explains a finished slice function by function, with a realistic example input and output for each.
- **slice-qna** quizzes the developer on the slice they just built, with conceptual, implementation and design questions, and gives feedback on each answer.

Together these skills made sure the team understood every part of the code Kiro helped write.

## Powers: bundles that load on demand

**Powers** package MCP servers, skills and knowledge into one installable unit. Each power declares activation keywords, and Kiro loads it only when those keywords come up in the conversation.

Powers exist because tools take up context. Connecting five MCP servers can use tens of thousands of tokens before you type a word. With powers, a Stripe power loads when you talk about payments and stays out of the way the rest of the time. Kiro has a catalogue of partner powers, including Stripe, Supabase, Figma, Neon, Netlify, Postman and Datadog. You can also install powers from GitHub or build your own.

## Chat, context and control

### Workflow agents

Every chat in the IDE starts on a "Let's build" screen, where you pick the kind of agent you want:

- **Default** for open conversation and quick changes
- **Spec** for the full three-phase workflow
- **Quick Spec** for a one-pass plan
- **Bug Fix** for the bugfix workflow
- **Plan** for read-only planning, where the agent investigates and proposes but changes nothing

You can switch agents in the middle of a conversation without losing its history. Saying "generate a spec" in a casual chat turns that chat into a spec.

### Permission modes

You decide how much freedom the agent has:

- **Supervised**: Kiro pauses after each turn that edits files and shows the changes as a diff. You accept or reject each change, file by file or chunk by chunk.
- **Accept file changes**: file edits go through without asking, but commands still need approval.
- **Approve for me**: a model approves actions that are clearly safe and asks you when it is unsure.

Permission rules decide which commands and tools need approval. Sensitive paths such as `.git/` and `mcp.json` always ask before Kiro writes to them.

### Context providers

Typing `#` in chat attaches specific context to a message:

- `#file`, `#folder` and `#current` attach files.
- `#codebase` lets Kiro search the whole project for relevant code.
- `#git diff` attaches your uncommitted changes.
- `#terminal` attaches recent terminal output, which helps when something just failed.
- `#problems` attaches compiler and linter errors.
- `#url` and `#docs` attach documentation.
- `#spec` attaches every file of a spec.
- `#steering` attaches a specific steering file.
- `#mcp` attaches MCP tools and resources.

You can combine several in one message, for example: "#spec:lobby-countdown #terminal why does task 3 fail?"

### Checkpoints

Every prompt creates a **checkpoint**. If the agent goes the wrong way, you can restore to an earlier checkpoint, which rewinds both the files and the conversation. You can also revert only the last turn, or fork the conversation to try a different idea. This makes it cheap to experiment: you can let the agent try something bold and roll it back if it does not work out.

## Custom agents and subagents

### Custom agents

A **custom agent** is a named configuration of Kiro for a particular job. It is defined as a file in `.kiro/agents/` or `~/.kiro/agents/` and sets:

- its own system prompt
- which tools it may use
- which MCP servers and powers it loads
- which steering files and skills it reads
- its permission rules and model

A team might create a "code reviewer" agent that can only read files, or a "docs writer" that can only edit Markdown. Custom agents appear in the IDE's agent picker and can be started from the CLI with `kiro-cli --agent <name>`.

### Subagents

A **subagent** is a helper the main agent starts with a fresh, isolated context window. Subagents share the project's steering, MCP servers and permissions, but keep their own conversation history. This matters for two reasons:

- **Parallel work**: several subagents can research or build independent pieces at the same time.
- **Clean context**: a subagent can read a lot of files to answer one question and return only the answer, which keeps the main agent's context focused.

Kiro includes built-in subagents for gathering context, for general tasks, and for answering questions about Kiro itself. In the CLI, a monitor shows which subagents are running.

## Kiro Web and autonomous work

Kiro Web runs the agent in the cloud against your repository. It has three modes: interactive, Spec, and **Autonomous**. In Autonomous mode, Kiro plans the work, hands pieces to subagents, and opens a pull request when it is done. It never merges on its own. You review the pull request, and you can comment on it with commands such as `/kiro fix` to send the agent back to work. Comments from the person who created a task also teach the agent patterns it should follow in later work.

Kiro Web can also run **scheduled tasks** on a timetable, such as a weekly dependency update. Each run happens in a sandbox where you control internet access and secrets.

## Privacy and security

Kiro sends each tool call through permission checks before it runs, and it respects a `.kiroignore` file that hides paths from the agent. Data is encrypted in transit and at rest. Enterprise customers' content is never used to train models. Individual users can opt out of content use in the settings.

## Putting it together: what Kiro did for this project

Our hackathon entry needed one reusable foundation and several very different applications built on top of it. Kiro's features fit that need well:

- **Specs** turned a long use-case document into eight specs: `syncengine-core`, the whiteboard bugfix, and six game specs (`shooter-roam-terrain`, `multiplayer-match`, `lobby-countdown`, `transformation`, `match-transformation` and `performance`). Together they hold more than 5,500 lines of requirements, designs and tasks, with over 350 tasks completed.
- **EARS requirements and glossaries** gave the team and the agent exact, testable language for features as different as hash-chained event logs and an eagle's dive attack.
- **Bugfix specs** took twelve review findings, several of them security problems, and fixed them with a clear record of what was wrong, what was expected, and what must not change.
- **Steering** held our architecture rules, so determinism, ports-and-adapters design and exact dependency pinning stayed consistent across hundreds of tasks and several weeks.
- **Property-based tests** checked SyncEngine's central guarantee, that the same log always rebuilds the same state.
- **MCP**, through Playwright, let Kiro test the whiteboard and the game in a real browser, with two players in two tabs.
- **Agent Skills** made Kiro a design partner and a tutor, so the team could compare designs, reason through each slice, and get quizzed on the result.

The repository records all of this: the `.kiro/` folder holds the specs and steering that guided the work, and the git history shows each finished piece committed as it landed.

Kiro's central idea is that an AI agent works best when it has a written plan, standing rules, and the right tools. Specs supply the plan, steering supplies the rules, and hooks, MCP, skills and powers supply the tools and automation. You choose how much control to keep at each step, from approving every line to letting the agent open a pull request on its own.
