import React from "react";
import type { QuestionOption } from "../types";

interface QuestionSelectProps {
  questionId: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: QuestionOption[];
  required?: boolean;
}

export const QuestionSelect: React.FC<QuestionSelectProps> = ({
  questionId,
  label,
  value,
  onChange,
  options,
  required,
}) => {
  const useRadioOptions = options.length > 0 && options.length <= 2;

  if (useRadioOptions) {
    return (
      <div className="space-y-2">
        <span className="block text-sm font-bold text-slate-700">
          {label}
          {required && <span className="text-red-500 ml-1">*</span>}
        </span>
        <div className="flex flex-col gap-3 sm:flex-row sm:gap-4" role="radiogroup" aria-required={required}>
          {options.map((opt) => (
            <label key={opt.value} className="flex items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name={`select-${questionId}`}
                checked={value === opt.value}
                onChange={() => onChange(opt.value)}
                className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500"
              />
              <span className="text-sm text-slate-700">{opt.label}</span>
            </label>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label className="block text-sm font-bold text-slate-700">
        {label}
        {required && <span className="text-red-500 ml-1">*</span>}
      </label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-4 py-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm text-slate-900 bg-white"
        aria-required={required}
      >
        <option value="">Selecione...</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
};
