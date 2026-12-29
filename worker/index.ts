import { generateQuiz } from "./quiz.ts";
import { QuizMemory } from "./memory.ts";
import { interpretChat } from "./chat.ts";
import { z } from "zod";

export { QuizMemory };

interface Env {
  AI: Ai;
}

type Quiz = Parameters<QuizMemory["saveQuiz"]>[0];

// Validate answer submission
const AnswerSchema = z.object({
  quizId: z.string().uuid(),
  questionId: z.string().uuid(),
  selectedAnswer: z.number().int().min(0).max(3),
});

// Validate chat messages
const ChatSchema = z.object({
  message: z.string().trim().min(1).max(1000),
});

// Remove correct answers from public quiz responses
function publicQuiz(quizId: string, quiz: Quiz) {
  return {
    quizId,
    topic: quiz.topic,
    difficulty: quiz.difficulty,
    questions: quiz.questions.map((q) => ({
      id: q.id,
      question: q.question,
      options: q.options,
      subtopic: q.subtopic,
    })),
  };
}

// Give each browser an independent session
function getSession(request: Request) {
  const cookie = request.headers.get("Cookie") || "";

  const existingId = cookie.match(
    /(?:^|;\s*)quiz_session=([a-f0-9-]{36})(?:;|$)/i
  )?.[1];

  const sessionId = existingId || crypto.randomUUID();

  const secure =
    new URL(request.url).protocol === "https:" ? "; Secure" : "";

  const headers = new Headers({
    "Cache-Control": "no-store",
    "Set-Cookie":
      `quiz_session=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`,
  });

  return { sessionId, headers };
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    try {

      // 1. Health check

      if (
        url.pathname === "/api/health" &&
        request.method === "GET"
      ) {
        return Response.json({
          status: "Backend is working",
        });
      }

      // 2. AI connection test

      if (
        url.pathname === "/api/ai-test" &&
        request.method === "GET"
      ) {
        const result = await env.AI.run(
          "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
          {
            messages: [
              {
                role: "user",
                content: "Generate one simple Python question.",
              },
            ],
          }
        );

        return Response.json(result);
      }

      // Initialize browser session

      const { sessionId, headers } = getSession(request);

      // Access the Durable Object namespace

      const namespace = (
        ctx.exports as typeof ctx.exports & {
          QuizMemory: DurableObjectNamespace<QuizMemory>;
        }
      ).QuizMemory;

      const id = namespace.idFromName(sessionId);
      const memory = namespace.get(id);

      // 3. Generate and save quiz

      if (
        url.pathname === "/api/quiz/generate" &&
        request.method === "POST"
      ) {
        // Retrieve previous questions to avoid duplicates
        const recentQuestions =
          await memory.getRecentQuestions();

        const response = await generateQuiz(
          request,
          env.AI,
          recentQuestions
        );

        if (!response.ok) {
          return response;
        }

        const quiz = (await response.json()) as Quiz;

        // Save complete quiz inside Durable Object
        const quizId = await memory.saveQuiz(quiz);

        // Return quiz without exposing answers
        return Response.json(
          publicQuiz(quizId, quiz),
          { headers }
        );
      }

      // 4. Submit answer and save performance

      if (
        url.pathname === "/api/quiz/answer" &&
        request.method === "POST"
      ) {
        const body = await request.json().catch(() => null);

        const input = AnswerSchema.safeParse(body);

        if (!input.success) {
          return Response.json(
            {
              error: "Invalid answer request",
              details: input.error.issues,
            },
            {
              status: 400,
              headers,
            }
          );
        }

        const {
          quizId,
          questionId,
          selectedAnswer,
        } = input.data;

        const result = await memory.submitAnswer(
          quizId,
          questionId,
          selectedAnswer
        );

        if (!result.ok) {
          return Response.json(
            { error: result.error },
            {
              status: result.status,
              headers,
            }
          );
        }

        return Response.json(result, { headers });
      }

      // 5. Retrieve saved quiz history

      if (
        url.pathname === "/api/quiz/history" &&
        request.method === "GET"
      ) {
        const history = await memory.getHistory();

        return Response.json(
          { history },
          { headers }
        );
      }

      // 6. AI chat endpoint

      if (
        url.pathname === "/api/chat" &&
        request.method === "POST"
      ) {
        const body = await request.json().catch(() => null);

        const input = ChatSchema.safeParse(body);

        if (!input.success) {
          return Response.json(
            { error: "Invalid chat message" },
            {
              status: 400,
              headers,
            }
          );
        }

        const { message } = input.data;

        // Retrieve conversation and learning memory
        const [history, performance] = await Promise.all([
          memory.getChatHistory(),
          memory.getLearningContext(),
        ]);

        // Determine user's intention
        const action = await interpretChat(
          message,
          history,
          performance,
          env.AI
        );

        // Handle quiz generation requests

        if (action.action === "generate_quiz") {
          const quizRequest = new Request(
            new URL(
              "/api/quiz/generate",
              request.url
            ).toString(),
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                topic: action.topic,
                difficulty: action.difficulty,
                questionCount: action.questionCount,
              }),
            }
          );

          // Retrieve previous questions to avoid duplicates
          const recentQuestions =
            await memory.getRecentQuestions();

          const response = await generateQuiz(
            quizRequest,
            env.AI,
            recentQuestions
          );

          if (!response.ok) {
            return Response.json(
              {
                error: "Unable to generate quiz. Try again.",
              },
              {
                status: 502,
                headers,
              }
            );
          }

          const quiz = (await response.json()) as Quiz;

          const quizId = await memory.saveQuiz(quiz);

          const reply =
            `Here is a ${quiz.difficulty} quiz on ` +
            `${quiz.topic} with ${quiz.questions.length} questions.`;

          // Save conversation
          await memory.saveChatTurn(message, reply);

          // Return chat response and generated quiz
          return Response.json(
            {
              action: "generate_quiz",
              reply,
              quiz: publicQuiz(quizId, quiz),
            },
            { headers }
          );
        }

        // Handle general conversation and learning recommendations

        await memory.saveChatTurn(
          message,
          action.reply
        );

        return Response.json(
          {
            action: "chat",
            reply: action.reply,
          },
          { headers }
        );
      }

      // 7. Retrieve conversation history

      if (
        url.pathname === "/api/chat" &&
        request.method === "GET"
      ) {
        const messages = await memory.getChatHistory();

        return Response.json(
          { messages },
          { headers }
        );
      }

      // 404 - Unknown route

      return Response.json(
        { error: "Route not found" },
        { status: 404 }
      );

    } catch (error) {
      console.error("Worker error:", error);

      return Response.json(
        { error: "Unable to process the request" },
        { status: 500 }
      );
    }
  },
} satisfies ExportedHandler<Env>;