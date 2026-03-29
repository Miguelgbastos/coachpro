import React from "react";

interface QuestionYesNoProps {
  questionId: string;
  label: string;
  value: boolean | undefined;
  onChange: (value: boolean) => void;
  required?: boolean;
}

export const QuestionYesNo: React.FC<QuestionYesNoProps> = ({
  label,
  value,
  onChange,
  required,
}) => (
  <div className="space-y-2">
    <label className="block text-sm font-bold text-slate-700">
      {label}
      {required && <span className="text-red-500 ml-1">*</span>}
    </label>
    <div className="flex gap-4">
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name={`yesno-${label}`}
          checked={value === true}
          onChange={() => onChange(true)}
          className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500"
        />
        <span className="text-sm text-slate-700">Sim</span>
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name={`yesno-${label}`}
          checked={value === false}
          onChange={() => onChange(false)}
          className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500"
        />
        <span className="text-sm text-slate-700">Não</span>
      </label>
    </div>
  </div>
);
