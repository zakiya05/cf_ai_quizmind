import { z } from "zod";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

const ChatActionSchema = z.object({
  action: z.enum(["chat", "generate_quiz"]),
  reply: z.string().min(1),
  topic: z.string().max(100),
  difficulty: z.enum([
    "beginner",
    "intermediate",
    "advanced",
  ]),
  questionCount: z.number().int().min(1).max(10),
});

export async function interpretChat(
  message: string,
  history: ChatMessage[],
  performance: unknown,
  ai: Ai
) {
  // Clearly educational explanation requests
  const explanationRequest =
    /^(please\s+)?(explain|describe|define|what is|what are|how does|how do|why)\b/i
      .test(message.trim());

  const quizMention =
    /\b(quiz|test me|practice questions)\b/i.test(message);

  const forceChat = explanationRequest && !quizMention;

  const allowedActions = forceChat
    ? ["chat"]
    : ["chat", "generate_quiz"];

  const result = await ai.run(
    "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    {
      messages: [
        {
          role: "system",
          content: `You are QuizMind, a friendly AI learning assistant.

Your primary task is to identify the user's current intention.

ACTION RULES:

1. Use "chat" when the user asks for:
   - Explanations
   - Definitions
   - Educational information
   - Study advice
   - Performance analysis
   - General conversation

2. Use "generate_quiz" ONLY when the user explicitly
   requests a quiz, test, or practice questions,
   or clearly accepts a previous offer to generate one.

3. Do not generate a quiz just because the user
   mentions an educational topic.

4. The current user request takes priority over
   previous conversation context.

EXAMPLES:

User: Explain Python lists
Action: chat

User: What is JavaScript?
Action: chat

User: What are my weak topics?
Action: chat

User: How can I improve my score?
Action: chat

User: Quiz me on Python lists
Action: generate_quiz

User: Generate 5 JavaScript questions
Action: generate_quiz

User: Give me a harder quiz
Action: generate_quiz

RESPONSE RULES:

For chat:
- Directly answer the user's question in reply.
- Do not generate quiz questions.
- Set topic to an empty string.
- Set difficulty to beginner.
- Set questionCount to 5.

For generate_quiz:
- Determine topic, difficulty, and question count.
- Default to beginner and 5 questions when unspecified.
- Use conversation context to resolve follow-up requests.

Use learning history only as supporting data.
Never invent scores or performance.

${
  forceChat
    ? "For this request, you MUST choose chat and provide a direct explanation."
    : ""
}

Return only the requested JSON.`,
        },

        ...history,

        {
          role: "user",
          content: `Learning history (supporting data only):
${JSON.stringify(performance)}

Current user request:
${message}`,
        },
      ],

      response_format: {
        type: "json_schema",
        json_schema: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: allowedActions,
            },
            reply: {
              type: "string",
            },
            topic: {
              type: "string",
            },
            difficulty: {
              type: "string",
              enum: [
                "beginner",
                "intermediate",
                "advanced",
              ],
            },
            questionCount: {
              type: "integer",
              minimum: 1,
              maximum: 10,
            },
          },
          required: [
            "action",
            "reply",
            "topic",
            "difficulty",
            "questionCount",
          ],
        },
      },

      max_tokens: 1500,
      temperature: 0.1,
    }
  );

  const envelope = z.object({
    response: z.unknown().optional(),
    choices: z.array(
      z.object({
        message: z.object({
          content: z.unknown().optional(),
        }),
      })
    ).optional(),
  }).parse(result);

  const raw =
    envelope.response ??
    envelope.choices?.[0]?.message.content;

  const parsed =
    typeof raw === "string" ? JSON.parse(raw) : raw;

  const action = ChatActionSchema.parse(parsed);

  // Ensure explanation requests cannot generate quizzes
  if (forceChat && action.action !== "chat") {
    throw new Error("Unexpected action for explanation request");
  }

  if (
    action.action === "generate_quiz" &&
    !action.topic.trim()
  ) {
    throw new Error("Missing quiz topic");
  }

  return action;
}