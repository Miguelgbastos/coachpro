import React from "react";
import type { QuestionOption } from "../types";

interface QuestionChecklistProps {
  questionId: string;
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  options: QuestionOption[];
  required?: boolean;
}

export const QuestionChecklist: React.FC<QuestionChecklistProps> = ({
  label,
  value,
  onChange,
  options,
  required,
}) => {
  const handleToggle = (optValue: string) => {
    if (value.includes(optValue)) {
      onChange(value.filter((v) => v !== optValue));
    } else {
      onChange([...value, optValue]);
    }
  };

  return (
    <div className="space-y-2">
      <label className="block text-sm font-bold text-slate-700">
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </label>
      <div className="space-y-2">
        {options.map((opt) => (
          <label
            key={opt.value}
            className="flex items-center gap-3 p-3 border border-slate-200 rounded-xl cursor-pointer hover:bg-slate-50 transition-colors"
          >
            <input
              type="checkbox"
              checked={value.includes(opt.value)}
              onChange={() => handleToggle(opt.value)}
              className="w-4 h-4 text-emerald-600 border-slate-300 rounded focus:ring-emerald-500"
            />
            <span className="text-sm text-slate-700">{opt.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
};
