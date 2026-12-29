import { DurableObject } from "cloudflare:workers";
import type { ChatMessage } from "./chat.ts";

// Type definitions

interface Question {
  id: string;
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
  subtopic: string;
}

interface Quiz {
  topic: string;
  difficulty: string;
  questions: Question[];
}

interface Answer {
  questionId: string;
  selectedAnswer: number;
  correct: boolean;
}

interface StoredQuiz extends Quiz {
  id: string;
  createdAt: string;
  answers?: Answer[];
  completedAt?: string;
}

export class QuizMemory extends DurableObject {

  // 1. Save generated quiz

  async saveQuiz(quiz: Quiz) {
    const storedQuiz: StoredQuiz = {
      ...quiz,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      answers: [],
    };

    await this.ctx.storage.put(
      `quiz:${storedQuiz.id}`,
      storedQuiz
    );

    return storedQuiz.id;
  }

  // 2. Validate and save user answer

  async submitAnswer(
    quizId: string,
    questionId: string,
    selectedAnswer: number
  ) {
    const key = `quiz:${quizId}`;

    const quiz = this.ctx.storage.kv.get(key) as
      | StoredQuiz
      | undefined;

    if (!quiz) {
      return {
        ok: false,
        error: "Quiz not found",
        status: 404,
      } as const;
    }

    const question = quiz.questions.find(
      (q) => q.id === questionId
    );

    if (!question) {
      return {
        ok: false,
        error: "Question not found",
        status: 404,
      } as const;
    }

    const answers = quiz.answers ?? [];

    // Prevent duplicate answer submissions
    let answer = answers.find(
      (a) => a.questionId === questionId
    );

    if (!answer) {
      answer = {
        questionId,
        selectedAnswer,
        correct: selectedAnswer === question.correctAnswer,
      };

      answers.push(answer);
      quiz.answers = answers;

      // Mark quiz as completed
      if (answers.length === quiz.questions.length) {
        quiz.completedAt = new Date().toISOString();
      }

      this.ctx.storage.kv.put(key, quiz);
    }

    const score = answers.filter(
      (a) => a.correct
    ).length;

    return {
      ok: true,
      selectedAnswer: answer.selectedAnswer,
      correct: answer.correct,
      correctAnswer: question.correctAnswer,
      explanation: question.explanation,
      score,
      answered: answers.length,
      total: quiz.questions.length,
      completed: answers.length === quiz.questions.length,
    } as const;
  }

  // 3. Retrieve quiz history

  async getHistory() {
    const quizzes =
      await this.ctx.storage.list<StoredQuiz>({
        prefix: "quiz:",
      });

    return Array.from(quizzes.values()).map((quiz) => {
      const answers = quiz.answers ?? [];

      return {
        id: quiz.id,
        topic: quiz.topic,
        difficulty: quiz.difficulty,
        questionCount: quiz.questions.length,
        answered: answers.length,
        score: answers.filter((a) => a.correct).length,
        completed: answers.length === quiz.questions.length,
        createdAt: quiz.createdAt,
        completedAt: quiz.completedAt,
      };
    });
  }

  // 4. Retrieve conversation history

  async getChatHistory() {
    return (
      await this.ctx.storage.get<ChatMessage[]>("chat")
    ) ?? [];
  }

  // 5. Save conversation history

  async saveChatTurn(message: string, reply: string) {
    const history =
      (this.ctx.storage.kv.get("chat") as
        | ChatMessage[]
        | undefined) ?? [];

    history.push(
      {
        role: "user",
        content: message,
      },
      {
        role: "assistant",
        content: reply,
      }
    );

    // Keep the most recent 20 messages
    this.ctx.storage.kv.put(
      "chat",
      history.slice(-20)
    );
  }

  // 6. Analyze user learning performance

  async getLearningContext() {
    const quizzes =
      await this.ctx.storage.list<StoredQuiz>({
        prefix: "quiz:",
      });

    const performance: Record<
      string,
      {
        topic: string;
        subtopic: string;
        correct: number;
        attempted: number;
      }
    > = {};

    for (const quiz of quizzes.values()) {
      for (const answer of quiz.answers ?? []) {
        const question = quiz.questions.find(
          (q) => q.id === answer.questionId
        );

        if (!question) continue;

        const key = JSON.stringify([
          quiz.topic,
          question.subtopic,
        ]);

        if (!performance[key]) {
          performance[key] = {
            topic: quiz.topic,
            subtopic: question.subtopic,
            correct: 0,
            attempted: 0,
          };
        }

        performance[key].attempted++;

        if (answer.correct) {
          performance[key].correct++;
        }
      }
    }



    const history = await this.getHistory();

    return {
      recentQuizzes: history
        .sort((a, b) =>
          b.createdAt.localeCompare(a.createdAt)
        )
        .slice(0, 10),

      performance: Object.values(performance)
        .map((item) => ({
          ...item,
          accuracy: Math.round(
            (item.correct / item.attempted) * 100
          ),
        })),
    };
  }
  // Retrieve previously generated questions
async getRecentQuestions() {
  const quizzes =
    await this.ctx.storage.list<StoredQuiz>({
      prefix: "quiz:",
    });

  return Array.from(quizzes.values())
    .sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    )
    .flatMap((quiz) =>
      quiz.questions.map((question) => question.question)
    )
    .slice(0, 60);
}
}

