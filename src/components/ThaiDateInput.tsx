import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import {
  formatThaiDate,
  formatThaiNumericDate,
  parseThaiDateToISO,
} from '../utils/formatters';

interface ThaiDateInputProps {
  value: string; // Standard ISO YYYY-MM-DD (Gregorian) stored internally
  onChange: (isoDate: string) => void;
  required?: boolean;
  className?: string;
  compact?: boolean;
  placeholder?: string;
}

/**
 * Thai Buddhist Era (พ.ศ.) date input that stores standard ISO YYYY-MM-DD internally
 * while displaying and accepting DD/MM/BBBB (e.g., 30/11/2569) so dates match Thai receipts & reports.
 * Includes a native calendar picker button synced to the same ISO date.
 */
export const ThaiDateInput: React.FC<ThaiDateInputProps> = ({
  value,
  onChange,
  required = false,
  className = '',
  compact = false,
  placeholder = 'วว/ดด/พ.ศ. (เช่น 30/11/2569)',
}) => {
  const [displayText, setDisplayText] = useState<string>(() => formatThaiNumericDate(value));
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [hasInputError, setHasInputError] = useState<boolean>(false);
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isFocused) {
      setDisplayText(formatThaiNumericDate(value));
      setHasInputError(false);
    }
  }, [value, isFocused]);

  const handleTextChange = (raw: string) => {
    setDisplayText(raw);
    setHasInputError(false);
    const trimmed = raw.trim();
    if (/^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(trimmed) || /^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const parsed = parseThaiDateToISO(trimmed);
      if (parsed) {
        onChange(parsed);
      }
    }
  };

  const commitDisplayText = () => {
    setIsFocused(false);
    const trimmed = displayText.trim();
    if (!trimmed) {
      if (!required) {
        onChange('');
        setHasInputError(false);
      } else {
        setDisplayText(formatThaiNumericDate(value));
      }
      return;
    }

    const parsed = parseThaiDateToISO(trimmed);
    if (parsed) {
      onChange(parsed);
      setDisplayText(formatThaiNumericDate(parsed));
      setHasInputError(false);
    } else {
      setHasInputError(true);
    }
  };

  const openPicker = () => {
    const el = pickerRef.current;
    if (!el) return;
    try {
      if (typeof (el as any).showPicker === 'function') {
        (el as any).showPicker();
      } else {
        el.click();
      }
    } catch {
      el.click();
    }
  };

  const thaiReadout = value ? formatThaiDate(value) : '';

  return (
    <div className={compact ? 'inline-block' : 'w-full'}>
      <div className="relative flex items-center">
        <input
          type="text"
          value={displayText}
          required={required}
          placeholder={placeholder}
          onFocus={() => setIsFocused(true)}
          onChange={(e) => handleTextChange(e.target.value)}
          onBlur={commitDisplayText}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitDisplayText();
            }
          }}
          className={`${
            compact ? 'h-8.5 pl-2.5 pr-8 text-xs' : 'w-full pl-2.5 pr-8 py-1.5 text-xs'
          } border rounded-md bg-white text-slate-900 font-mono focus:outline-none focus:ring-2 ${
            hasInputError
              ? 'border-rose-400 focus:ring-rose-500/20'
              : 'border-slate-300 focus:ring-teal-600/20 focus:border-teal-600'
          } ${className}`}
        />

        {/* Hidden native date input synced to ISO value for visual calendar picking */}
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={/^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value : ''}
          onChange={(e) => {
            if (e.target.value) {
              onChange(e.target.value);
              setDisplayText(formatThaiNumericDate(e.target.value));
              setHasInputError(false);
            }
          }}
          className="sr-only"
        />

        <button
          type="button"
          onClick={openPicker}
          className="absolute right-1.5 p-1 text-slate-400 hover:text-teal-700 rounded cursor-pointer transition-colors"
          title="เลือกจากปฏิทิน (แสดงผลเป็น พ.ศ.)"
        >
          <Calendar className="w-3.5 h-3.5" />
        </button>
      </div>

      {hasInputError ? (
        <span className="block text-[10px] text-rose-600 mt-0.5">
          รูปแบบวันที่ไม่ถูกต้อง (ใส่ เช่น 30/11/2569 หรือ 30/11/69)
        </span>
      ) : (
        !compact &&
        thaiReadout &&
        thaiReadout !== '-' && (
          <span className="block text-[10px] text-teal-700 font-medium mt-0.5">
            พ.ศ.: {thaiReadout}
          </span>
        )
      )}
    </div>
  );
};
