/** 첫 편지의 질문을 고르는 버튼들 */
export function QuestionPills({ questions, onPick }: { questions: string[]; onPick: (question: string) => void }) {
  return (
    <div role="group" aria-label="첫 편지 질문" className="flex flex-wrap gap-2 lg:flex-col lg:items-start">
      {questions.map((question) => (
        <button
          key={question}
          type="button"
          onClick={() => onPick(question)}
          className="min-h-11 rounded-full bg-white/60 px-4 text-left text-[14px] font-bold text-brand transition hover:bg-white"
        >
          {question}
        </button>
      ))}
    </div>
  );
}
