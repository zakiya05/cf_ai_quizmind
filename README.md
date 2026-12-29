# QuizMind AI

QuizMind AI is a personalized learning assistant built on Cloudflare. It lets learners ask questions in natural language, generate interactive multiple-choice quizzes, receive immediate feedback, and discover what to study next based on their saved performance.

Rather than treating each quiz as an isolated interaction, QuizMind uses persistent conversation and quiz history to adapt future learning experiences.

## Features

- **Conversational AI tutor:** Ask for explanations, study suggestions, and quizzes in natural language.
- **Custom quizzes:** Generate up to 10 questions on a chosen topic at beginner, intermediate, or advanced difficulty.
- **Server-side scoring:** Submit answers to the Worker, receive explanations, and track accuracy. Correct answers are withheld from quiz-generation responses.
- **Persistent learning memory:** Save quiz attempts, scores, individual answers, completion status, and recent conversations.
- **Personalized recommendations:** Use previous quiz results and subtopic accuracy to identify areas that need practice.
- **Memory-aware question generation:** Consult up to 60 recent questions, reject normalized text duplicates, and retry generation when needed.
- **Randomization:** Shuffle questions and answer options while updating the correct-answer index to maintain accurate scoring.
- **Independent browser sessions:** Associate learning history with a browser-session cookie.

## Cloudflare assignment requirements

| Requirement | Implementation |
| --- | --- |
| Large language model (LLM) | Llama 3.3 70B Instruct through Cloudflare Workers AI |
| Workflow / coordination | Cloudflare Worker coordinates intent classification, quiz generation, scoring, and memory access |
| User input via chat or voice | React conversational chat interface served by Workers static assets |
| Memory or state | SQLite-backed Cloudflare Durable Objects store learning and conversation state |

The application uses chat to fulfill the user-input requirement. It does not require a separate Pages deployment or real-time voice service.

## Architecture

```mermaid
flowchart TD
    UI["React + Vite web application"]
    W["Cloudflare Worker API"]
    AI["Workers AI — Llama 3.3"]
    DO["QuizMemory Durable Object"]
    DB[("Persistent SQLite-backed storage")]

    UI -->|"Chat, quiz and answer requests"| W
    W -->|"Classify intent and generate content"| AI
    W <-->|"Session history and performance"| DO
    DO <--> DB
    W -->|"Quiz, feedback or personalized reply"| UI
```

### Request flow

1. The learner submits a chat message or requests a quiz.
2. The Worker identifies the browser session and accesses its Durable Object.
3. For chat, the Worker retrieves conversation history and learning performance and passes that context to Workers AI.
4. The model returns a structured action: conversational response or quiz generation.
5. For a quiz, the Worker retrieves recent questions, generates and validates new questions, shuffles the options, and saves the full quiz in durable storage.
6. The browser receives the quiz without its answer key.
7. When the learner submits an answer, the Durable Object validates the response, calculates scores, and persists the result.
8. Future AI conversations can use the recorded performance to recommend appropriate topics or difficulty.

## Technology stack

- Cloudflare Workers and Workers AI
- Llama 3.3 70B Instruct: `@cf/meta/llama-3.3-70b-instruct-fp8-fast`
- Cloudflare Durable Objects with SQLite-backed storage
- Cloudflare CLI (`cf`) and Cloudflare Vite plugin
- React, Vite, and TypeScript
- Zod for request validation and structured LLM response validation
- CSS for the responsive web interface

## Project structure

```text
cf_ai_quizmind/
├── src/
│   ├── App.tsx                 # Conversational UI and interactive quiz
│   ├── App.css                 # Application styles
│   └── main.tsx                # React entry point
├── worker/
│   ├── index.ts                # API routing and coordination
│   ├── chat.ts                 # Chat intent classification
│   ├── quiz.ts                 # Quiz generation, validation and randomization
│   └── memory.ts               # Durable Object and persistent learning state
├── public/
├── cloudflare.config.ts         # Worker, AI binding and Durable Object configuration
├── vite.config.ts              # Vite and Cloudflare integration
├── tsconfig.worker.json        # Worker-specific TypeScript configuration
├── package.json
├── package-lock.json
└── README.md
```

## Getting started

### Prerequisites

- A Cloudflare account
- A supported Node.js LTS release and npm
- Git
- Access to Workers AI

### 1. Clone the repository and install dependencies

