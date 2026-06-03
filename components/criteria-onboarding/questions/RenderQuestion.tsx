import React from "react";
import type { QuestionDefinition, CriteriaOnboardingAnswers } from "../types";
import { normalizeSelectValue, normalizeTextLongValue } from "../question-value-utils";
import {
  QuestionText,
  QuestionTextLong,
  QuestionSelect,
  QuestionYesNo,
  QuestionSlider,
  QuestionChecklist,
} from "./index";

interface RenderQuestionProps {
  question: QuestionDefinition;
  answers: CriteriaOnboardingAnswers;
  onChange: (partial: CriteriaOnboardingAnswers) => void;
}

function getValue(answers: CriteriaOnboardingAnswers, question: QuestionDefinition): unknown {
  const bloco = answers[question.bloco] as Record<string, unknown> | undefined;
  return bloco?.[question.answerKey];
}

export const RenderQuestion: React.FC<RenderQuestionProps> = ({ question, answers, onChange }) => {
  const value = getValue(answers, question);
  const blocoData = answers[question.bloco] ?? {};
  const updateBloco = (key: string, val: unknown) => {
    onChange({
      [question.bloco]: { ...blocoData, [key]: val },
    } as CriteriaOnboardingAnswers);
  };

  const helpBlock = question.helpText ? (
    <p className="text-[10px] text-slate-500 mt-1" title={question.helpText}>
      {question.helpText}
    </p>
  ) : null;

  switch (question.type) {
    case "text":
      return (
        <div>
          <QuestionText
            questionId={question.id}
            label={question.label}
            value={normalizeTextLongValue(question.answerKey, value)}
            onChange={(v) => updateBloco(question.answerKey, v)}
            required={question.required}
            placeholder={question.placeholder}
          />
          {helpBlock}
        </div>
      );
    case "textLong":
      return (
        <div>
          <QuestionTextLong
            questionId={question.id}
            label={question.label}
            value={normalizeTextLongValue(question.answerKey, value)}
            onChange={(v) => updateBloco(question.answerKey, v)}
            required={question.required}
            placeholder={question.placeholder}
          />
          {helpBlock}
        </div>
      );
    case "select":
      return (
        <div>
          <QuestionSelect
            questionId={question.id}
            label={question.label}
            value={normalizeSelectValue(
              question.answerKey,
              value,
              question.options ?? [],
            )}
            onChange={(v) => updateBloco(question.answerKey, v)}
            options={question.options ?? []}
            required={question.required}
          />
          {helpBlock}
        </div>
      );
    case "yesNo":
      return (
        <div>
          <QuestionYesNo
            questionId={question.id}
            label={question.label}
            value={typeof value === "boolean" ? value : undefined}
            onChange={(v) => updateBloco(question.answerKey, v)}
            required={question.required}
          />
          {helpBlock}
        </div>
      );
    case "slider":
      return (
        <div>
          <QuestionSlider
            questionId={question.id}
            label={question.label}
            value={typeof value === "number" ? value : 3}
            onChange={(v) => updateBloco(question.answerKey, v)}
            required={question.required}
          />
          {helpBlock}
        </div>
      );
    case "checklist":
      return (
        <div>
          <QuestionChecklist
            questionId={question.id}
            label={question.label}
            value={Array.isArray(value) ? (value as string[]) : []}
            onChange={(v) => updateBloco(question.answerKey, v)}
            options={question.options ?? []}
            required={question.required}
          />
          {helpBlock}
        </div>
      );
    default:
      return null;
  }
};
