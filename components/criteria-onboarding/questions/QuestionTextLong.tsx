import React from "react";

interface QuestionTextLongProps {
  questionId: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
}

export const QuestionTextLong: React.FC<QuestionTextLongProps> = ({
  label,
  value,
  onChange,
  required,
  placeholder,
}) => (
  <div className="space-y-2">
    <label className="block text-sm font-bold text-slate-700">
      {label}
      {required && <span className="text-red-500 ml-1">*</span>}
    </label>
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={3}
      className="w-full px-4 py-3 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none text-sm text-slate-900 placeholder:text-slate-400 resize-y min-h-[80px]"
      aria-required={required}
    />
  </div>
);
