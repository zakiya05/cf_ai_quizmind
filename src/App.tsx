import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import "./App.css";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface Question {
  id: string;
  question: string;
  options: string[];
  subtopic: string;
}

interface Quiz {
  quizId: string;
  topic: string;
  difficulty: string;
  questions: Question[];
}

interface Feedback {
  correct: boolean;
  correctAnswer: number;
  selectedAnswer: number;
  explanation: string;
  score: number;
  answered: number;
  total: number;
  completed: boolean;
}

type ChatResponse =
  | {
      action: "chat";
      reply: string;
    }
  | {
      action: "generate_quiz";
      reply: string;
      quiz: Quiz;
    };

function App() {
  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [message, setMessage] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [chatError, setChatError] = useState("");

  // Quiz state
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [currentIndex, setCurrentIndex] = useState(0);

  const [selectedAnswer, setSelectedAnswer] =
    useState<number | null>(null);

  const [feedback, setFeedback] =
    useState<Feedback | null>(null);

  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [quizError, setQuizError] = useState("");

  const chatRef = useRef<HTMLDivElement>(null);

  const question = quiz?.questions[currentIndex];

  // Load previous conversation
  useEffect(() => {
    let cancelled = false;

    async function loadHistory() {
      try {
        const response = await fetch("/api/chat");
        const data = await response.json();

        if (!response.ok) {
          throw new Error("Unable to load conversation");
        }

        if (!cancelled) {
          setMessages(data.messages ?? []);
        }
      } catch {
        if (!cancelled) {
          setChatError("Unable to load previous conversation");
        }
      } finally {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      }
    }

    loadHistory();

    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically scroll to the latest message
  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop =
        chatRef.current.scrollHeight;
    }
  }, [messages, chatLoading]);

  // Start a generated quiz
  function startQuiz(newQuiz: Quiz) {
    setQuiz(newQuiz);
    setCurrentIndex(0);
    setSelectedAnswer(null);
    setFeedback(null);
    setScore(0);
    setFinished(false);
    setQuizError("");
  }

  // Send a message to the AI assistant
  async function sendMessage(event: FormEvent) {
    event.preventDefault();

    const text = message.trim();

    if (!text || chatLoading || submitting || historyLoading) {
      return;
    }

    setChatLoading(true);
    setChatError("");
    setMessage("");

    setMessages((previous) => [
      ...previous,
      {
        role: "user",
        content: text,
      },
    ]);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          message: text,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Chat request failed");
      }

      const result = data as ChatResponse;

      setMessages((previous) => [
        ...previous,
        {
          role: "assistant",
          content: result.reply,
        },
      ]);

      if (result.action === "generate_quiz") {
        startQuiz(result.quiz);
      }
    } catch (error) {
      setChatError(
        error instanceof Error
          ? error.message
          : "Something went wrong"
      );

      setMessages((previous) => previous.slice(0, -1));
      setMessage(text);
    } finally {
      setChatLoading(false);
    }
  }

  // Submit answer to backend
  async function submitAnswer() {
    if (
      !quiz ||
      !question ||
      selectedAnswer === null ||
      feedback ||
      submitting ||
      chatLoading
    ) {
      return;
    }

    setSubmitting(true);
    setQuizError("");

    try {
      const response = await fetch("/api/quiz/answer", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          quizId: quiz.quizId,
          questionId: question.id,
          selectedAnswer,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Submission failed");
      }

      setFeedback(data);
      setSelectedAnswer(data.selectedAnswer);
      setScore(data.score);
    } catch (error) {
      setQuizError(
        error instanceof Error
          ? error.message
          : "Unable to submit answer"
      );
    } finally {
      setSubmitting(false);
    }
  }

  // Move to next question
  function nextQuestion() {
    if (!quiz || !feedback) return;

    if (feedback.completed) {
      setFinished(true);
      return;
    }

    setCurrentIndex((previous) => previous + 1);
    setSelectedAnswer(null);
    setFeedback(null);
    setQuizError("");
  }

  const suggestions = [
    "Quiz me on Python with 3 questions",
    "Explain React hooks",
    "What are my weak topics?",
    "Recommend my next quiz",
  ];

  return (
    <main className="app">
      <header className="app-header">
        <div>
          <h1>QuizMind AI</h1>
          <p>Your personalized AI learning assistant</p>
        </div>
      </header>

      <div className="workspace">

        {/* AI Chat Panel */}
        <section className="panel chat-panel">
          <div className="panel-heading">
            <h2>AI Tutor</h2>
            <p>Ask a question or generate a quiz.</p>
          </div>

          <div className="messages" ref={chatRef}>
            {historyLoading && (
              <p className="muted">Loading conversation...</p>
            )}

            {!historyLoading && messages.length === 0 && (
              <div className="welcome">
                <h2>What would you like to learn?</h2>

                <p>
                  Ask me to explain something, generate a quiz,
                  or analyze your learning progress.
                </p>

                <div className="suggestions">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      className="suggestion"
                      onClick={() => setMessage(suggestion)}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((item, index) => (
              <div
                key={index}
                className={`message ${item.role}`}
              >
                <span className="message-label">
                  {item.role === "user" ? "You" : "QuizMind"}
                </span>

                <div className="message-content">
                  {item.content}
                </div>
              </div>
            ))}

            {chatLoading && (
              <div className="message assistant">
                <div className="message-content">
                  Thinking...
                </div>
              </div>
            )}
          </div>

          {chatError && (
            <p className="error">{chatError}</p>
          )}

          <form className="chat-form" onSubmit={sendMessage}>
            <input
              aria-label="Chat message"
              placeholder="Ask QuizMind anything..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={1000}
            />

            <button
              type="submit"
              disabled={
                !message.trim() ||
                chatLoading ||
                submitting ||
                historyLoading
              }
            >
              Send
            </button>
          </form>
        </section>

        {/* Interactive Quiz Panel */}
        <section className="panel quiz-panel">
          {!quiz && (
            <div className="empty-state">
              <h2>Ready to practice?</h2>

              <p>
                Ask your AI tutor to create a quiz.
                Your questions will appear here.
              </p>
            </div>
          )}

          {quiz && question && !finished && (
            <>
              <div className="panel-heading">
                <h2>{quiz.topic}</h2>

                <p>
                  {quiz.difficulty} · Question{" "}
                  {currentIndex + 1} of{" "}
                  {quiz.questions.length}
                </p>
              </div>

              <progress
                value={feedback ? feedback.answered : currentIndex}
                max={quiz.questions.length}
              />

              <p className="score">Score: {score}</p>

              <h3>{question.question}</h3>

              <div className="options">
                {question.options.map((option, index) => {
                  let className = "option";

                  if (feedback) {
                    if (index === feedback.correctAnswer) {
                      className += " correct";
                    } else if (index === selectedAnswer) {
                      className += " incorrect";
                    }
                  } else if (index === selectedAnswer) {
                    className += " selected";
                  }

                  return (
                    <button
                      key={index}
                      className={className}
                      disabled={
                        feedback !== null ||
                        submitting ||
                        chatLoading
                      }
                      onClick={() => setSelectedAnswer(index)}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>

              {quizError && (
                <p className="error">{quizError}</p>
              )}

              {!feedback && (
                <button
                  className="primary-button"
                  onClick={submitAnswer}
                  disabled={
                    selectedAnswer === null ||
                    submitting ||
                    chatLoading
                  }
                >
                  {submitting
                    ? "Submitting..."
                    : "Submit Answer"}
                </button>
              )}

              {feedback && (
                <div className="feedback">
                  <h3>
                    {feedback.correct
                      ? "Correct!"
                      : "Incorrect"}
                  </h3>

                  <p>{feedback.explanation}</p>

                  <button
                    className="primary-button"
                    onClick={nextQuestion}
                  >
                    {feedback.completed
                      ? "View Results"
                      : "Next Question"}
                  </button>
                </div>
              )}
            </>
          )}

          {quiz && finished && (
            <div className="results">
              <h2>Quiz Completed!</h2>

              <div className="result-score">
                {score}/{quiz.questions.length}
              </div>

              <h3>
                {Math.round(
                  (score / quiz.questions.length) * 100
                )}% Accuracy
              </h3>

              <p>Your results have been saved.</p>

              <button
                className="primary-button"
                disabled={chatLoading}
                onClick={() =>
                  setMessage(
                    "Analyze my latest quiz results and recommend what I should study next."
                  )
                }
              >
                Analyze My Performance
              </button>

              <button
                className="secondary-button"
                disabled={chatLoading}
                onClick={() =>
                  setMessage("Recommend another quiz for me")
                }
              >
                Practice Again
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default App;