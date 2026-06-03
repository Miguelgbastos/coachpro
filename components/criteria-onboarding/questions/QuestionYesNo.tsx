import React from "react";

interface QuestionYesNoProps {
  questionId: string;
  label: string;
  value: boolean | undefined;
  onChange: (value: boolean) => void;
  required?: boolean;
}

export const QuestionYesNo: React.FC<QuestionYesNoProps> = ({
  questionId,
  label,
  value,
  onChange,
  required,
}) => (
  <div className="space-y-2">
    <span className="block text-sm font-bold text-slate-700">
      {label}
      {required && <span className="text-red-500 ml-1">*</span>}
    </span>
    <div className="flex gap-4" role="radiogroup" aria-required={required}>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name={`yesno-${questionId}`}
          checked={value === true}
          onChange={() => onChange(true)}
          className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500"
        />
        <span className="text-sm text-slate-700">Sim</span>
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name={`yesno-${questionId}`}
          checked={value === false}
          onChange={() => onChange(false)}
          className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500"
        />
        <span className="text-sm text-slate-700">Não</span>
      </label>
    </div>
  </div>
);