Use the repository's **Code** button on GitHub to copy its HTTPS clone URL, then run the following commands, replacing `<repository-url>` with that URL:

```bash
git clone <repository-url>
cd cf_ai_quizmind
npm ci
```

### 2. Install the Cloudflare CLI and sign in

If the `cf` command is not already installed:

```bash
npm install --global cf
```

Authenticate and confirm the active Cloudflare account:

```bash
cf auth login
cf auth whoami
```

### 3. Generate Worker types

```bash
cf workers types
```

This generates Worker runtime and binding declarations for the project's TypeScript configuration.

### 4. Run the application locally

```bash
cf dev
```

Open the local URL printed by the CLI, typically:

```text
http://localhost:5173
```

The project is already configured in `cloudflare.config.ts`; it does not need to be initialized again.

Workers AI uses a Cloudflare binding rather than embedding an LLM API key in browser code. Local development can use remote Workers AI and consume the account's AI usage quota. If remote preview requires a workers.dev subdomain, register one in the Cloudflare dashboard.

## Try the application

Example chat messages:

- "Explain Python lists."
- "Quiz me on JavaScript with 5 beginner questions."
- "Give me a harder quiz."
- "What are my weak topics based on my previous results?"
- "Recommend what I should study next."

A suggested demo is to generate a quiz, submit answers, review the final score, request personalized recommendations, and then generate another quiz on the same topic to observe question variety. Refresh the browser to confirm that conversation history is restored.

## API reference

| Method | Endpoint | Responsibility |
| --- | --- | --- |
| GET | `/api/health` | Check backend availability |
| POST | `/api/quiz/generate` | Generate and persist a quiz |
| POST | `/api/quiz/answer` | Validate an answer and update the score |
| GET | `/api/quiz/history` | Retrieve quiz attempts and performance |
| POST | `/api/chat` | Chat with the AI tutor or generate a quiz |
| GET | `/api/chat` | Retrieve recent conversation history |

### Manual API checks

While the development server is running:

```bash
curl http://localhost:5173/api/health
```

Create a quiz through chat while saving the session cookie:

```bash
curl -c /tmp/quizmind-cookies.txt \
  -X POST http://localhost:5173/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message":"Create a beginner Python quiz with 3 questions"}'
```

Retrieve conversation history for the same session:

```bash
curl -b /tmp/quizmind-cookies.txt \
  http://localhost:5173/api/chat
```

Retrieve quiz history:

```bash
curl -b /tmp/quizmind-cookies.txt \
  http://localhost:5173/api/quiz/history
```

To submit an answer, replace the two placeholder IDs below with the returned quiz ID and one question ID. The selected answer is a zero-based option index.

```bash
curl -b /tmp/quizmind-cookies.txt \
  -X POST http://localhost:5173/api/quiz/answer \
  -H "Content-Type: application/json" \
  -d '{"quizId":"ACTUAL_QUIZ_ID","questionId":"ACTUAL_QUESTION_ID","selectedAnswer":1}'
```

## Deployment

Before a public deployment, remove the temporary `/api/ai-test` debugging endpoint and review request limits, session security, and AI usage limits.

Build and deploy from the project root:

```bash
cf build
cf deploy
```

Open the URL printed after a successful deployment. Use a configured workers.dev subdomain or a custom domain.

A public demo URL can be added here after deployment is verified.

## Design decisions and current limitations

- The Worker coordinates the application directly; a separate Cloudflare Workflows service is not required for the current use case.
- Browser-session cookies provide session separation, not authenticated user accounts.
- Conversation context retains the most recent 20 messages. Learning context includes recent quiz history and aggregated subtopic performance.
- Duplicate detection compares normalized question text against recent questions and the current quiz. The model is also instructed to avoid near-duplicates, but semantically equivalent questions are not eliminated with certainty.
- Generation may retry up to three times to replace duplicate or invalid questions, which can increase latency and AI usage.
- AI-generated educational content can contain mistakes and has not been independently fact-checked.
- Conversation history persists across refreshes, but the current UI does not automatically resume an unfinished quiz.

## Documentation

- [Cloudflare CLI — Getting started](https://developers.cloudflare.com/cf/get-started/)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/)
- [Workers AI](https://developers.cloudflare.com/workers-ai/)
- [Workers AI JSON mode](https://developers.cloudflare.com/workers-ai/features/json-mode/)
- [Durable Objects](https://developers.cloudflare.com/durable-objects/)
- [Cloudflare Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/)
